import { useMemo } from 'react'
import { useAppStore } from '@/store/useAppStore'
import { useReminders, useSetStatus } from '@/hooks/useReminders'
import { useToggleChecklistItem } from '@/hooks/useChecklist'
import { useRoutes } from '@/hooks/useLogistics'
import { useAddDayItem, useDayItems, useDayLog, useDeleteDayItem, useUpdateDayItem } from '@/hooks/useDay'
import { notesService } from '@/services/notesService'
import { addDays, buildIndexes, buildSuggestions, resolveItem, type ResolvedItem, type Suggestion } from '@/lib/day'
import type { DayItem } from '@/types'

/**
 * Tudo que a tela Meu Dia precisa para um dia: itens resolvidos (título vivo), sugestões, registro
 * do dia e as ações. Concluir um item que aponta para um lembrete/item de tarefa conclui lá também.
 */
export function useDayModel(day: string, enabled: boolean) {
  const meId = useAppStore((s) => s.userId)
  const showToast = useAppStore((s) => s.showToast)
  const { data: reminders = [] } = useReminders()
  const { data: routes = [] } = useRoutes(enabled)
  const { data: items = [], isLoading } = useDayItems(day, enabled)
  const { data: yesterday = [] } = useDayItems(addDays(day, -1), enabled)
  const { data: log = null } = useDayLog(day, enabled)
  const add = useAddDayItem()
  const update = useUpdateDayItem(day)
  const remove = useDeleteDayItem(day)
  const setStatus = useSetStatus()
  const toggleChecklist = useToggleChecklistItem()

  const { byId, byItemId } = useMemo(() => buildIndexes(reminders), [reminders])
  const resolved: ResolvedItem[] = useMemo(
    () => [...items].sort((a, b) => a.position - b.position).map((i) => resolveItem(i, byId, byItemId)),
    [items, byId, byItemId],
  )
  const top = resolved.filter((r) => r.item.isTop)
  const rest = resolved.filter((r) => !r.item.isTop)
  const doneCount = items.filter((i) => i.done).length

  const suggestions: Suggestion[] = useMemo(() => {
    // Itens de ontem que apontam para item de tarefa já resolvido não voltam como sugestão.
    const yesterdayOpen = yesterday.filter((i) => !(i.checklistItemId && byItemId.get(i.checklistItemId)?.note.checklist.find((c) => c.id === i.checklistItemId)?.done))
    return buildSuggestions({ day, reminders, todayItems: items, yesterdayItems: yesterdayOpen, routes, meId })
  }, [day, reminders, items, yesterday, routes, meId, byItemId])

  const addSuggestion = (s: Suggestion, isTop = false) =>
    add.mutateAsync({ day, noteId: s.noteId, checklistItemId: s.checklistItemId, text: s.text || (s.noteId || s.checklistItemId ? '' : s.title), isTop })

  const addText = (text: string, isTop = false) => {
    const t = text.trim()
    if (!t) return Promise.resolve(null)
    return add.mutateAsync({ day, text: t.slice(0, 500), isTop })
  }

  /** Marca/desmarca. Referência a item de tarefa → resolve o item; a lembrete → conclui/reabre. */
  const toggleDone = async (r: ResolvedItem) => {
    const done = !r.item.done
    update.mutate({ id: r.item.id, patch: { done } })
    try {
      if (r.item.checklistItemId && r.note) {
        const cur = r.note.checklist.find((c) => c.id === r.item.checklistItemId)
        if (cur && cur.done !== done) await toggleChecklist.mutateAsync({ itemId: r.item.checklistItemId, done })
      } else if (r.note && r.note.kind === 'reminder') {
        if (r.note.mine) {
          if (done && r.note.status !== 'archived') await setStatus.mutateAsync({ id: r.note.id, status: 'archived' })
          if (!done && r.note.status === 'archived') await setStatus.mutateAsync({ id: r.note.id, status: 'active' })
        } else if (done) {
          void notesService.markResponse(r.note.id, 'done')
        }
      }
    } catch {
      showToast('Marcado no seu dia; não deu para concluir na origem')
    }
  }

  const setTop = (item: DayItem, isTop: boolean) => {
    if (isTop && top.length >= 3) {
      showToast('O Top 3 já está cheio')
      return
    }
    update.mutate({ id: item.id, patch: { isTop } })
  }

  /** Leva o item para amanhã (mesmo item, outra data). */
  const moveToTomorrow = (item: DayItem) => {
    update.mutate({ id: item.id, patch: { day: addDays(day, 1), isTop: false, done: false } })
    showToast('Movido para amanhã')
  }

  return {
    meId,
    reminders,
    items,
    resolved,
    top,
    rest,
    doneCount,
    total: items.length,
    yesterday,
    suggestions,
    log,
    isLoading,
    addSuggestion,
    addText,
    toggleDone,
    setTop,
    moveToTomorrow,
    update,
    remove,
    add,
  }
}

export type DayModel = ReturnType<typeof useDayModel>
