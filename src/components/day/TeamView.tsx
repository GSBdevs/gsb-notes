import { useMemo } from 'react'
import { useTeamDay } from '@/hooks/useDay'
import { useLogisticsUsers } from '@/hooks/useLogistics'
import { initialsFromName } from '@/lib/constants'
import { Avatar } from '@/components/ui/primitives'
import { Icon } from '@/components/ui/Icon'
import type { DayItem, Reminder } from '@/types'
import { buildIndexes, resolveItem } from '@/lib/day'
import { MOOD_LABEL } from './DayCards'

/**
 * Dia da equipe (gerente = master/admin/suporte). Só leitura. Itens que apontam para notas que o
 * gerente não pode ver aparecem como "Item privado" (a RLS de notes continua valendo).
 */
export function TeamView({ day, reminders }: { day: string; reminders: Reminder[] }) {
  const { data: users = [], isLoading: loadingUsers } = useLogisticsUsers(true)
  const { data, isLoading } = useTeamDay(day, true)
  const { byId, byItemId } = useMemo(() => buildIndexes(reminders), [reminders])

  const byUser = useMemo(() => {
    const m = new Map<string, DayItem[]>()
    for (const i of data?.items ?? []) m.set(i.userId, [...(m.get(i.userId) ?? []), i])
    return m
  }, [data])
  const logs = new Map((data?.logs ?? []).map((l) => [l.userId, l]))

  if (isLoading || loadingUsers) return <p className="px-1 py-10 text-sm text-text-muted">Carregando a equipe…</p>

  const withDay = users.filter((u) => byUser.has(u.userId) || logs.has(u.userId))
  const without = users.filter((u) => !byUser.has(u.userId) && !logs.has(u.userId))

  return (
    <div className="flex flex-col gap-3">
      <p className="text-[12.5px] text-text-muted">
        Durante o teste, só quem tem o Meu Dia liberado aparece aqui. Ninguém da equipe é avisado de que você vê o dia dele.
      </p>
      {withDay.length === 0 && (
        <div className="rounded-xl border border-dashed border-border-strong px-5 py-10 text-center text-[13.5px] text-text-muted">
          Ninguém planejou este dia ainda.
        </div>
      )}
      {withDay.map((u) => {
        const items = (byUser.get(u.userId) ?? []).sort((a, b) => a.position - b.position)
        const done = items.filter((i) => i.done).length
        const log = logs.get(u.userId)
        const top = items.filter((i) => i.isTop).map((i) => resolveItem(i, byId, byItemId))
        const pct = items.length ? Math.round((done / items.length) * 100) : 0
        return (
          <article key={u.userId} className="rounded-xl border border-border bg-bg-surface p-4">
            <div className="flex items-center gap-3">
              <Avatar initials={initialsFromName(u.name)} color={u.color} src={u.avatarUrl ?? undefined} size={34} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[14px] font-semibold">{u.name}</div>
                <div className="text-[12px] text-text-muted">
                  {done} de {items.length} feitos
                  {log?.mood ? ` · ${MOOD_LABEL[log.mood]}` : ''}
                  {log?.focusMinutes ? ` · ${log.focusMinutes} min de foco` : ''}
                </div>
              </div>
              <div className="flex flex-none gap-1.5">
                {log?.plannedAt && <Badge icon="sunrise" label="Planejou" />}
                {log?.closedAt && <Badge icon="sunset" label="Encerrou" />}
              </div>
            </div>
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-bg-elevated-2">
              <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
            </div>
            {log?.intention && <p className="mt-3 break-words text-[13px] italic text-text-secondary">“{log.intention}”</p>}
            {top.length > 0 && (
              <ul className="mt-3 flex flex-col gap-1">
                {top.map((r) => (
                  <li key={r.item.id} className="flex items-start gap-2 text-[13px]">
                    <Icon name="star" size={13} className="mt-0.5 flex-none text-accent-ink" style={{ fill: 'currentColor' }} />
                    <span className={`min-w-0 flex-1 break-words ${r.item.done ? 'text-text-muted line-through' : ''} ${r.hidden ? 'italic text-text-muted' : ''}`}>
                      {r.title}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </article>
        )
      })}
      {without.length > 0 && (
        <p className="text-[12.5px] text-text-muted">
          Sem dia registrado: {without.map((u) => u.name.split(' ')[0]).join(', ')}
        </p>
      )}
    </div>
  )
}

function Badge({ icon, label }: { icon: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-bg-elevated-2 px-2 py-0.5 text-[11px] font-semibold text-text-secondary" title={label}>
      <Icon name={icon} size={12} /> <span className="hidden sm:inline">{label}</span>
    </span>
  )
}
