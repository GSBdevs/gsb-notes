import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { isRoute, NOTES_KEY, noteIdOfItem, pullNotes } from '@/lib/notesSync'
import { notesService } from '@/services/notesService'
import type { Reminder } from '@/types'

const REMINDERS = NOTES_KEY

/** Atualiza só a tarefa dona do item. */
const pullItemNote = (qc: QueryClient, itemId: string) => {
  const noteId = noteIdOfItem(qc, itemId)
  return noteId ? pullNotes(qc, [noteId], true) : qc.invalidateQueries({ queryKey: REMINDERS })
}

/** Adiciona um item ao fim da checklist de uma tarefa (só quem edita). */
export function useAddChecklistItem() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ noteId, text }: { noteId: string; text: string }) =>
      notesService.addChecklistItem(noteId, text),
    onSuccess: (_d, { noteId }) => pullNotes(qc, [noteId], true),
  })
}

export function useRenameChecklistItem() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ itemId, text }: { itemId: string; text: string }) =>
      notesService.renameChecklistItem(itemId, text),
    onSuccess: (_d, { itemId }) => pullItemNote(qc, itemId),
  })
}

export function useRemoveChecklistItem() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (itemId: string) => notesService.removeChecklistItem(itemId),
    onSuccess: (_d, itemId) => pullItemNote(qc, itemId),
  })
}

/** Atribui (ou limpa) o responsável de um item de checklist. */
export function useAssignChecklistItem() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ itemId, userId }: { itemId: string; userId: string | null }) =>
      notesService.assignChecklistItem(itemId, userId),
    onSuccess: (_d, { itemId }) => pullItemNote(qc, itemId),
  })
}

/** Reordena a checklist (arrastar-e-mover). Optimista para o arraste não "voltar" antes do refetch. */
export function useReorderChecklist() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ noteId, orderedIds }: { noteId: string; orderedIds: string[] }) =>
      notesService.reorderChecklist(noteId, orderedIds),
    onMutate: async ({ noteId, orderedIds }) => {
      await qc.cancelQueries({ queryKey: REMINDERS })
      const prev = qc.getQueryData<Reminder[]>(REMINDERS)
      qc.setQueryData<Reminder[]>(REMINDERS, (old = []) =>
        old.map((r) => {
          if (r.id !== noteId) return r
          const byId = new Map(r.checklist.map((c) => [c.id, c]))
          const reordered = orderedIds.map((id) => byId.get(id)).filter(Boolean) as Reminder['checklist']
          const rest = r.checklist.filter((c) => !c.id || !orderedIds.includes(c.id))
          return { ...r, checklist: [...reordered, ...rest] }
        }),
      )
      return { prev }
    },
    onError: (_e, _v, ctx) => {
      const prev = (ctx as { prev?: Reminder[] } | undefined)?.prev
      if (prev) qc.setQueryData(REMINDERS, prev)
    },
    onSettled: (_d, _e, { noteId }) => pullNotes(qc, [noteId], true),
  })
}

/**
 * Marca/desmarca um item. Liberado a qualquer um que veja a tarefa (a RPC no banco autoriza).
 * Optimistic para o toque não "piscar"; a conclusão automática vem no refetch.
 */
export function useToggleChecklistItem() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ itemId, done, failed = false }: { itemId: string; done: boolean; failed?: boolean }) =>
      notesService.toggleChecklistItem(itemId, done, failed),
    onMutate: async ({ itemId, done, failed = false }) => {
      await qc.cancelQueries({ queryKey: REMINDERS })
      const prev = qc.getQueryData<Reminder[]>(REMINDERS)
      qc.setQueryData<Reminder[]>(REMINDERS, (old = []) =>
        old.map((r) => ({
          ...r,
          checklist: r.checklist.map((c) => (c.id === itemId ? { ...c, done, failed: done && failed } : c)),
        })),
      )
      return { prev }
    },
    onError: (_e, _v, ctx) => {
      const prev = (ctx as { prev?: Reminder[] } | undefined)?.prev
      if (prev) qc.setQueryData(REMINDERS, prev)
    },
    onSettled: async (_d, _e, { itemId }) => {
      const noteId = noteIdOfItem(qc, itemId)
      const route = isRoute(qc, noteId)
      await pullItemNote(qc, itemId)
      if (!route) return
      // Logística: concluir a Rota do dia dispara a virada (vagas mudam) — atualiza já, sem esperar o realtime.
      qc.invalidateQueries({ queryKey: ['logistics-routes'] })
      // A virada mexe em OUTRAS notas (a Pré-Rota vira a Rota do dia): aí vale a lista inteira.
      const now = qc.getQueryData<Reminder[]>(REMINDERS)?.find((r) => r.id === noteId)
      if (!now || now.status === 'archived') void qc.invalidateQueries({ queryKey: REMINDERS })
    },
  })
}
