import type { QueryClient } from '@tanstack/react-query'
import { notesService } from '@/services/notesService'
import type { Reminder } from '@/types'

/**
 * Sincronização econômica das notas (doc 25). Baixar a lista inteira a cada mudança era o maior
 * gasto de egress do Supabase; aqui, quando se sabe QUAL nota mudou, só ela é buscada e trocada no
 * cache. A lista inteira fica para a abertura do app e para quando pode ter havido perda de eventos.
 */
export const NOTES_KEY = ['reminders'] as const

/** Validade da lista inteira: entre recargas, o tempo real (nota a nota) mantém tudo em dia. */
export const FULL_REFRESH_MS = 30 * 60_000

/** Junta mudanças próximas (vários itens marcados em sequência) numa busca só. */
const QUEUE_DELAY = 700
/** Se algo local nunca assentar (ex.: chamada lenta), não segura a atualização para sempre. */
const QUEUE_MAX_WAIT = 10_000
/** Muitas notas de uma vez: a lista inteira sai mais barata e simples. */
const MAX_PULL = 60

let lastFullAt = 0
/** Instante (início) da última carga completa feita nesta execução do app. */
export const lastFullLoadAt = () => lastFullAt

/** queryFn da lista completa. */
export async function fetchAllNotes(): Promise<Reminder[]> {
  const startedAt = Date.now()
  const list = await notesService.listReminders()
  lastFullAt = startedAt
  return list
}

const cached = (qc: QueryClient) => qc.getQueryData<Reminder[]>(NOTES_KEY)

/** Alterações locais em andamento (offline pausadas não contam) ou carga completa em curso. */
function isBusy(qc: QueryClient, allowed: number): boolean {
  const active = qc
    .getMutationCache()
    .getAll()
    .filter((m) => m.state.status === 'pending' && !m.state.isPaused).length
  return active > allowed || qc.isFetching({ queryKey: NOTES_KEY }) > 0
}

/** Escreve no cache sem renovar a validade da lista (a carga completa periódica continua valendo). */
function write(qc: QueryClient, update: (old: Reminder[]) => Reminder[]) {
  const state = qc.getQueryState<Reminder[]>(NOTES_KEY)
  if (!state?.data) return
  qc.setQueryData<Reminder[]>(NOTES_KEY, update(state.data), { updatedAt: state.dataUpdatedAt })
}

/** Nota apagada: sai do cache sem ir à rede. */
export function dropNote(qc: QueryClient, id: string) {
  if (cached(qc)?.some((r) => r.id === id)) write(qc, (old) => old.filter((r) => r.id !== id))
}

/**
 * Busca só estas notas e troca no cache; as que não voltarem (apagadas ou sem acesso) saem.
 * `own`: chamada de dentro da própria mutação, que ainda conta como em andamento.
 */
export async function pullNotes(qc: QueryClient, ids: string[], own = false): Promise<void> {
  const wanted = [...new Set(ids)]
  if (wanted.length === 0) return
  if (!cached(qc) || wanted.length > MAX_PULL) {
    await qc.invalidateQueries({ queryKey: NOTES_KEY })
    return
  }
  const fullBefore = lastFullAt
  let fresh: Reminder[]
  try {
    fresh = await notesService.listRemindersByIds(wanted)
  } catch {
    missedEvents = true // sem rede: a volta da conexão recarrega tudo
    return
  }
  // Algo local mudou no meio do caminho: aplicar agora desfaria o que o usuário acabou de fazer.
  if (isBusy(qc, own ? 1 : 0) || lastFullAt !== fullBefore) {
    queueNotes(qc, wanted)
    return
  }
  const byId = new Map(fresh.map((r) => [r.id, r]))
  const asked = new Set(wanted)
  write(qc, (old) => {
    const known = new Set(old.map((r) => r.id))
    return [
      ...fresh.filter((r) => !known.has(r.id)),
      ...old.filter((r) => !asked.has(r.id) || byId.has(r.id)).map((r) => byId.get(r.id) ?? r),
    ]
  })
}

const queued = new Set<string>()
let queueTimer: ReturnType<typeof setTimeout> | undefined
let queuedSince = 0

/** Agenda a busca de notas que mudaram (eventos do tempo real), juntando as próximas entre si. */
export function queueNotes(qc: QueryClient, ids: string[]) {
  if (ids.length === 0) return
  if (queued.size === 0) queuedSince = Date.now()
  ids.forEach((id) => queued.add(id))
  if (!queueTimer) queueTimer = setTimeout(() => flush(qc), QUEUE_DELAY)
}

function flush(qc: QueryClient) {
  queueTimer = undefined
  if (isBusy(qc, 0) && Date.now() - queuedSince < QUEUE_MAX_WAIT) {
    queueTimer = setTimeout(() => flush(qc), QUEUE_DELAY)
    return
  }
  const ids = [...queued]
  queued.clear()
  void pullNotes(qc, ids)
}

/** Nota que contém este item de checklist (o DELETE do tempo real só traz o id do item). */
export const noteIdOfItem = (qc: QueryClient, itemId: string) =>
  cached(qc)?.find((r) => r.checklist.some((c) => c.id === itemId))?.id ?? null

/** Nota que contém este compartilhamento (idem). */
export const noteIdOfShare = (qc: QueryClient, shareId: string) =>
  cached(qc)?.find((r) => r.shares.some((s) => s.id === shareId))?.id ?? null

export const isRoute = (qc: QueryClient, id: string | null) =>
  !!id && cached(qc)?.find((r) => r.id === id)?.kind === 'route'

// ── Eventos perdidos (conexão caiu, computador suspenso) ─────────────────────

let missedEvents = false
/** Pode ter havido mudança sem aviso: a próxima atualização recarrega a lista inteira. */
export function markMissed() {
  missedEvents = true
}

/** Intervalo mínimo entre cargas completas causadas por perda de conexão. */
const MISSED_GAP_MS = 60_000
let catchUpTimer: ReturnType<typeof setTimeout> | undefined

/** App visível de novo: recarrega a lista inteira só se ela venceu ou se eventos foram perdidos. */
export function catchUpNotes(qc: QueryClient) {
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
  const age = Date.now() - lastFullAt
  if (!missedEvents && age < FULL_REFRESH_MS) return
  if (age < MISSED_GAP_MS) {
    clearTimeout(catchUpTimer)
    catchUpTimer = setTimeout(() => catchUpNotes(qc), MISSED_GAP_MS - age)
    return
  }
  missedEvents = false
  void qc.invalidateQueries({ queryKey: NOTES_KEY }, { cancelRefetch: false })
}
