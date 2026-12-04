import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/services/supabase'
import { useAppStore } from '@/store/useAppStore'

/**
 * Sincronização em tempo real (Fase 2, RF-08). Assina as mudanças de `notes` e
 * `note_shares` (Postgres Changes, filtradas por RLS) e invalida o cache do
 * TanStack Query — o mural/pessoas se atualizam sozinhos entre dispositivos e
 * entre usuários que compartilham. No modo mock (.env vazio), não faz nada.
 */
export function useRealtimeSync() {
  const qc = useQueryClient()
  const authed = useAppStore((s) => s.authed) 

  useEffect(() => {
    if (!supabase || !authed) return
    const channel = supabase
      // Canal PRIVADO (0044); a RLS das tabelas continua filtrando cada mudança.
      .channel('sb-notas-sync', { config: { private: true } })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notes' }, () => {
        qc.invalidateQueries({ queryKey: ['reminders'] })
        // Logística: virada do dia / troca de técnico "tocam" a nota (RPCs e gatilho da 0038).
        qc.invalidateQueries({ queryKey: ['logistics-routes'] })
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'note_shares' }, () => {
        qc.invalidateQueries({ queryKey: ['reminders'] })
        qc.invalidateQueries({ queryKey: ['people'] })
      })
      // "Visto por": alguém viu um lembrete meu → o mural reflete o recibo na hora.
      .on('postgres_changes', { event: '*', schema: 'public', table: 'note_reads' }, () => {
        qc.invalidateQueries({ queryKey: ['reminders'] })
      })
      // Quadros: criação/renome/exclusão e mudança de membros refletem na hora.
      .on('postgres_changes', { event: '*', schema: 'public', table: 'workspaces' }, () => {
        qc.invalidateQueries({ queryKey: ['workspaces'] })
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'workspace_members' }, () => {
        qc.invalidateQueries({ queryKey: ['workspaces'] })
        qc.invalidateQueries({ queryKey: ['workspace-members'] })
        qc.invalidateQueries({ queryKey: ['reminders'] }) // entrar/sair muda o que vejo
      })
      // Comentários novos/apagados aparecem ao vivo em quem está com o lembrete aberto.
      .on('postgres_changes', { event: '*', schema: 'public', table: 'note_comments' }, () => {
        qc.invalidateQueries({ queryKey: ['comments'] })
      })
      // Anexos idem.
      .on('postgres_changes', { event: '*', schema: 'public', table: 'note_attachments' }, () => {
        qc.invalidateQueries({ queryKey: ['attachments'] })
      })
      // Itens de checklist: marcar/adicionar/remover reflete na tarefa aberta (e conclui/reabre).
      .on('postgres_changes', { event: '*', schema: 'public', table: 'note_checklist_items' }, () => {
        qc.invalidateQueries({ queryKey: ['reminders'] })
      })
      // Notificações: o sino atualiza sozinho quando chega uma nova.
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications' }, () => {
        qc.invalidateQueries({ queryKey: ['notifications'] })
      })
      // Convites de contato: aparecem/atualizam ao vivo para as duas partes.
      .on('postgres_changes', { event: '*', schema: 'public', table: 'contact_invites' }, () => {
        qc.invalidateQueries({ queryKey: ['contact-invites'] })
        qc.invalidateQueries({ queryKey: ['people'] })
      })
      // DMs: mensagem nova → atualiza a conversa aberta e o inbox (prévia + não-lidas).
      .on('postgres_changes', { event: '*', schema: 'public', table: 'dm_messages' }, () => {
        qc.invalidateQueries({ queryKey: ['dm-messages'] })
        qc.invalidateQueries({ queryKey: ['dm-conversations'] })
      })
      .subscribe()

    return () => {
      void supabase!.removeChannel(channel)
    }
  }, [qc, authed])

  // Catch-up ao voltar o foco/rede: com o app escondido (bandeja) o SO pode estrangular timers e
  // derrubar o websocket sem avisar. Ao reexibir/reconectar, força um refetch das notificações
  // (e do mural) — garante que nada que chegou "offline" fique sem aparecer/notificar.
  useEffect(() => {
    if (!supabase || !authed) return
    const catchUp = () => {
      qc.invalidateQueries({ queryKey: ['notifications'] })
      qc.invalidateQueries({ queryKey: ['reminders'] })
    }
    window.addEventListener('focus', catchUp)
    window.addEventListener('online', catchUp)
    document.addEventListener('visibilitychange', catchUp)
    return () => {
      window.removeEventListener('focus', catchUp)
      window.removeEventListener('online', catchUp)
      document.removeEventListener('visibilitychange', catchUp)
    }
  }, [qc, authed])
}
