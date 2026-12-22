import { useEffect, useState } from 'react'
import type { Suggestion } from '@/lib/day'
import { addDays, weekStartOf } from '@/lib/day'
import { useAppStore } from '@/store/useAppStore'
import {
  useAddGoal,
  useAddHabit,
  useArchiveHabit,
  useDeleteGoal,
  useHabitChecks,
  useHabits,
  useSaveDayLog,
  useSetHabitCheck,
  useUpdateGoal,
  useWeekGoals,
} from '@/hooks/useDay'
import type { DayLog } from '@/types'
import { Icon } from '@/components/ui/Icon'
import { AutoTextarea } from '@/components/ui/AutoTextarea'

/** Moldura comum dos cards do Meu Dia. */
export function Card({
  title,
  icon,
  aside,
  children,
}: {
  title: string
  icon: string
  aside?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section className="rounded-xl border border-border bg-bg-surface p-4">
      <header className="mb-3 flex items-center gap-2">
        <Icon name={icon} size={15} className="text-text-muted" />
        <h3 className="flex-1 text-[13px] font-bold uppercase tracking-[.06em] text-text-secondary">{title}</h3>
        {aside}
      </header>
      {children}
    </section>
  )
}

const inputCls =
  'h-9 min-w-0 flex-1 rounded-md border border-border bg-bg-base px-3 text-[13.5px] text-text-primary outline-none focus:border-accent'

// ── Sugestões ────────────────────────────────────────────────────────────────

export function SuggestionsCard({ suggestions, onAdd }: { suggestions: Suggestion[]; onAdd: (s: Suggestion) => void }) {
  if (suggestions.length === 0) return null
  return (
    <Card title="Sugestões" icon="sparkles" aside={<span className="text-[12px] font-semibold text-text-muted">{suggestions.length}</span>}>
      <div className="flex flex-col gap-1.5">
        {suggestions.map((s) => (
          <div key={s.key} className="flex items-center gap-2 rounded-md border border-dashed border-border-strong px-2.5 py-2">
            <span className="min-w-0 flex-1 break-words text-[13px] text-text-secondary">{s.title}</span>
            <span
              className={`flex-none whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                s.tone === 'late'
                  ? 'bg-[#ef44441f] text-danger'
                  : s.tone === 'route'
                    ? 'bg-accent-surface text-accent-ink'
                    : 'bg-bg-elevated-2 text-text-muted'
              }`}
            >
              {s.reason}
            </span>
            <button
              type="button"
              onClick={() => onAdd(s)}
              title="Adicionar ao dia"
              aria-label={`Adicionar ${s.title} ao dia`}
              className="grid h-7 w-7 flex-none place-items-center rounded-md border border-border-strong bg-bg-elevated-2 text-text-primary hover:border-accent"
            >
              <Icon name="plus" size={14} />
            </button>
          </div>
        ))}
      </div>
    </Card>
  )
}

// ── Metas da semana ──────────────────────────────────────────────────────────

export function GoalsCard({ day }: { day: string }) {
  const week = weekStartOf(day)
  const { data: goals = [] } = useWeekGoals(week)
  const add = useAddGoal(week)
  const upd = useUpdateGoal(week)
  const del = useDeleteGoal(week)
  const [text, setText] = useState('')

  const submit = () => {
    const t = text.trim()
    if (!t) return
    add.mutate(t)
    setText('')
  }

  return (
    <Card title="Metas da semana" icon="target" aside={<span className="text-[12px] text-text-muted">{goals.filter((g) => g.done).length}/{goals.length}</span>}>
      <div className="flex flex-col gap-1.5">
        {goals.map((g) => (
          <div key={g.id} className="group flex items-start gap-2">
            <button
              type="button"
              role="checkbox"
              aria-checked={g.done}
              onClick={() => upd.mutate({ id: g.id, patch: { done: !g.done } })}
              className={`mt-0.5 grid h-4 w-4 flex-none place-items-center rounded-[4px] border ${
                g.done ? 'border-[var(--success)] bg-[var(--success)] text-[#0A0A0B]' : 'border-border-strong text-transparent'
              }`}
              aria-label={g.done ? 'Reabrir meta' : 'Concluir meta'}
            >
              <Icon name="check" size={10} strokeWidth={3} />
            </button>
            <span className={`min-w-0 flex-1 break-words text-[13.5px] ${g.done ? 'text-text-muted line-through' : ''}`}>{g.text}</span>
            <button
              type="button"
              onClick={() => del.mutate(g.id)}
              className="grid h-6 w-6 flex-none place-items-center rounded text-text-muted opacity-60 hover:text-danger group-hover:opacity-100"
              aria-label="Remover meta"
            >
              <Icon name="x" size={13} />
            </button>
          </div>
        ))}
        {goals.length < 5 && (
          <div className="mt-1 flex gap-2">
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && submit()}
              placeholder="Nova meta da semana"
              maxLength={200}
              className={inputCls}
            />
            <button type="button" onClick={submit} className="grid h-9 w-9 place-items-center rounded-md border border-border bg-bg-elevated text-text-primary hover:border-accent" aria-label="Adicionar meta">
              <Icon name="plus" size={15} />
            </button>
          </div>
        )}
      </div>
    </Card>
  )
}

// ── Hábitos ──────────────────────────────────────────────────────────────────

export function HabitsCard({ day }: { day: string }) {
  const from = addDays(day, -29)
  const { data: habits = [] } = useHabits()
  const { data: checks = [] } = useHabitChecks(from, day)
  const setCheck = useSetHabitCheck()
  const addHabit = useAddHabit()
  const archive = useArchiveHabit()
  const [text, setText] = useState('')
  const [editing, setEditing] = useState(false)

  const checked = new Set(checks.map((c) => `${c.habitId}|${c.day}`))
  // Sequência: dias seguidos marcados terminando hoje (ou ontem, se hoje ainda não marcou).
  const streak = (habitId: string) => {
    let d = checked.has(`${habitId}|${day}`) ? day : addDays(day, -1)
    let n = 0
    while (checked.has(`${habitId}|${d}`) && n < 30) {
      n++
      d = addDays(d, -1)
    }
    return n
  }

  const submit = () => {
    const t = text.trim()
    if (!t) return
    addHabit.mutate(t)
    setText('')
  }

  return (
    <Card
      title="Hábitos"
      icon="repeat"
      aside={
        <button type="button" onClick={() => setEditing((v) => !v)} className="text-[12px] font-semibold text-text-muted hover:text-text-primary">
          {editing ? 'Pronto' : 'Editar'}
        </button>
      }
    >
      {habits.length === 0 && !editing && (
        <p className="mb-2 text-[13px] text-text-muted">Rotina que se repete todo dia. Toque em Editar para criar.</p>
      )}
      <div className="flex flex-wrap gap-2">
        {habits.map((h) => {
          const on = checked.has(`${h.id}|${day}`)
          const s = streak(h.id)
          return (
            <div key={h.id} className="flex items-center">
              <button
                type="button"
                aria-pressed={on}
                onClick={() => setCheck.mutate({ habitId: h.id, day, on: !on })}
                className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-semibold transition-colors ${
                  on ? 'border-[var(--success)] bg-[#22c55e1f] text-[var(--success)]' : 'border-border-strong bg-bg-elevated text-text-secondary hover:text-text-primary'
                }`}
              >
                {on && <Icon name="check" size={12} strokeWidth={3} />}
                {h.title}
                {s > 1 && <span className="text-[11px] opacity-80">· {s}d</span>}
              </button>
              {editing && (
                <button type="button" onClick={() => archive.mutate(h.id)} className="ml-0.5 grid h-7 w-7 place-items-center rounded-full text-text-muted hover:text-danger" aria-label={`Remover ${h.title}`}>
                  <Icon name="x" size={13} />
                </button>
              )}
            </div>
          )
        })}
      </div>
      {editing && (
        <div className="mt-3 flex gap-2">
          <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} placeholder="Novo hábito (ex.: Conferir estoque)" maxLength={80} className={inputCls} />
          <button type="button" onClick={submit} className="grid h-9 w-9 place-items-center rounded-md border border-border bg-bg-elevated text-text-primary hover:border-accent" aria-label="Adicionar hábito">
            <Icon name="plus" size={15} />
          </button>
        </div>
      )}
    </Card>
  )
}

// ── Anotação + humor ─────────────────────────────────────────────────────────

const MOODS = [
  { v: 1, label: 'Péssimo' },
  { v: 2, label: 'Ruim' },
  { v: 3, label: 'Ok' },
  { v: 4, label: 'Bom' },
  { v: 5, label: 'Ótimo' },
]

export function NoteMoodCard({ day, log }: { day: string; log: DayLog | null }) {
  const save = useSaveDayLog(day)
  const [note, setNote] = useState(log?.note ?? '')
  useEffect(() => setNote(log?.note ?? ''), [log?.note, day])

  return (
    <Card title="Anotação do dia" icon="pencil">
      <AutoTextarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        onBlur={() => note !== (log?.note ?? '') && save.mutate({ note })}
        placeholder="O que aconteceu, o que ficou na cabeça, o que aprendeu…"
        maxLength={5000}
        rows={3}
        className="w-full rounded-md border border-border bg-bg-base px-3 py-2.5 text-[13.5px] leading-relaxed text-text-primary outline-none focus:border-accent"
      />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="text-[12.5px] font-semibold text-text-muted">Como foi o dia?</span>
        {MOODS.map((m) => {
          const on = log?.mood === m.v
          return (
            <button
              key={m.v}
              type="button"
              aria-pressed={on}
              onClick={() => save.mutate({ mood: on ? null : m.v })}
              className={`h-8 rounded-full border px-3 text-[12px] font-semibold transition-colors ${
                on ? 'border-accent bg-accent text-text-on-accent' : 'border-border-strong text-text-secondary hover:text-text-primary'
              }`}
            >
              {m.label}
            </button>
          )
        })}
      </div>
    </Card>
  )
}

export const MOOD_LABEL: Record<number, string> = Object.fromEntries(MOODS.map((m) => [m.v, m.label]))

// ── Foco (Pomodoro) ──────────────────────────────────────────────────────────

function mmss(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

export function FocusCard({ options, focusMinutes }: { options: { id: string; title: string }[]; focusMinutes: number }) {
  const focus = useAppStore((s) => s.focus)
  const startFocus = useAppStore((s) => s.startFocus)
  const stopFocus = useAppStore((s) => s.stopFocus)
  const [pick, setPick] = useState('')
  const [now, setNow] = useState(Date.now())

  useEffect(() => {
    if (!focus) return
    const iv = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(iv)
  }, [focus])

  const start = (minutes: number) => {
    const opt = options.find((o) => o.id === pick)
    startFocus({ label: opt?.title ?? 'Foco livre', itemId: opt?.id ?? null, minutes })
  }

  return (
    <Card title="Foco" icon="timer" aside={<span className="text-[12px] text-text-muted">{focusMinutes} min hoje</span>}>
      {focus ? (
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="font-mono text-[28px] font-bold tabular-nums tracking-tight">{mmss(focus.endsAt - now)}</div>
            <div className="truncate text-[13px] text-text-secondary">{focus.label}</div>
          </div>
          <button type="button" onClick={stopFocus} className="inline-flex h-10 items-center gap-2 rounded-md border border-border-strong px-4 text-[13.5px] font-semibold hover:border-[var(--danger)] hover:text-danger">
            <Icon name="pause" size={15} /> Parar
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          <select value={pick} onChange={(e) => setPick(e.target.value)} className="h-9 w-full rounded-md border border-border bg-bg-base px-2.5 text-[13.5px] text-text-primary outline-none focus:border-accent" aria-label="No que focar">
            <option value="">Foco livre</option>
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.title}
              </option>
            ))}
          </select>
          <div className="flex flex-wrap gap-2">
            {[25, 50].map((m) => (
              <button key={m} type="button" onClick={() => start(m)} className="inline-flex h-9 items-center gap-1.5 rounded-md bg-accent px-3.5 text-[13px] font-semibold text-text-on-accent hover:bg-accent-hover">
                <Icon name="play" size={13} /> {m} min
              </button>
            ))}
            <button type="button" onClick={() => startFocus({ label: 'Pausa', itemId: null, minutes: 5 })} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border-strong px-3.5 text-[13px] font-semibold text-text-secondary hover:text-text-primary">
              Pausa 5 min
            </button>
          </div>
        </div>
      )}
    </Card>
  )
}
