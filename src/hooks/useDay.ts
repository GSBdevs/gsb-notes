import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { dayService } from '@/services/dayService'
import type { DayItem, DayItemPatch, DayLogPatch, NewDayItem, WeekGoal } from '@/types'

/** Meu Dia (doc 23). `enabled` = sou master (ferramenta de teste). */

const itemsKey = (day: string) => ['day-items', day] as const
const logKey = (day: string) => ['day-log', day] as const
const HABITS = ['habits'] as const
const checksKey = (from: string, to: string) => ['habit-checks', from, to] as const
const goalsKey = (week: string) => ['week-goals', week] as const
const teamKey = (day: string) => ['day-team', day] as const

export function useDayItems(day: string, enabled = true) {
  return useQuery({ queryKey: itemsKey(day), queryFn: () => dayService.listItems(day), enabled, staleTime: 15_000 })
}

export function useAddDayItem() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: NewDayItem) => dayService.addItem(input),
    onSettled: (_d, _e, v) => qc.invalidateQueries({ queryKey: itemsKey(v.day) }),
  })
}

export function useUpdateDayItem(day: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: DayItemPatch }) => dayService.updateItem(id, patch),
    onMutate: async ({ id, patch }) => {
      await qc.cancelQueries({ queryKey: itemsKey(day) })
      const prev = qc.getQueryData<DayItem[]>(itemsKey(day))
      qc.setQueryData<DayItem[]>(itemsKey(day), (old = []) => old.map((i) => (i.id === id ? { ...i, ...patch } : i)))
      return { prev }
    },
    onError: (_e, _v, ctx) => {
      const prev = (ctx as { prev?: DayItem[] } | undefined)?.prev
      if (prev) qc.setQueryData(itemsKey(day), prev)
    },
    onSettled: (_d, _e, v) => {
      qc.invalidateQueries({ queryKey: itemsKey(day) })
      if (v.patch.day && v.patch.day !== day) qc.invalidateQueries({ queryKey: itemsKey(v.patch.day) })
    },
  })
}

export function useDeleteDayItem(day: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => dayService.deleteItem(id),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: itemsKey(day) })
      const prev = qc.getQueryData<DayItem[]>(itemsKey(day))
      qc.setQueryData<DayItem[]>(itemsKey(day), (old = []) => old.filter((i) => i.id !== id))
      return { prev }
    },
    onError: (_e, _v, ctx) => {
      const prev = (ctx as { prev?: DayItem[] } | undefined)?.prev
      if (prev) qc.setQueryData(itemsKey(day), prev)
    },
    onSettled: () => qc.invalidateQueries({ queryKey: itemsKey(day) }),
  })
}

export function useDayLog(day: string, enabled = true) {
  return useQuery({ queryKey: logKey(day), queryFn: () => dayService.getLog(day), enabled, staleTime: 15_000 })
}

export function useSaveDayLog(day: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (patch: DayLogPatch) => dayService.saveLog(day, patch),
    onSettled: () => qc.invalidateQueries({ queryKey: logKey(day) }),
  })
}

export function useHabits(enabled = true) {
  return useQuery({ queryKey: HABITS, queryFn: () => dayService.listHabits(), enabled, staleTime: 60_000 })
}

export function useAddHabit() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (title: string) => dayService.addHabit(title),
    onSettled: () => qc.invalidateQueries({ queryKey: HABITS }),
  })
}

export function useArchiveHabit() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => dayService.archiveHabit(id),
    onSettled: () => qc.invalidateQueries({ queryKey: HABITS }),
  })
}

export function useHabitChecks(from: string, to: string, enabled = true) {
  return useQuery({ queryKey: checksKey(from, to), queryFn: () => dayService.listHabitChecks(from, to), enabled, staleTime: 30_000 })
}

export function useSetHabitCheck() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ habitId, day, on }: { habitId: string; day: string; on: boolean }) =>
      dayService.setHabitCheck(habitId, day, on),
    onSettled: () => qc.invalidateQueries({ queryKey: ['habit-checks'] }),
  })
}

export function useWeekGoals(week: string, enabled = true) {
  return useQuery({ queryKey: goalsKey(week), queryFn: () => dayService.listGoals(week), enabled, staleTime: 60_000 })
}

export function useAddGoal(week: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (text: string) => dayService.addGoal(week, text),
    onSettled: () => qc.invalidateQueries({ queryKey: goalsKey(week) }),
  })
}

export function useUpdateGoal(week: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<Pick<WeekGoal, 'text' | 'done' | 'position'>> }) =>
      dayService.updateGoal(id, patch),
    onSettled: () => qc.invalidateQueries({ queryKey: goalsKey(week) }),
  })
}

export function useDeleteGoal(week: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => dayService.deleteGoal(id),
    onSettled: () => qc.invalidateQueries({ queryKey: goalsKey(week) }),
  })
}

export function useTeamDay(day: string, enabled: boolean) {
  return useQuery({ queryKey: teamKey(day), queryFn: () => dayService.listTeam(day), enabled, staleTime: 30_000 })
}
