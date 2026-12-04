import { useState } from 'react'
import { useAppStore } from '@/store/useAppStore'
import { useMyRole } from '@/hooks/useAdmin'
import { useDayModel } from '@/hooks/useDayModel'
import { addDays, dayLabel, isPast, localDay } from '@/lib/day'
import { Icon } from '@/components/ui/Icon'
import { DayItemRow } from '@/components/day/DayItemRow'
import { FocusCard, GoalsCard, HabitsCard, NoteMoodCard, SuggestionsCard } from '@/components/day/DayCards'
import { DayTimeline } from '@/components/day/DayTimeline'
import { TeamView } from '@/components/day/TeamView'
import { CloseRitual, PlanRitual } from '@/components/day/RitualModal'
import type { ResolvedItem } from '@/lib/day'

type View = 'lista' | 'tempo' | 'equipe'

/** Próxima ocorrência de 'HH:MM' (hoje se ainda não passou, senão amanhã), em ISO. */
function nextAtIso(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number)
  const d = new Date()
  d.setHours(h, m, 0, 0)
  if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1)
  return d.toISOString()
}

/**
 * Meu Dia (doc 23) — FERRAMENTA DE TESTE, só o master vê (substitui a aba Hoje só para ele).
 * Lista do dia com Top 3 e sugestões, linha do tempo, dia da equipe, rituais de planejar/encerrar,
 * foco, hábitos, metas da semana, anotação + humor e resumo da IA.
 */
export function MeuDiaScreen() {
  const today = localDay()
  const [day, setDay] = useState(today)
  const [view, setView] = useState<View>('lista')
  const [ritual, setRitual] = useState<null | 'plan' | 'close'>(null)
  const [text, setText] = useState('')
  const [showSettings, setShowSettings] = useState(false)
  const [showDone, setShowDone] = useState(false)
  const { data: role } = useMyRole()
  const isManager = role === 'master' || role === 'admin' || role === 'suporte'
  const openView = useAppStore((s) => s.openView)
  const openEditorWithDraft = useAppStore((s) => s.openEditorWithDraft)
  const dayRitual = useAppStore((s) => s.dayRitual)
  const setDayRitual = useAppStore((s) => s.setDayRitual)
  const m = useDayModel(day, true)

  const isToday = day === today
  const pct = m.total ? Math.round((m.doneCount / m.total) * 100) : 0
  const needPlan = isToday && isPast(dayRitual.plan) && !isPast(dayRitual.close) && !m.log?.plannedAt
  const needClose = isToday && isPast(dayRitual.close) && !m.log?.closedAt && m.total > 0

  const submit = () => {
    if (!text.trim()) return
    void m.addText(text)
    setText('')
  }

  const rowProps = (r: ResolvedItem) => ({
    r,
    onToggle: () => void m.toggleDone(r),
    onTop: () => m.setTop(r.item, !r.item.isTop),
    onTomorrow: () => m.moveToTomorrow(r.item),
    onRemove: () => m.remove.mutate(r.item.id),
    onTime: (startTime: string | null, durationMin: number | null) =>
      m.update.mutate({ id: r.item.id, patch: { startTime, durationMin: startTime ? durationMin : null } }),
    onOpen: r.note ? () => openView(r.note!.id) : undefined,
  })

  const restOpen = m.rest.filter((r) => !r.item.done)
  const restDone = m.rest.filter((r) => r.item.done)

  const createRitualAlarm = (kind: 'plan' | 'close') =>
    openEditorWithDraft({
      title: kind === 'plan' ? 'Planejar o dia' : 'Encerrar o dia',
      body: kind === 'plan' ? 'Abra o Meu Dia e escolha o que entra hoje.' : 'Abra o Meu Dia e dê um destino ao que ficou pendente.',
      remindAt: nextAtIso(kind === 'plan' ? dayRitual.plan : dayRitual.close),
      recurrence: 'daily',
    })

  return (
    <div className="mx-auto max-w-[1080px]">
      {/* Cabeçalho */}
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1 basis-[240px]">
          <div className="flex items-center gap-2">
            <h2 className="text-[22px] font-extrabold tracking-[-.02em]">Meu Dia</h2>
            <span className="rounded-full border border-border-strong px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-[.06em] text-text-muted">
              Teste
            </span>
          </div>
          <div className="mt-1 flex items-center gap-1">
            <button type="button" onClick={() => setDay(addDays(day, -1))} className="grid h-7 w-7 place-items-center rounded-md text-text-muted hover:bg-bg-elevated hover:text-text-primary" aria-label="Dia anterior">
              <Icon name="arrow-left" size={15} />
            </button>
            <span className="text-sm text-text-secondary">{dayLabel(day)}</span>
            <button type="button" onClick={() => setDay(addDays(day, 1))} className="grid h-7 w-7 place-items-center rounded-md text-text-muted hover:bg-bg-elevated hover:text-text-primary" aria-label="Próximo dia">
              <Icon name="arrow-right" size={15} />
            </button>
            {!isToday && (
              <button type="button" onClick={() => setDay(today)} className="ml-1 rounded-md border border-border px-2 py-0.5 text-[12px] font-semibold text-text-secondary hover:text-text-primary">
                Hoje
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-none items-center rounded-md border border-border bg-bg-base p-0.5" role="tablist" aria-label="Visão">
          {(
            [
              ['lista', 'Lista'],
              ['tempo', 'Linha do tempo'],
              ...(isManager ? [['equipe', 'Equipe']] : []),
            ] as [View, string][]
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={view === k}
              onClick={() => setView(k)}
              className={`rounded-[5px] px-3 py-1.5 text-[12.5px] font-semibold transition-colors ${
                view === k ? 'bg-accent text-text-on-accent' : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {view === 'equipe' ? (
        <TeamView day={day} reminders={m.reminders} />
      ) : (
        <>
          {/* Progresso + ritual */}
          <div className="mb-4 rounded-xl border border-border bg-bg-surface p-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="min-w-0 flex-1 basis-[200px]">
                <div className="mb-1.5 flex items-baseline justify-between gap-2 text-[13px]">
                  <span className="font-semibold">
                    {m.doneCount} de {m.total} feitos
                  </span>
                  <span className="text-text-muted">{pct}%</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-bg-elevated-2">
                  <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${pct}%` }} />
                </div>
              </div>
              <div className="flex flex-none flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setRitual('plan')}
                  className={`inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-[13px] font-semibold ${
                    needPlan ? 'bg-accent text-text-on-accent hover:bg-accent-hover' : 'border border-border text-text-secondary hover:text-text-primary'
                  }`}
                >
                  <Icon name="sunrise" size={15} /> Planejar
                </button>
                <button
                  type="button"
                  onClick={() => setRitual('close')}
                  className={`inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-[13px] font-semibold ${
                    needClose ? 'bg-accent text-text-on-accent hover:bg-accent-hover' : 'border border-border text-text-secondary hover:text-text-primary'
                  }`}
                >
                  <Icon name="sunset" size={15} /> Encerrar
                </button>
                <button
                  type="button"
                  onClick={() => setShowSettings((v) => !v)}
                  aria-expanded={showSettings}
                  title="Horários do ritual"
                  className="grid h-9 w-9 place-items-center rounded-md border border-border text-text-muted hover:text-text-primary"
                >
                  <Icon name="alarm-clock" size={15} />
                </button>
              </div>
            </div>

            {(needPlan || needClose) && (
              <p className="mt-3 text-[13px] text-accent-ink">
                {needPlan ? `Passou das ${dayRitual.plan}: hora de planejar o dia.` : `Passou das ${dayRitual.close}: hora de encerrar o dia.`}
              </p>
            )}
            {m.log?.intention && <p className="mt-3 break-words text-[13.5px] italic text-text-secondary">“{m.log.intention}”</p>}
            {m.log?.closedAt && m.log.aiSummary && (
              <p className="mt-3 whitespace-pre-wrap break-words rounded-md bg-bg-elevated px-3 py-2.5 text-[13px] text-text-secondary">{m.log.aiSummary}</p>
            )}

            {showSettings && (
              <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-border pt-3 text-[13px]">
                <label className="inline-flex items-center gap-2 text-text-secondary">
                  Planejar às
                  <input type="time" value={dayRitual.plan} onChange={(e) => e.target.value && setDayRitual({ plan: e.target.value })} className="h-8 rounded-md border border-border bg-bg-base px-2 text-text-primary outline-none focus:border-accent" />
                </label>
                <label className="inline-flex items-center gap-2 text-text-secondary">
                  Encerrar às
                  <input type="time" value={dayRitual.close} onChange={(e) => e.target.value && setDayRitual({ close: e.target.value })} className="h-8 rounded-md border border-border bg-bg-base px-2 text-text-primary outline-none focus:border-accent" />
                </label>
                <div className="flex w-full flex-wrap items-center gap-2">
                  <span className="text-[12.5px] text-text-muted">Alarme com o app fechado (cria um lembrete diário):</span>
                  <button type="button" onClick={() => createRitualAlarm('plan')} className="h-8 rounded-md border border-border px-2.5 text-[12.5px] font-semibold text-text-secondary hover:border-accent hover:text-text-primary">
                    Alarme {dayRitual.plan}
                  </button>
                  <button type="button" onClick={() => createRitualAlarm('close')} className="h-8 rounded-md border border-border px-2.5 text-[12.5px] font-semibold text-text-secondary hover:border-accent hover:text-text-primary">
                    Alarme {dayRitual.close}
                  </button>
                </div>
              </div>
            )}
          </div>

          {view === 'tempo' ? (
            <DayTimeline
              day={day}
              reminders={m.reminders}
              resolved={m.resolved}
              onOpenReminder={(id) => openView(id)}
              onToggle={(r) => void m.toggleDone(r)}
            />
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
              {/* Coluna principal: lista do dia */}
              <div className="flex min-w-0 flex-col gap-4">
                <div className="flex gap-2">
                  <input
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && submit()}
                    placeholder="Adicionar ao dia (ex.: ligar para o fornecedor)"
                    maxLength={500}
                    className="h-11 min-w-0 flex-1 rounded-md border border-border bg-bg-elevated px-3.5 text-sm text-text-primary outline-none focus:border-accent"
                  />
                  <button type="button" onClick={submit} disabled={!text.trim()} className="grid h-11 w-11 flex-none place-items-center rounded-md bg-accent text-text-on-accent hover:bg-accent-hover disabled:opacity-50" aria-label="Adicionar">
                    <Icon name="plus" size={18} />
                  </button>
                </div>

                <section>
                  <div className="mb-2 flex items-baseline gap-2">
                    <h3 className="text-[12px] font-bold uppercase tracking-[.07em] text-text-muted">Top 3</h3>
                    <span className="text-[12px] text-accent-ink">o que faz o dia valer</span>
                  </div>
                  {m.top.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-border-strong px-3.5 py-3 text-[13px] text-text-muted">
                      Marque a estrela em até 3 itens.
                    </p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {m.top.map((r) => (
                        <DayItemRow key={r.item.id} {...rowProps(r)} />
                      ))}
                    </div>
                  )}
                </section>

                <section>
                  <h3 className="mb-2 text-[12px] font-bold uppercase tracking-[.07em] text-text-muted">Também hoje</h3>
                  {m.isLoading ? (
                    <p className="text-[13px] text-text-muted">Carregando…</p>
                  ) : restOpen.length === 0 ? (
                    <p className="text-[13px] text-text-muted">{m.total === 0 ? 'O dia está vazio. Adicione acima ou use as sugestões.' : 'Nada além do Top 3.'}</p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {restOpen.map((r) => (
                        <DayItemRow key={r.item.id} {...rowProps(r)} />
                      ))}
                    </div>
                  )}
                  {restDone.length > 0 && (
                    <div className="mt-3">
                      <button type="button" onClick={() => setShowDone((v) => !v)} className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-text-muted hover:text-text-primary">
                        <Icon name="chevron-right" size={14} className={`transition-transform ${showDone ? 'rotate-90' : ''}`} />
                        Feitos ({restDone.length})
                      </button>
                      {showDone && (
                        <div className="mt-2 flex flex-col gap-2">
                          {restDone.map((r) => (
                            <DayItemRow key={r.item.id} {...rowProps(r)} />
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </section>

                <NoteMoodCard day={day} log={m.log} />
              </div>

              {/* Coluna lateral: sugestões e módulos */}
              <div className="flex min-w-0 flex-col gap-4">
                {isToday && <SuggestionsCard suggestions={m.suggestions} onAdd={(s) => void m.addSuggestion(s)} />}
                <FocusCard
                  options={m.resolved.filter((r) => !r.item.done).map((r) => ({ id: r.item.id, title: r.title }))}
                  focusMinutes={m.log?.focusMinutes ?? 0}
                />
                <GoalsCard day={day} />
                <HabitsCard day={day} />
              </div>
            </div>
          )}
        </>
      )}

      {ritual === 'plan' && <PlanRitual day={day} model={m} onClose={() => setRitual(null)} />}
      {ritual === 'close' && <CloseRitual day={day} model={m} onClose={() => setRitual(null)} />}
    </div>
  )
}
