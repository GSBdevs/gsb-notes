import { useEffect } from 'react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { supabase } from '@/services/supabase'
import { notificationsService } from '@/services/notificationsService'
import { dmService } from '@/services/dmService'
import { useAppStore } from '@/store/useAppStore'
import {
  catchUpNotes,
  dropNote,
  isRoute,
  markMissed,
  noteIdOfItem,
  noteIdOfShare,
  queueNotes,
} from '@/lib/notesSync'
import type { AppNotification, DmConversation } from '@/types'

const NOTIFICATIONS = ['notifications'] as const
const CONVERSATIONS = ['dm-conversations'] as const

/** Checagem leve em 2º plano: com o tempo real no ar ela é só garantia; sem ele, é o que avisa. */
const TICK_MS = 60_000
const CHECK_CONNECTED_MS = 2 * 60_000
/** Tempo demais entre dois ticks = computador suspenso; eventos podem ter se perdido. */
const SLEEP_GAP_MS = 5 * 60_000
/** Ao voltar para o app: o sino vem ao vivo; a inbox não sabe do que foi lido em outro aparelho. */
const NOTIF_REFRESH_MS = 5 * 60_000
const DM_REFRESH_MS = 60_000
/** Tempo razoável para o primeiro "conectado" antes de tratar a conexão como caída. */
const JOIN_GRACE_MS = 30_000

type Row = Record<string, unknown>
/** Campo de texto da linha do evento (no DELETE, `old` só traz a chave primária). */
const str = (row: unknown, key: string): string | null => {
  const v = (row as Row | null)?.[key]
  return typeof v === 'string' ? v : null
}

/** Recarrega se os dados tiverem mais que `maxAge` (evita repetir em focus + visibilitychange). */
function refreshIfOlder(qc: QueryClient, key: readonly string[], maxAge: number) {
  if (Date.now() - (qc.getQueryState(key)?.dataUpdatedAt ?? 0) > maxAge) {
    void qc.invalidateQueries({ queryKey: key }, { cancelRefetch: false })
  }
}

/** Pergunta só "qual é o mais recente?" e recarrega o sino/a inbox apenas se mudou. */
async function checkForNews(qc: QueryClient) {
  const [notif, dm] = await Promise.allSettled([notificationsService.latestId(), dmService.latestMessageAt()])
  if (notif.status === 'fulfilled' && notif.value) {
    const have = qc.getQueryData<AppNotification[]>(NOTIFICATIONS)?.[0]?.id
    if (have !== notif.value) void qc.invalidateQueries({ queryKey: NOTIFICATIONS }, { cancelRefetch: false })
  }
  if (dm.status === 'fulfilled' && dm.value) {
    const have = qc.getQueryData<DmConversation[]>(CONVERSATIONS)?.[0]?.lastMessageAt
    if (!have || new Date(have).getTime() !== new Date(dm.value).getTime()) {
      void qc.invalidateQueries({ queryKey: CONVERSATIONS }, { cancelRefetch: false })
    }
  }
}

/**
 * Sincronização em tempo real (Fase 2, RF-08; econômica desde o doc 25). Assina as mudanças das
 * tabelas (Postgres Changes, filtradas por RLS) e atualiza SÓ a nota que mudou (`lib/notesSync`),
 * em vez de baixar a lista inteira. No modo mock (.env vazio), não faz nada.
 */
export function useRealtimeSync() {
  const qc = useQueryClient()
  const authed = useAppStore((s) => s.authed)

  useEffect(() => {
    if (!supabase || !authed) return
    let connected = false
    let joinedOnce = false
    const startedAt = Date.now()

    const refreshRoutes = () => qc.invalidateQueries({ queryKey: ['logistics-routes'] })

    const channel = supabase
      // Canal PRIVADO (0044); a RLS das tabelas continua filtrando cada mudança.
      .channel('sb-notas-sync', { config: { private: true } })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notes' }, (p) => {
        if (p.eventType === 'DELETE') {
          const id = str(p.old, 'id')
          if (!id) return
          if (isRoute(qc, id)) void refreshRoutes()
          dropNote(qc, id)
          return
        }
        const id = str(p.new, 'id')
        if (id) queueNotes(qc, [id])
        // Logística: virada do dia / troca de técnico "tocam" a nota (RPCs e gatilho da 0038).
        if (str(p.new, 'kind') === 'route') void refreshRoutes()
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'note_shares' }, (p) => {
        // DELETE chega a todos, só com o id: se o compartilhamento não está no meu cache, não é comigo.
        const id =
          p.eventType === 'DELETE' ? noteIdOfShare(qc, str(p.old, 'id') ?? '') : str(p.new, 'note_id')
        if (!id) return
        queueNotes(qc, [id])
        void qc.invalidateQueries({ queryKey: ['people'] })
      })
      // "Visto por": alguém viu um lembrete meu → o mural reflete o recibo na hora.
      .on('postgres_changes', { event: '*', schema: 'public', table: 'note_reads' }, (p) => {
        const id = str(p.new, 'note_id')
        if (id) queueNotes(qc, [id])
      })
      // Quadros: criação/renome/exclusão e mudança de membros refletem na hora.
      .on('postgres_changes', { event: '*', schema: 'public', table: 'workspaces' }, () => {
        qc.invalidateQueries({ queryKey: ['workspaces'] })
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'workspace_members' }, () => {
        qc.invalidateQueries({ queryKey: ['workspaces'] })
        qc.invalidateQueries({ queryKey: ['workspace-members'] })
        // As notas da pasta mudam junto por note_shares (evento próprio, nota a nota).
      })
      // Conversa da nota: comentário novo aparece ao vivo no chat aberto.
      .on('postgres_changes', { event: '*', schema: 'public', table: 'note_comments' }, () => {
        qc.invalidateQueries({ queryKey: ['comments'] })
      })
      // Anexos: arquivo novo/removido reflete ao vivo na nota aberta.
      .on('postgres_changes', { event: '*', schema: 'public', table: 'note_attachments' }, () => {
        qc.invalidateQueries({ queryKey: ['attachments'] })
      })
      // Checklist: item marcado/criado/removido por qualquer um reflete na hora (conclusão da tarefa).
      .on('postgres_changes', { event: '*', schema: 'public', table: 'note_checklist_items' }, (p) => {
        const id =
          p.eventType === 'DELETE' ? noteIdOfItem(qc, str(p.old, 'id') ?? '') : str(p.new, 'note_id')
        if (id) queueNotes(qc, [id])
      })
      // Notificações: chega/lê ao vivo → o sino e o badge atualizam na hora.
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications' }, () => {
        qc.invalidateQueries({ queryKey: NOTIFICATIONS })
      })
      // Convites de contato: recebido/aceito/recusado → Pessoas atualiza ao vivo.
      .on('postgres_changes', { event: '*', schema: 'public', table: 'contact_invites' }, () => {
        qc.invalidateQueries({ queryKey: ['contact-invites'] })
        qc.invalidateQueries({ queryKey: ['people'] })
      })
      // Mensagens diretas: nova mensagem → a conversa aberta e a inbox atualizam na hora.
      .on('postgres_changes', { event: '*', schema: 'public', table: 'dm_messages' }, () => {
        qc.invalidateQueries({ queryKey: ['dm-messages'] })
        qc.invalidateQueries({ queryKey: CONVERSATIONS })
      })
      .subscribe((status) => {
        connected = status === 'SUBSCRIBED'
        if (!connected) return
        // Reconectou: o que mudou enquanto estava fora não chega por evento.
        if (joinedOnce) {
          markMissed()
          catchUpNotes(qc)
          void checkForNews(qc)
        }
        joinedOnce = true
      })

    // Garantia em 2º plano: com o app na bandeja (Windows), o DesktopNotifier/DmNotifier precisam
    // saber das novidades mesmo se o websocket caiu em silêncio.
    let lastTick = Date.now()
    let lastCheck = Date.now()
    const timer = setInterval(() => {
      const now = Date.now()
      const slept = now - lastTick > SLEEP_GAP_MS
      lastTick = now
      if (slept) {
        markMissed()
        catchUpNotes(qc)
      }
      if (connected && !slept && now - lastCheck < CHECK_CONNECTED_MS - 5_000) return
      lastCheck = now
      void checkForNews(qc)
    }, TICK_MS)

    // Voltou para o app / a rede voltou. O sino e a inbox são leves; a lista de notas só recarrega
    // inteira se venceu ou se a conexão caiu no meio (catchUpNotes decide).
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      if (!connected && (joinedOnce || Date.now() - startedAt > JOIN_GRACE_MS)) {
        markMissed()
        void checkForNews(qc)
      }
      refreshIfOlder(qc, NOTIFICATIONS, NOTIF_REFRESH_MS)
      refreshIfOlder(qc, CONVERSATIONS, DM_REFRESH_MS)
      catchUpNotes(qc)
    }
    const onOnline = () => {
      markMissed()
      onVisible()
    }
    window.addEventListener('focus', onVisible)
    window.addEventListener('online', onOnline)
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', onVisible)
      window.removeEventListener('online', onOnline)
      document.removeEventListener('visibilitychange', onVisible)
      void supabase!.removeChannel(channel)
    }
  }, [qc, authed])
}
