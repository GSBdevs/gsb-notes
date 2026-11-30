import { useState } from 'react'
import type { ResolvedItem } from '@/lib/day'
import { Icon } from '@/components/ui/Icon'

const DURATIONS = [15, 30, 45, 60, 90, 120]

/**
 * Linha de um item do Meu Dia: bolinha de concluir, título vivo + contexto, estrela (Top 3) e um
 * menu curto (horário/duração para a linha do tempo, levar para amanhã, remover do dia).
 */
export function DayItemRow({
  r,
  readOnly = false,
  onToggle,
  onTop,
  onTomorrow,
  onRemove,
  onTime,
  onOpen,
}: {
  r: ResolvedItem
  readOnly?: boolean
  onToggle: () => void
  onTop: () => void
  onTomorrow: () => void
  onRemove: () => void
  onTime: (startTime: string | null, durationMin: number | null) => void
  onOpen?: () => void
}) {
  const [menu, setMenu] = useState(false)
  const { item } = r
  const time = item.startTime
    ? `${item.startTime}${item.durationMin ? ` · ${item.durationMin} min` : ''}`
    : null

  return (
    <div
      className={`rounded-lg border px-3 py-2.5 transition-colors ${
        item.isTop ? 'border-accent bg-accent-surface' : 'border-border bg-bg-elevated'
      }`}
    >
      <div className="flex items-start gap-2.5">
        <button
          type="button"
          role="checkbox"
          aria-checked={item.done}
          aria-label={item.done ? 'Reabrir' : 'Concluir'}
          disabled={readOnly}
          onClick={onToggle}
          className={`mt-0.5 grid h-[18px] w-[18px] flex-none place-items-center rounded-full border transition-colors ${
            item.done ? 'border-[var(--success)] bg-[var(--success)] text-[#0A0A0B]' : 'border-border-strong text-transparent hover:border-accent'
          }`}
        >
          <Icon name="check" size={11} strokeWidth={3} />
        </button>

        <button
          type="button"
          onClick={onOpen}
          disabled={!onOpen}
          className="min-w-0 flex-1 text-left disabled:cursor-default"
        >
          <span
            className={`block break-words text-[14px] font-medium leading-snug ${
              item.done ? 'text-text-muted line-through' : r.hidden ? 'italic text-text-muted' : 'text-text-primary'
            }`}
          >
            {r.title}
          </span>
          {(r.meta || time) && (
            <span className="mt-0.5 block text-[12px] text-text-muted">
              {[r.meta, time].filter(Boolean).join(' · ')}
            </span>
          )}
        </button>

        {!readOnly && (
          <div className="flex flex-none items-center gap-0.5">
            <button
              type="button"
              onClick={onTop}
              title={item.isTop ? 'Tirar do Top 3' : 'Colocar no Top 3'}
              aria-pressed={item.isTop}
              className={`grid h-8 w-8 place-items-center rounded-md transition-colors hover:bg-bg-elevated-2 ${
                item.isTop ? 'text-accent-ink' : 'text-text-muted'
              }`}
            >
              <Icon name="star" size={15} style={{ fill: item.isTop ? 'currentColor' : 'none' }} />
            </button>
            <button
              type="button"
              onClick={() => setMenu((v) => !v)}
              title="Mais opções"
              aria-expanded={menu}
              className="grid h-8 w-8 place-items-center rounded-md text-text-muted transition-colors hover:bg-bg-elevated-2 hover:text-text-primary"
            >
              <Icon name="more-horizontal" size={16} />
            </button>
          </div>
        )}
      </div>

      {menu && !readOnly && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-border pt-2.5 text-[12.5px]">
          <label className="inline-flex items-center gap-1.5 text-text-secondary">
            <Icon name="clock" size={13} />
            <input
              type="time"
              value={item.startTime ?? ''}
              onChange={(e) => onTime(e.target.value || null, item.durationMin ?? (e.target.value ? 30 : null))}
              className="h-8 rounded-md border border-border bg-bg-base px-2 text-text-primary outline-none focus:border-accent"
              aria-label="Horário"
            />
          </label>
          <select
            value={item.durationMin ?? ''}
            onChange={(e) => onTime(item.startTime, e.target.value ? Number(e.target.value) : null)}
            disabled={!item.startTime}
            className="h-8 rounded-md border border-border bg-bg-base px-2 text-text-primary outline-none focus:border-accent disabled:opacity-50"
            aria-label="Duração"
          >
            <option value="">Duração</option>
            {DURATIONS.map((d) => (
              <option key={d} value={d}>
                {d} min
              </option>
            ))}
          </select>
          <div className="flex-1" />
          <button
            type="button"
            onClick={() => {
              setMenu(false)
              onTomorrow()
            }}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 font-semibold text-text-secondary hover:border-border-strong hover:text-text-primary"
          >
            <Icon name="arrow-right" size={13} /> Amanhã
          </button>
          <button
            type="button"
            onClick={onRemove}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 font-semibold text-text-secondary hover:border-[var(--danger)] hover:text-danger"
          >
            <Icon name="x" size={13} /> Tirar do dia
          </button>
        </div>
      )}
    </div>
  )
}
