import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAppStore } from '@/store/useAppStore'
import { useDayLog, useSaveDayLog } from '@/hooks/useDay'
import { platform } from '@/platform'
import { isPast, localDay } from '@/lib/day'

const FIRED_KEY = 'sb-notas.day-ritual-fired'

function readFired(day: string): { plan: boolean; close: boolean } {
  try {
    const raw = JSON.parse(localStorage.getItem(FIRED_KEY) ?? 'null') as { day: string; plan: boolean; close: boolean } | null
    if (raw && raw.day === day) return { plan: raw.plan, close: raw.close }
  } catch {
    /* sem storage */
  }
  return { plan: false, close: false }
}
function writeFired(day: string, v: { plan: boolean; close: boolean }) {
  try {
    localStorage.setItem(FIRED_KEY, JSON.stringify({ day, ...v }))
  } catch {
    /* sem storage */
  }
}

/**
 * Meu Dia em segundo plano (só master, ferramenta de teste):
 * - fim do timer de foco → aviso do sistema + soma os minutos no registro do dia;
 * - horários do ritual (padrão 08:00 e 17:00) → um aviso por dia para planejar / encerrar,
 *   enquanto o app estiver aberto (na bandeja conta). Com o app fechado, use os alarmes do ritual
 *   (lembretes diários criados pela tela Meu Dia).
 */
export function DayNotifier() {
  const navigate = useNavigate()
  const focus = useAppStore((s) => s.focus)
  const stopFocus = useAppStore((s) => s.stopFocus)
  const showToast = useAppStore((s) => s.showToast)
  const ritual = useAppStore((s) => s.dayRitual)
  const day = localDay()
  const { data: log } = useDayLog(day)
  const save = useSaveDayLog(day)
  const logRef = useRef(log)
  logRef.current = log

  // Fim do foco.
  useEffect(() => {
    if (!focus) return
    const finish = () => {
      stopFocus()
      platform.notify('Foco concluído', `${focus.minutes} min · ${focus.label}`)
      showToast(`Foco concluído: ${focus.minutes} min`)
      // Pausa não conta como foco.
      if (focus.label !== 'Pausa') save.mutate({ focusMinutes: (logRef.current?.focusMinutes ?? 0) + focus.minutes })
    }
    const left = focus.endsAt - Date.now()
    if (left <= 0) {
      finish()
      return
    }
    const t = setTimeout(finish, left)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.endsAt])

  // Avisos do ritual.
  useEffect(() => {
    const check = () => {
      const today = localDay()
      const fired = readFired(today)
      const l = logRef.current
      if (l === undefined) return // registro do dia ainda carregando
      if (!fired.close && isPast(ritual.close) && !l?.closedAt) {
        writeFired(today, { ...fired, close: true, plan: true })
        platform.notify('Encerrar o dia', 'Dê um destino ao que ficou pendente no Meu Dia.')
        showToast('Hora de encerrar o dia', { label: 'Abrir', run: () => navigate('/hoje') })
        return
      }
      if (!fired.plan && isPast(ritual.plan) && !isPast(ritual.close) && !l?.plannedAt) {
        writeFired(today, { ...fired, plan: true })
        platform.notify('Planejar o dia', 'Escolha o que entra hoje no Meu Dia.')
        showToast('Hora de planejar o dia', { label: 'Abrir', run: () => navigate('/hoje') })
      }
    }
    // Espera o registro do dia carregar antes do primeiro aviso.
    const first = setTimeout(check, 5000)
    const iv = setInterval(check, 60_000)
    return () => {
      clearTimeout(first)
      clearInterval(iv)
    }
  }, [ritual.plan, ritual.close, navigate, showToast])

  return null
}
