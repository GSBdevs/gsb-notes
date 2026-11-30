import { supabase, hasSupabase } from './supabase'
import type {
  DayItem,
  DayItemPatch,
  DayLog,
  DayLogPatch,
  Habit,
  HabitCheck,
  NewDayItem,
  TeamDay,
  WeekGoal,
} from '@/types'

/**
 * Meu Dia (doc 23, migração 0043). Ferramenta de teste: o banco só libera para o master
 * (`day_enabled()`). A UI nunca fala com o Supabase direto — tudo passa por aqui.
 */
export interface DayService {
  listItems(day: string): Promise<DayItem[]>
  addItem(input: NewDayItem): Promise<DayItem>
  updateItem(id: string, patch: DayItemPatch): Promise<void>
  deleteItem(id: string): Promise<void>

  getLog(day: string): Promise<DayLog | null>
  saveLog(day: string, patch: DayLogPatch): Promise<void>

  listHabits(): Promise<Habit[]>
  addHabit(title: string): Promise<void>
  archiveHabit(id: string): Promise<void>
  listHabitChecks(from: string, to: string): Promise<HabitCheck[]>
  setHabitCheck(habitId: string, day: string, on: boolean): Promise<void>

  listGoals(weekStart: string): Promise<WeekGoal[]>
  addGoal(weekStart: string, text: string): Promise<void>
  updateGoal(id: string, patch: Partial<Pick<WeekGoal, 'text' | 'done' | 'position'>>): Promise<void>
  deleteGoal(id: string): Promise<void>

  /** Dia da equipe (só gerentes recebem linhas de outras pessoas — a RLS decide). */
  listTeam(day: string): Promise<TeamDay>
}

// ── Supabase ─────────────────────────────────────────────────────────────────

interface ItemRow {
  id: string
  user_id: string
  day: string
  note_id: string | null
  checklist_item_id: string | null
  text: string
  is_top: boolean
  done: boolean
  position: number
  start_time: string | null
  duration_min: number | null
  note: { title: string } | null
  item: { text: string } | null
}
interface LogRow {
  user_id: string
  day: string
  intention: string
  note: string
  mood: number | null
  focus_minutes: number
  planned_at: string | null
  closed_at: string | null
  ai_summary: string
}

const ITEM_SELECT =
  'id, user_id, day, note_id, checklist_item_id, text, is_top, done, position, start_time, duration_min, note:notes(title), item:note_checklist_items(text)'

function toItem(r: ItemRow): DayItem {
  return {
    id: r.id,
    userId: r.user_id,
    day: r.day,
    noteId: r.note_id,
    checklistItemId: r.checklist_item_id,
    text: r.text,
    label: r.item?.text ?? r.note?.title ?? null,
    isTop: r.is_top,
    done: r.done,
    position: r.position,
    startTime: r.start_time ? r.start_time.slice(0, 5) : null,
    durationMin: r.duration_min,
  }
}

function toLog(r: LogRow): DayLog {
  return {
    userId: r.user_id,
    day: r.day,
    intention: r.intention,
    note: r.note,
    mood: r.mood,
    focusMinutes: r.focus_minutes,
    plannedAt: r.planned_at,
    closedAt: r.closed_at,
    aiSummary: r.ai_summary,
  }
}

function sb() {
  if (!supabase) throw new Error('Supabase não configurado.')
  return supabase
}

async function myId(): Promise<string> {
  const { data } = await sb().auth.getSession()
  const id = data.session?.user.id
  if (!id) throw new Error('Sessão expirada. Entre de novo.')
  return id
}

class SupabaseDayService implements DayService {
  async listItems(day: string): Promise<DayItem[]> {
    const uid = await myId()
    const { data, error } = await sb()
      .from('day_items')
      .select(ITEM_SELECT)
      .eq('user_id', uid)
      .eq('day', day)
      .order('position')
    if (error) throw error
    return ((data ?? []) as unknown as ItemRow[]).map(toItem)
  }

  async addItem(input: NewDayItem): Promise<DayItem> {
    const { data, error } = await sb()
      .from('day_items')
      .insert({
        day: input.day,
        note_id: input.noteId ?? null,
        checklist_item_id: input.checklistItemId ?? null,
        text: input.text ?? '',
        is_top: input.isTop ?? false,
        start_time: input.startTime ?? null,
        duration_min: input.durationMin ?? null,
        position: Date.now() % 2_000_000_000,
      })
      .select(ITEM_SELECT)
      .single()
    if (error) throw error
    return toItem(data as unknown as ItemRow)
  }

  async updateItem(id: string, patch: DayItemPatch): Promise<void> {
    const row: Record<string, unknown> = {}
    if (patch.isTop !== undefined) row.is_top = patch.isTop
    if (patch.done !== undefined) row.done = patch.done
    if (patch.position !== undefined) row.position = patch.position
    if (patch.startTime !== undefined) row.start_time = patch.startTime
    if (patch.durationMin !== undefined) row.duration_min = patch.durationMin
    if (patch.text !== undefined) row.text = patch.text
    if (patch.day !== undefined) row.day = patch.day
    const { error } = await sb().from('day_items').update(row).eq('id', id)
    if (error) throw error
  }

  async deleteItem(id: string): Promise<void> {
    const { error } = await sb().from('day_items').delete().eq('id', id)
    if (error) throw error
  }

  async getLog(day: string): Promise<DayLog | null> {
    const uid = await myId()
    const { data, error } = await sb().from('day_logs').select('*').eq('user_id', uid).eq('day', day).maybeSingle()
    if (error) throw error
    return data ? toLog(data as LogRow) : null
  }

  async saveLog(day: string, patch: DayLogPatch): Promise<void> {
    const uid = await myId()
    const row: Record<string, unknown> = { user_id: uid, day, updated_at: new Date().toISOString() }
    if (patch.intention !== undefined) row.intention = patch.intention
    if (patch.note !== undefined) row.note = patch.note
    if (patch.mood !== undefined) row.mood = patch.mood
    if (patch.focusMinutes !== undefined) row.focus_minutes = patch.focusMinutes
    if (patch.plannedAt !== undefined) row.planned_at = patch.plannedAt
    if (patch.closedAt !== undefined) row.closed_at = patch.closedAt
    if (patch.aiSummary !== undefined) row.ai_summary = patch.aiSummary
    const { error } = await sb().from('day_logs').upsert(row, { onConflict: 'user_id,day' })
    if (error) throw error
  }

  async listHabits(): Promise<Habit[]> {
    const uid = await myId()
    const { data, error } = await sb()
      .from('habits')
      .select('id, title, position')
      .eq('user_id', uid)
      .eq('archived', false)
      .order('position')
    if (error) throw error
    return (data ?? []) as Habit[]
  }

  async addHabit(title: string): Promise<void> {
    const { error } = await sb().from('habits').insert({ title: title.trim().slice(0, 80), position: Date.now() % 2_000_000_000 })
    if (error) throw error
  }

  async archiveHabit(id: string): Promise<void> {
    const { error } = await sb().from('habits').update({ archived: true }).eq('id', id)
    if (error) throw error
  }

  async listHabitChecks(from: string, to: string): Promise<HabitCheck[]> {
    const uid = await myId()
    const { data, error } = await sb()
      .from('habit_checks')
      .select('habit_id, day')
      .eq('user_id', uid)
      .gte('day', from)
      .lte('day', to)
    if (error) throw error
    return ((data ?? []) as { habit_id: string; day: string }[]).map((r) => ({ habitId: r.habit_id, day: r.day }))
  }

  async setHabitCheck(habitId: string, day: string, on: boolean): Promise<void> {
    if (on) {
      const { error } = await sb().from('habit_checks').upsert({ habit_id: habitId, day }, { onConflict: 'habit_id,day' })
      if (error) throw error
    } else {
      const { error } = await sb().from('habit_checks').delete().eq('habit_id', habitId).eq('day', day)
      if (error) throw error
    }
  }

  async listGoals(weekStart: string): Promise<WeekGoal[]> {
    const uid = await myId()
    const { data, error } = await sb()
      .from('week_goals')
      .select('id, week_start, text, done, position')
      .eq('user_id', uid)
      .eq('week_start', weekStart)
      .order('position')
    if (error) throw error
    return ((data ?? []) as { id: string; week_start: string; text: string; done: boolean; position: number }[]).map((r) => ({
      id: r.id,
      weekStart: r.week_start,
      text: r.text,
      done: r.done,
      position: r.position,
    }))
  }

  async addGoal(weekStart: string, text: string): Promise<void> {
    const { error } = await sb()
      .from('week_goals')
      .insert({ week_start: weekStart, text: text.trim().slice(0, 200), position: Date.now() % 2_000_000_000 })
    if (error) throw error
  }

  async updateGoal(id: string, patch: Partial<Pick<WeekGoal, 'text' | 'done' | 'position'>>): Promise<void> {
    const { error } = await sb().from('week_goals').update(patch).eq('id', id)
    if (error) throw error
  }

  async deleteGoal(id: string): Promise<void> {
    const { error } = await sb().from('week_goals').delete().eq('id', id)
    if (error) throw error
  }

  async listTeam(day: string): Promise<TeamDay> {
    const [items, logs] = await Promise.all([
      sb().from('day_items').select(ITEM_SELECT).eq('day', day).order('position'),
      sb().from('day_logs').select('*').eq('day', day),
    ])
    if (items.error) throw items.error
    if (logs.error) throw logs.error
    return {
      items: ((items.data ?? []) as unknown as ItemRow[]).map(toItem),
      logs: ((logs.data ?? []) as LogRow[]).map(toLog),
    }
  }
}

// ── Mock (sem .env): localStorage, para ver as telas no preview ─────────────

const MOCK_KEY = 'sb-notas.day.v1'
const MOCK_UID = 'mock-user'

interface MockDb {
  items: DayItem[]
  logs: DayLog[]
  habits: (Habit & { archived: boolean })[]
  checks: HabitCheck[]
  goals: WeekGoal[]
}

function load(): MockDb {
  try {
    const raw = localStorage.getItem(MOCK_KEY)
    if (raw) return { items: [], logs: [], habits: [], checks: [], goals: [], ...JSON.parse(raw) }
  } catch {
    /* sem storage */
  }
  return { items: [], logs: [], habits: [], checks: [], goals: [] }
}
function save(db: MockDb) {
  try {
    localStorage.setItem(MOCK_KEY, JSON.stringify(db))
  } catch {
    /* sem storage */
  }
}
const uid = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Math.random()))

class MockDayService implements DayService {
  async listItems(day: string) {
    return load().items.filter((i) => i.day === day).sort((a, b) => a.position - b.position)
  }
  async addItem(input: NewDayItem) {
    const db = load()
    const item: DayItem = {
      id: uid(),
      userId: MOCK_UID,
      day: input.day,
      noteId: input.noteId ?? null,
      checklistItemId: input.checklistItemId ?? null,
      text: input.text ?? '',
      label: null,
      isTop: input.isTop ?? false,
      done: false,
      position: Date.now() % 2_000_000_000,
      startTime: input.startTime ?? null,
      durationMin: input.durationMin ?? null,
    }
    db.items.push(item)
    save(db)
    return item
  }
  async updateItem(id: string, patch: DayItemPatch) {
    const db = load()
    db.items = db.items.map((i) => (i.id === id ? { ...i, ...patch } : i))
    save(db)
  }
  async deleteItem(id: string) {
    const db = load()
    db.items = db.items.filter((i) => i.id !== id)
    save(db)
  }
  async getLog(day: string) {
    return load().logs.find((l) => l.day === day) ?? null
  }
  async saveLog(day: string, patch: DayLogPatch) {
    const db = load()
    const cur =
      db.logs.find((l) => l.day === day) ??
      ({ userId: MOCK_UID, day, intention: '', note: '', mood: null, focusMinutes: 0, plannedAt: null, closedAt: null, aiSummary: '' } as DayLog)
    db.logs = [...db.logs.filter((l) => l.day !== day), { ...cur, ...patch }]
    save(db)
  }
  async listHabits() {
    return load()
      .habits.filter((h) => !h.archived)
      .sort((a, b) => a.position - b.position)
      .map(({ id, title, position }) => ({ id, title, position }))
  }
  async addHabit(title: string) {
    const db = load()
    db.habits.push({ id: uid(), title: title.trim().slice(0, 80), position: Date.now() % 2_000_000_000, archived: false })
    save(db)
  }
  async archiveHabit(id: string) {
    const db = load()
    db.habits = db.habits.map((h) => (h.id === id ? { ...h, archived: true } : h))
    save(db)
  }
  async listHabitChecks(from: string, to: string) {
    return load().checks.filter((c) => c.day >= from && c.day <= to)
  }
  async setHabitCheck(habitId: string, day: string, on: boolean) {
    const db = load()
    db.checks = db.checks.filter((c) => !(c.habitId === habitId && c.day === day))
    if (on) db.checks.push({ habitId, day })
    save(db)
  }
  async listGoals(weekStart: string) {
    return load().goals.filter((g) => g.weekStart === weekStart).sort((a, b) => a.position - b.position)
  }
  async addGoal(weekStart: string, text: string) {
    const db = load()
    db.goals.push({ id: uid(), weekStart, text: text.trim().slice(0, 200), done: false, position: Date.now() % 2_000_000_000 })
    save(db)
  }
  async updateGoal(id: string, patch: Partial<Pick<WeekGoal, 'text' | 'done' | 'position'>>) {
    const db = load()
    db.goals = db.goals.map((g) => (g.id === id ? { ...g, ...patch } : g))
    save(db)
  }
  async deleteGoal(id: string) {
    const db = load()
    db.goals = db.goals.filter((g) => g.id !== id)
    save(db)
  }
  async listTeam(day: string) {
    const db = load()
    return { items: db.items.filter((i) => i.day === day), logs: db.logs.filter((l) => l.day === day) }
  }
}

export const dayService: DayService = hasSupabase ? new SupabaseDayService() : new MockDayService()
