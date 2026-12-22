import type { DayItem, Reminder, RouteMeta } from '@/types'

/** Data local 'YYYY-MM-DD' (o dia vira pelo relógio do aparelho). */
export function localDay(d: Date = new Date()): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** Soma dias a uma data 'YYYY-MM-DD'. */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number)
  return localDay(new Date(y, m - 1, d + n))
}

/** Segunda-feira da semana da data. */
export function weekStartOf(day: string): string {
  const [y, m, d] = day.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  const dow = (date.getDay() + 6) % 7 // segunda = 0
  return localDay(new Date(y, m - 1, d - dow))
}

export function dayLabel(day: string): string {
  const [y, m, d] = day.split('-').map(Number)
  const s = new Date(y, m - 1, d).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** 'HH:MM' de um ISO, no fuso local. */
export function hhmmOf(iso: string): string {
  return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
}

/** Minutos desde 00:00 de um 'HH:MM'. */
export function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + (m || 0)
}

/** Já passou do horário 'HH:MM' hoje? */
export function isPast(hhmm: string, now: Date = new Date()): boolean {
  return now.getHours() * 60 + now.getMinutes() >= minutesOf(hhmm)
}

function sameLocalDay(iso: string | null, day: string): boolean {
  return !!iso && localDay(new Date(iso)) === day
}

/** Como o item aparece: título vivo (dos lembretes carregados) → título do banco → texto. */
export interface ResolvedItem {
  item: DayItem
  title: string
  /** Contexto curto: "Lembrete · 14:30", "Tarefa · 2 de 4", "Item de Estoque"… */
  meta: string
  /** Nota viva referenciada (quando visível). */
  note: Reminder | null
  /** Não dá para ver o que é (nota privada de outra pessoa ou apagada). */
  hidden: boolean
}

export function resolveItem(item: DayItem, byId: Map<string, Reminder>, byItemId: Map<string, { note: Reminder; text: string }>): ResolvedItem {
  if (item.checklistItemId) {
    const hit = byItemId.get(item.checklistItemId)
    if (hit) return { item, title: hit.text, meta: `Item de ${hit.note.title || 'tarefa'}`, note: hit.note, hidden: false }
    return { item, title: item.label ?? 'Item privado', meta: 'Item de tarefa', note: null, hidden: !item.label }
  }
  if (item.noteId) {
    const n = byId.get(item.noteId)
    if (n) return { item, title: n.title || 'Sem título', meta: noteMeta(n), note: n, hidden: false }
    return { item, title: item.label ?? 'Item privado', meta: '', note: null, hidden: !item.label }
  }
  return { item, title: item.text, meta: 'Item do dia', note: null, hidden: false }
}

export function noteMeta(n: Reminder): string {
  if (n.kind === 'route') return 'Rota do dia'
  if (n.kind === 'doc') {
    const total = n.checklist.length
    const done = n.checklist.filter((c) => c.done).length
    return total ? `Tarefa · ${done} de ${total}` : 'Tarefa'
  }
  if (n.kind === 'block') return 'Bloco'
  return n.remindAt ? `Lembrete · ${hhmmOf(n.remindAt)}` : 'Lembrete'
}

export function buildIndexes(reminders: Reminder[]) {
  const byId = new Map<string, Reminder>()
  const byItemId = new Map<string, { note: Reminder; text: string }>()
  for (const r of reminders) {
    byId.set(r.id, r)
    for (const c of r.checklist) if (c.id) byItemId.set(c.id, { note: r, text: c.text })
  }
  return { byId, byItemId }
}

export interface Suggestion {
  key: string
  title: string
  reason: string
  /** Cor do chip: atraso em vermelho, rota em amarelo, o resto neutro. */
  tone: 'late' | 'route' | 'plain'
  noteId: string | null
  checklistItemId: string | null
  text: string
}

/**
 * Sugestões do dia (direção A do doc 23). Regras simples e explicáveis, em ordem:
 * rota do dia do técnico → atrasados → horário hoje → itens atribuídos a mim → fixados → o que
 * não foi feito ontem. Ignora o que já está no dia.
 */
export function buildSuggestions(args: {
  day: string
  reminders: Reminder[]
  todayItems: DayItem[]
  yesterdayItems: DayItem[]
  routes: RouteMeta[]
  meId: string | null
  limit?: number
}): Suggestion[] {
  const { day, reminders, todayItems, yesterdayItems, routes, meId, limit = 8 } = args
  const haveNote = new Set(todayItems.map((i) => i.noteId).filter(Boolean) as string[])
  const haveItem = new Set(todayItems.map((i) => i.checklistItemId).filter(Boolean) as string[])
  const haveText = new Set(todayItems.filter((i) => !i.noteId && !i.checklistItemId).map((i) => i.text.trim().toLowerCase()))
  const out: Suggestion[] = []
  const seen = new Set<string>()
  const push = (s: Suggestion) => {
    if (seen.has(s.key)) return
    if (s.noteId && haveNote.has(s.noteId)) return
    if (s.checklistItemId && haveItem.has(s.checklistItemId)) return
    if (!s.noteId && !s.checklistItemId && haveText.has(s.text.trim().toLowerCase())) return
    seen.add(s.key)
    out.push(s)
  }
  const active = reminders.filter((r) => r.status !== 'archived')
  const startOfDay = new Date(`${day}T00:00:00`).getTime()

  // 1) Rota do dia atribuída a mim.
  for (const m of routes) {
    if (m.slot !== 'rota' || !meId || m.technicianId !== meId) continue
    const n = active.find((r) => r.id === m.noteId)
    if (n) push({ key: `n:${n.id}`, title: n.title || 'Rota do dia', reason: 'Logística', tone: 'route', noteId: n.id, checklistItemId: null, text: '' })
  }
  // 2) Lembretes atrasados.
  for (const r of active) {
    if (r.kind !== 'reminder' || !r.remindAt) continue
    const t = new Date(r.remindAt).getTime()
    if (t >= startOfDay) continue
    const days = Math.max(1, Math.round((startOfDay - t) / 86_400_000))
    push({ key: `n:${r.id}`, title: r.title || 'Sem título', reason: `atrasado ${days}d`, tone: 'late', noteId: r.id, checklistItemId: null, text: '' })
  }
  // 3) Lembretes com horário hoje.
  for (const r of active) {
    if (r.kind !== 'reminder' || !sameLocalDay(r.remindAt, day)) continue
    push({ key: `n:${r.id}`, title: r.title || 'Sem título', reason: hhmmOf(r.remindAt!), tone: 'plain', noteId: r.id, checklistItemId: null, text: '' })
  }
  // 4) Itens de tarefa atribuídos a mim e em aberto.
  for (const r of active) {
    if (r.kind !== 'doc' && r.kind !== 'route') continue
    for (const c of r.checklist) {
      if (!c.id || c.done || !meId || c.assigneeId !== meId) continue
      push({ key: `c:${c.id}`, title: c.text, reason: `em ${r.title || 'tarefa'}`, tone: 'plain', noteId: null, checklistItemId: c.id, text: '' })
    }
  }
  // 5) Fixados.
  for (const r of active) {
    if (!r.pinned || (r.kind !== 'reminder' && r.kind !== 'doc')) continue
    push({ key: `n:${r.id}`, title: r.title || 'Sem título', reason: 'fixado', tone: 'plain', noteId: r.id, checklistItemId: null, text: '' })
  }
  // 6) O que ficou de ontem.
  for (const i of yesterdayItems) {
    if (i.done) continue
    const key = i.noteId ? `n:${i.noteId}` : i.checklistItemId ? `c:${i.checklistItemId}` : `t:${i.text.trim().toLowerCase()}`
    const ref = i.noteId ? reminders.find((r) => r.id === i.noteId) : null
    if (i.noteId && (!ref || ref.status === 'archived')) continue
    push({
      key,
      title: ref?.title || i.label || i.text || 'Item de ontem',
      reason: 'ontem',
      tone: 'plain',
      noteId: i.noteId,
      checklistItemId: i.checklistItemId,
      text: i.noteId || i.checklistItemId ? '' : i.text,
    })
  }
  return out.slice(0, limit)
}
