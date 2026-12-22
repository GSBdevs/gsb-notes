import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { notesService } from '@/services/notesService'
import { dropNote, fetchAllNotes, FULL_REFRESH_MS, isRoute, NOTES_KEY, pullNotes } from '@/lib/notesSync'
import { byManualOrder, deriveStatus, formatRemindAt } from '@/lib/reminders'
import type { Reminder, ReminderDraft, Status } from '@/types'

const KEY = NOTES_KEY

/** Lista completa de lembretes (dados do servidor via TanStack Query). */
export function useReminders() {
  return useQuery({
    queryKey: KEY,
    queryFn: fetchAllNotes,
    // As mudanças chegam nota a nota pelo tempo real: trocar de tela não baixa a lista de novo.
    staleTime: FULL_REFRESH_MS,
  })
}

/**
 * Deriva a lista visível do mural: filtra por aba + busca, ordena fixados primeiro.
 * "Ativos" agrupa ativos E agendados (não são mais abas separadas); "Concluídos" = arquivados.
 */
export function selectMural(reminders: Reminder[], tab: Status, query: string): Reminder[] {
  const q = query.trim().toLowerCase()
  let list = reminders.filter((r) =>
    tab === 'archived' ? r.status === 'archived' : r.status !== 'archived',
  )
  if (q) list = list.filter((r) => `${r.title} ${r.body}`.toLowerCase().includes(q))
  return list.slice().sort(byManualOrder)
}

export function useCreateReminder() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (draft: ReminderDraft) => notesService.createReminder(draft),
    onSuccess: (created) => pullNotes(qc, [created.id], true),
  })
}

export function useUpdateReminder() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, draft }: { id: string; draft: ReminderDraft }) =>
      notesService.updateReminder(id, draft),
    onSuccess: (_d, { id }) => pullNotes(qc, [id], true),
  })
}

/** Exclui um lembrete ou tarefa (só o dono — a RLS `notes_delete` garante). */
export function useDeleteReminder() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => notesService.deleteNote(id),
    onSuccess: (_d, id) => dropNote(qc, id),
  })
}

/** Reconstrói um rascunho a partir de um lembrete (para updates parciais como fixar). */
function toDraft(r: Reminder): ReminderDraft {
  return {
    mode: 'edit',
    id: r.id,
    title: r.title,
    body: r.body,
    color: r.color,
    priority: r.priority,
    pinned: r.pinned,
    remindAt: r.remindAt,
    recurrence: r.recurrence,
    recurrenceRule: r.recurrenceRule ?? null,
    shares: r.shares,
    tags: r.tags,
    workspaceId: r.workspaceId,
    kind: r.kind,
    checklist: r.checklist,
    ownedByMe: r.mine,
    autoSnooze: r.autoSnooze,
    snoozeIntervalMin: r.snoozeIntervalMin,
  }
}

interface OptimisticCtx {
  prev?: Reminder[]
}

/** Escreve o patch no cache imediatamente (optimistic UI) e devolve o estado anterior. */
async function applyOptimistic(
  qc: ReturnType<typeof useQueryClient>,
  id: string,
  patch: Partial<Reminder>,
): Promise<OptimisticCtx> {
  await qc.cancelQueries({ queryKey: KEY })
  const prev = qc.getQueryData<Reminder[]>(KEY)
  qc.setQueryData<Reminder[]>(KEY, (old = []) => old.map((r) => (r.id === id ? { ...r, ...patch } : r)))
  return { prev }
}
function rollback(qc: ReturnType<typeof useQueryClient>, ctx: OptimisticCtx | undefined) {
  if (ctx?.prev) qc.setQueryData(KEY, ctx.prev)
}

export function useSetStatus() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: Status }) =>
      notesService.setStatus(id, status),
    onMutate: ({ id, status }) => applyOptimistic(qc, id, { status }),
    onError: (_e, _v, ctx) => rollback(qc, ctx),
    onSettled: (_d, _e, { id, status }) => {
      // Virada do dia da Logística: concluir uma rota mexe em OUTRAS notas (a Pré-Rota vira a do dia).
      if (isRoute(qc, id)) {
        qc.invalidateQueries({ queryKey: ['logistics-routes'] })
        if (status === 'archived') return qc.invalidateQueries({ queryKey: KEY })
      }
      return pullNotes(qc, [id], true)
    },
  })
}

/** Reagenda o disparo (snooze/recorrência), derivando time+status no cache na hora. */
export function useSetRemindAt() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, iso }: { id: string; iso: string | null }) => notesService.setRemindAt(id, iso),
    onMutate: async ({ id, iso }): Promise<OptimisticCtx> => {
      await qc.cancelQueries({ queryKey: KEY })
      const prev = qc.getQueryData<Reminder[]>(KEY)
      qc.setQueryData<Reminder[]>(KEY, (old = []) =>
        old.map((r) =>
          r.id === id
            ? {
                ...r,
                remindAt: iso,
                time: formatRemindAt(iso),
                status: r.status === 'archived' ? 'archived' : deriveStatus('active', iso),
              }
            : r,
        ),
      )
      return { prev }
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx),
    onSettled: (_d, _e, { id }) => pullNotes(qc, [id], true),
  })
}

/** Reordena uma nota (arrastar-e-mover): grava a nova `order` e reflete no cache na hora. */
export function useReorderNote() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, order }: { id: string; order: number }) => notesService.setNoteOrder(id, order),
    onMutate: ({ id, order }) => applyOptimistic(qc, id, { order }),
    onError: (_e, _v, ctx) => rollback(qc, ctx),
    onSettled: (_d, _e, { id }) => pullNotes(qc, [id], true),
  })
}

/** Fixa/desafixa um lembrete (via updateReminder, sem mexer na interface do serviço). */
export function useTogglePin() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (r: Reminder) =>
      notesService.updateReminder(r.id, toDraft({ ...r, pinned: !r.pinned })),
    onMutate: (r) => applyOptimistic(qc, r.id, { pinned: !r.pinned }),
    onError: (_e, _v, ctx) => rollback(qc, ctx),
    onSettled: (_d, _e, r) => pullNotes(qc, [r.id], true),
  })
}
