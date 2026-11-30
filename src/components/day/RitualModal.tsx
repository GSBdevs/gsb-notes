import { useState } from 'react'
import { Modal } from '@/components/ui/Modal'
import { Icon } from '@/components/ui/Icon'
import { AutoTextarea } from '@/components/ui/AutoTextarea'
import { useAppStore } from '@/store/useAppStore'
import { useSaveDayLog } from '@/hooks/useDay'
import { aiService } from '@/services/aiService'
import type { DayModel } from '@/hooks/useDayModel'
import { MOOD_LABEL } from './DayCards'

const btnPrimary =
  'inline-flex h-[42px] items-center gap-2 rounded-md bg-accent px-5 text-sm font-semibold text-text-on-accent transition-colors hover:bg-accent-hover disabled:opacity-60'
const btnGhost =
  'h-[42px] rounded-md border border-border bg-transparent px-[18px] text-sm font-medium text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary'

function Steps({ n, at }: { n: number; at: number }) {
  return (
    <div className="flex gap-1.5" aria-label={`Passo ${at + 1} de ${n}`}>
      {Array.from({ length: n }, (_, i) => (
        <span key={i} className={`h-1 flex-1 rounded-full ${i <= at ? 'bg-accent' : 'bg-bg-elevated-2'}`} />
      ))}
    </div>
  )
}

function CheckRow({ on, onToggle, title, meta }: { on: boolean; onToggle: () => void; title: string; meta?: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      onClick={onToggle}
      className={`flex w-full items-start gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors ${
        on ? 'border-accent bg-accent-surface' : 'border-border bg-bg-elevated hover:border-border-strong'
      }`}
    >
      <span className={`mt-0.5 grid h-[18px] w-[18px] flex-none place-items-center rounded-[5px] border ${on ? 'border-accent bg-accent text-text-on-accent' : 'border-border-strong text-transparent'}`}>
        <Icon name="check" size={11} strokeWidth={3} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block break-words text-[13.5px] font-medium">{title}</span>
        {meta && <span className="block text-[12px] text-text-muted">{meta}</span>}
      </span>
    </button>
  )
}

/** Planejar o dia (direção B, doc 23): ontem → sugestões → Top 3 → intenção. */
export function PlanRitual({ day, model, onClose }: { day: string; model: DayModel; onClose: () => void }) {
  const save = useSaveDayLog(day)
  const showToast = useAppStore((s) => s.showToast)
  const [step, setStep] = useState(0)
  const fromYesterday = model.suggestions.filter((s) => s.reason === 'ontem')
  const others = model.suggestions.filter((s) => s.reason !== 'ontem')
  const [pickY, setPickY] = useState<Set<string>>(() => new Set(fromYesterday.map((s) => s.key)))
  const [pickS, setPickS] = useState<Set<string>>(() => new Set())
  const [intention, setIntention] = useState(model.log?.intention ?? '')
  const [busy, setBusy] = useState(false)

  const toggle = (set: Set<string>, key: string, apply: (s: Set<string>) => void) => {
    const next = new Set(set)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    apply(next)
  }

  const addPicked = async (list: typeof fromYesterday, picked: Set<string>) => {
    for (const s of list) if (picked.has(s.key)) await model.addSuggestion(s)
  }

  const next = async () => {
    setBusy(true)
    try {
      if (step === 0) await addPicked(fromYesterday, pickY)
      if (step === 1) await addPicked(others, pickS)
      if (step === 3) {
        await save.mutateAsync({ intention: intention.trim(), plannedAt: new Date().toISOString() })
        showToast('Dia planejado')
        onClose()
        return
      }
      setStep((s) => s + 1)
    } catch {
      showToast('Não deu para salvar. Verifique a conexão.')
    } finally {
      setBusy(false)
    }
  }

  const titles = ['O que ficou de ontem', 'O que mais entra hoje?', 'Escolha o Top 3', 'Intenção do dia']

  return (
    <Modal
      title="Planejar o dia"
      onClose={onClose}
      maxWidth={520}
      footer={
        <>
          {step > 0 && (
            <button type="button" onClick={() => setStep((s) => s - 1)} className={btnGhost}>
              Voltar
            </button>
          )}
          <div className="flex-1" />
          <button type="button" onClick={next} disabled={busy} className={btnPrimary}>
            {busy && <Icon name="loader-2" size={16} className="animate-spin" />}
            {step === 3 ? 'Concluir planejamento' : 'Próximo'}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-4 p-5">
        <Steps n={4} at={step} />
        <h3 className="text-[17px] font-bold">{titles[step]}</h3>

        {step === 0 &&
          (fromYesterday.length === 0 ? (
            <p className="text-[13.5px] text-text-muted">Nada pendente de ontem.</p>
          ) : (
            <div className="flex flex-col gap-1.5">
              {fromYesterday.map((s) => (
                <CheckRow key={s.key} on={pickY.has(s.key)} onToggle={() => toggle(pickY, s.key, setPickY)} title={s.title} meta="Trazer para hoje" />
              ))}
            </div>
          ))}

        {step === 1 &&
          (others.length === 0 ? (
            <p className="text-[13.5px] text-text-muted">Sem sugestões agora. Itens soltos você adiciona direto na tela.</p>
          ) : (
            <div className="flex flex-col gap-1.5">
              {others.map((s) => (
                <CheckRow key={s.key} on={pickS.has(s.key)} onToggle={() => toggle(pickS, s.key, setPickS)} title={s.title} meta={s.reason} />
              ))}
            </div>
          ))}

        {step === 2 &&
          (model.resolved.length === 0 ? (
            <p className="text-[13.5px] text-text-muted">O dia ainda está vazio. Adicione itens na tela e marque a estrela depois.</p>
          ) : (
            <div className="flex flex-col gap-1.5">
              <p className="text-[12.5px] text-text-muted">{model.top.length}/3 escolhidos</p>
              {model.resolved.map((r) => (
                <CheckRow key={r.item.id} on={r.item.isTop} onToggle={() => model.setTop(r.item, !r.item.isTop)} title={r.title} meta={r.meta} />
              ))}
            </div>
          ))}

        {step === 3 && (
          <AutoTextarea
            value={intention}
            onChange={(e) => setIntention(e.target.value)}
            placeholder="Ex.: fechar a Serra antes do almoço"
            maxLength={500}
            rows={2}
            className="w-full rounded-md border border-border bg-bg-base px-3 py-2.5 text-[14px] text-text-primary outline-none focus:border-accent"
          />
        )}
      </div>
    </Modal>
  )
}

/** Encerrar o dia: destino de cada pendência → humor/anotação → resumo da IA. */
export function CloseRitual({ day, model, onClose }: { day: string; model: DayModel; onClose: () => void }) {
  const save = useSaveDayLog(day)
  const showToast = useAppStore((s) => s.showToast)
  const [step, setStep] = useState(0)
  const [note, setNote] = useState(model.log?.note ?? '')
  const [mood, setMood] = useState<number | null>(model.log?.mood ?? null)
  const [summary, setSummary] = useState(model.log?.aiSummary ?? '')
  const [loadingAi, setLoadingAi] = useState(false)
  const [busy, setBusy] = useState(false)
  const pending = model.resolved.filter((r) => !r.item.done)

  const genSummary = async () => {
    setLoadingAi(true)
    try {
      const stats = {
        tipo: 'resumo do dia (não só concluídos): diga o que foi feito, o que ficou e uma sugestão curta para amanhã',
        dia: day,
        feitos: model.resolved.filter((r) => r.item.done).map((r) => r.title),
        pendentes: pending.map((r) => r.title),
        top3: model.top.map((r) => `${r.title}${r.item.done ? ' (feito)' : ''}`),
        humor: mood ? MOOD_LABEL[mood] : null,
        minutos_de_foco: model.log?.focusMinutes ?? 0,
        intencao: model.log?.intention ?? '',
        anotacao: note.slice(0, 1000),
      }
      const text = await aiService.recap(stats, new Date().toISOString(), Intl.DateTimeFormat().resolvedOptions().timeZone)
      setSummary(text)
      if (!text) showToast('A IA não devolveu resumo')
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Falha ao gerar o resumo')
    } finally {
      setLoadingAi(false)
    }
  }

  const finish = async () => {
    setBusy(true)
    try {
      await save.mutateAsync({ note, mood, aiSummary: summary.slice(0, 4000), closedAt: new Date().toISOString() })
      showToast('Dia encerrado')
      onClose()
    } catch {
      showToast('Não deu para salvar. Verifique a conexão.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title="Encerrar o dia"
      onClose={onClose}
      maxWidth={520}
      footer={
        <>
          {step > 0 && (
            <button type="button" onClick={() => setStep(0)} className={btnGhost}>
              Voltar
            </button>
          )}
          <div className="flex-1" />
          {step === 0 ? (
            <button type="button" onClick={() => setStep(1)} className={btnPrimary}>
              Próximo
            </button>
          ) : (
            <button type="button" onClick={finish} disabled={busy} className={btnPrimary}>
              {busy && <Icon name="loader-2" size={16} className="animate-spin" />}
              Encerrar o dia
            </button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-4 p-5">
        <Steps n={2} at={step} />
        {step === 0 ? (
          <>
            <h3 className="text-[17px] font-bold">O que ficou pendente?</h3>
            <p className="text-[13px] text-text-muted">
              {model.doneCount} de {model.total} feitos. Dê um destino para o que ficou.
            </p>
            {pending.length === 0 ? (
              <p className="text-[13.5px] text-text-secondary">Nada pendente. Bom dia de trabalho.</p>
            ) : (
              <div className="flex flex-col gap-1.5">
                {pending.map((r) => (
                  <div key={r.item.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-bg-elevated px-3 py-2.5">
                    <span className="min-w-0 flex-1 basis-[180px] break-words text-[13.5px]">{r.title}</span>
                    <button type="button" onClick={() => model.moveToTomorrow(r.item)} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-[12.5px] font-semibold text-text-secondary hover:border-accent hover:text-text-primary">
                      <Icon name="arrow-right" size={13} /> Amanhã
                    </button>
                    <button type="button" onClick={() => model.remove.mutate(r.item.id)} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-[12.5px] font-semibold text-text-secondary hover:border-[var(--danger)] hover:text-danger">
                      <Icon name="x" size={13} /> Descartar
                    </button>
                  </div>
                ))}
                <p className="text-[12px] text-text-muted">O que você não mexer fica neste dia e volta amanhã como sugestão.</p>
              </div>
            )}
          </>
        ) : (
          <>
            <h3 className="text-[17px] font-bold">Como foi o dia?</h3>
            <div className="flex flex-wrap gap-2">
              {[1, 2, 3, 4, 5].map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={mood === v}
                  onClick={() => setMood(mood === v ? null : v)}
                  className={`h-9 rounded-full border px-3.5 text-[12.5px] font-semibold ${
                    mood === v ? 'border-accent bg-accent text-text-on-accent' : 'border-border-strong text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {MOOD_LABEL[v]}
                </button>
              ))}
            </div>
            <AutoTextarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Anotação do dia"
              maxLength={5000}
              rows={3}
              className="w-full rounded-md border border-border bg-bg-base px-3 py-2.5 text-[13.5px] text-text-primary outline-none focus:border-accent"
            />
            <div className="rounded-lg border border-border bg-bg-elevated p-3">
              <div className="mb-2 flex items-center gap-2">
                <Icon name="sparkles" size={14} className="text-accent-ink" />
                <span className="flex-1 text-[13px] font-semibold">Resumo do dia pela IA</span>
                <button type="button" onClick={genSummary} disabled={loadingAi} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-strong px-2.5 text-[12.5px] font-semibold hover:border-accent disabled:opacity-60">
                  {loadingAi && <Icon name="loader-2" size={13} className="animate-spin" />}
                  {summary ? 'Gerar de novo' : 'Gerar'}
                </button>
              </div>
              {summary ? (
                <p className="whitespace-pre-wrap break-words text-[13.5px] leading-relaxed text-text-secondary">{summary}</p>
              ) : (
                <p className="text-[12.5px] text-text-muted">Opcional. Envia à IA só os títulos do dia, o humor e a anotação.</p>
              )}
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}
