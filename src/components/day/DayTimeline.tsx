import { Fragment } from 'react'
import type { ResolvedItem } from '@/lib/day'
import { hhmmOf, localDay, minutesOf } from '@/lib/day'
import type { Reminder } from '@/types'
import { Icon } from '@/components/ui/Icon'

type Entry =
  | { kind: 'reminder'; at: number; hhmm: string; r: Reminder }
  | { kind: 'item'; at: number; hhmm: string; it: ResolvedItem }

/**
 * Linha do tempo do dia (direção C, versão inicial): lembretes com horário hoje + itens do Meu Dia
 * com horário marcado, em ordem, com o marcador de agora. Os sem horário ficam numa faixa no topo;
 * o horário de um item se define no menu "…" da lista.
 */
export function DayTimeline({
  day,
  reminders,
  resolved,
  onOpenReminder,
  onToggle,
}: {
  day: string
  reminders: Reminder[]
  resolved: ResolvedItem[]
  onOpenReminder: (id: string) => void
  onToggle: (r: ResolvedItem) => void
}) {
  const now = new Date()
  const isToday = localDay(now) === day
  const nowMin = now.getHours() * 60 + now.getMinutes()
  const linkedNotes = new Set(resolved.map((r) => r.item.noteId).filter(Boolean) as string[])

  const entries: Entry[] = []
  for (const r of reminders) {
    if (r.kind !== 'reminder' || r.status === 'archived' || !r.remindAt) continue
    if (localDay(new Date(r.remindAt)) !== day) continue
    // Lembrete que já está no Meu Dia com horário próprio aparece pelo item.
    if (linkedNotes.has(r.id) && resolved.some((x) => x.item.noteId === r.id && x.item.startTime)) continue
    const hhmm = hhmmOf(r.remindAt)
    entries.push({ kind: 'reminder', at: minutesOf(hhmm), hhmm, r })
  }
  for (const it of resolved) {
    if (!it.item.startTime) continue
    entries.push({ kind: 'item', at: minutesOf(it.item.startTime), hhmm: it.item.startTime, it })
  }
  entries.sort((a, b) => a.at - b.at)
  const unscheduled = resolved.filter((r) => !r.item.startTime && !r.item.done)
  const nowIdx = isToday ? entries.findIndex((e) => e.at >= nowMin) : -1
  const planned = resolved.reduce((sum, r) => sum + (r.item.startTime ? r.item.durationMin ?? 0 : 0), 0)

  return (
    <div className="flex flex-col gap-4">
      {unscheduled.length > 0 && (
        <div>
          <div className="mb-1.5 text-[11.5px] font-bold uppercase tracking-[.06em] text-text-muted">
            Sem horário · defina no “…” da lista
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {unscheduled.map((r) => (
              <div key={r.item.id} className="w-[180px] flex-none rounded-lg border border-border border-l-[3px] border-l-[var(--success)] bg-bg-elevated px-3 py-2 text-[12.5px]">
                <div className="line-clamp-2 break-words font-medium">{r.title}</div>
                <div className="mt-0.5 text-[11.5px] text-text-muted">{r.meta}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {planned > 0 && (
        <p className="text-[12.5px] text-text-muted">
          {Math.floor(planned / 60)}h{String(planned % 60).padStart(2, '0')} planejadas em blocos
        </p>
      )}

      {entries.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border-strong px-5 py-10 text-center text-[13.5px] text-text-muted">
          Nada com horário neste dia. Abra o “…” de um item na lista para dar um horário.
        </div>
      ) : (
        <div className="flex flex-col">
          {entries.map((e, i) => (
            <Fragment key={e.kind === 'item' ? e.it.item.id : e.r.id}>
              {i === nowIdx && <NowLine />}
              <div className="grid grid-cols-[48px_1fr] gap-3 border-t border-border py-2">
                <span className="pt-1 text-[12px] tabular-nums text-text-muted">{e.hhmm}</span>
                {e.kind === 'reminder' ? (
                  <button
                    type="button"
                    onClick={() => onOpenReminder(e.r.id)}
                    className="min-w-0 rounded-lg border border-border border-l-[3px] bg-bg-elevated px-3 py-2 text-left hover:border-border-strong"
                    style={{ borderLeftColor: 'var(--accent)' }}
                  >
                    <span className="block break-words text-[13.5px] font-medium">{e.r.title || 'Sem título'}</span>
                    <span className="block text-[11.5px] text-text-muted">Lembrete</span>
                  </button>
                ) : (
                  <div
                    className="flex min-w-0 items-start gap-2.5 rounded-lg border border-border border-l-[3px] bg-bg-elevated px-3 py-2"
                    style={{ borderLeftColor: e.it.item.isTop ? 'var(--accent)' : 'var(--success)' }}
                  >
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={e.it.item.done}
                      onClick={() => onToggle(e.it)}
                      aria-label={e.it.item.done ? 'Reabrir' : 'Concluir'}
                      className={`mt-0.5 grid h-4 w-4 flex-none place-items-center rounded-full border ${
                        e.it.item.done ? 'border-[var(--success)] bg-[var(--success)] text-[#0A0A0B]' : 'border-border-strong text-transparent'
                      }`}
                    >
                      <Icon name="check" size={10} strokeWidth={3} />
                    </button>
                    <span className="min-w-0 flex-1">
                      <span className={`block break-words text-[13.5px] font-medium ${e.it.item.done ? 'text-text-muted line-through' : ''}`}>{e.it.title}</span>
                      <span className="block text-[11.5px] text-text-muted">
                        {[e.it.meta, e.it.item.durationMin ? `${e.it.item.durationMin} min` : null].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                  </div>
                )}
              </div>
            </Fragment>
          ))}
          {isToday && nowIdx === -1 && <NowLine />}
        </div>
      )}
    </div>
  )
}

function NowLine() {
  const t = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  return (
    <div className="relative my-1 border-t-2 border-[var(--danger)]">
      <span className="absolute -top-2.5 right-0 bg-bg-base px-1.5 text-[11px] font-bold text-danger">Agora {t}</span>
    </div>
  )
}
