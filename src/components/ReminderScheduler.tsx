import { useEffect, useRef } from 'react'
import { useReminders, useSetRemindAt } from '@/hooks/useReminders'
import { nextOccurrence } from '@/lib/reminders'
import { useAppStore } from '@/store/useAppStore'
import { platform } from '@/platform'

const HORIZON_MS = 24 * 60 * 60 * 1000 // só agenda timers para as próximas 24h
const CATCHUP_FLOOR_MS = 24 * 60 * 60 * 1000 // catch-up só recupera vencidos das últimas 24h
const LAST_ACTIVE_KEY = 'sb-notas.lastActiveAt'

function readLastActive(): number {
  try {
    const n = Number(localStorage.getItem(LAST_ACTIVE_KEY))
    if (Number.isFinite(n) && n > 0) return n
  } catch {
    /* ignora */
  }
  return Date.now() // primeira vez: sem histórico, nada a recuperar
}
function writeLastActive() {
  try {
    localStorage.setItem(LAST_ACTIVE_KEY, String(Date.now()))
  } catch {
    /* ignora */
  }
}

/**
 * Agendador local (Fase 2/3, RF-04/05). Com o app aberto, abre o overlay chamativo quando
 * o `remindAt` chega (o overlay dispara a notificação do SO via platform.notifyNow). Como o
 * `remindAt` sincroniza em todos os clientes (Postgres Changes), cada um dispara o próprio.
 *
 * "App fechado" (Fase 3): CATCH-UP na reabertura/refoco — lembretes que venceram enquanto o
 * app esteve fora (fechado, ou aba em segundo plano com timers estrangulados) são recuperados
 * ao voltar. Escopo: últimas 24h. Entrega REAL a quem está a fim de reabrir.
 *
 * Não coberto: app 100% morto na web/PWA (o Web Push foi removido — o app não é hospedado na
 * web). No Android o push vem do FCM (send-push); no Tauri, autostart + bandeja mantêm vivo.
 * Recorrência reagenda a próxima ocorrência ao disparar.
 */
export function ReminderScheduler() {
  const { data: reminders = [], isLoading } = useReminders()
  const openTrigger = useAppStore((s) => s.openTrigger)
  const showToast = useAppStore((s) => s.showToast)
  const alarmSoundUri = useAppStore((s) => s.settings.alarmSoundUri)
  const accent = useAppStore((s) => s.settings.accent)
  const setRemindAt = useSetRemindAt()
  const fired = useRef<Set<string>>(new Set())
  // No Android (Capacitor) o disparo AGENDADO é feito pelo ALARME NATIVO (tela cheia). O overlay
  // in-app é suprimido nesses casos para não disparar em dobro. Disparar-agora/recebidos/auto-snooze
  // continuam usando o overlay normalmente.
  const nativeAlarm = platform.kind === 'capacitor'

  // Espelho dos lembretes para os handlers de visibilidade (deps estáveis).
  const remindersRef = useRef(reminders)
  remindersRef.current = reminders

  // Recupera os vencidos-enquanto-fora desde `since` (abre o mais recente; avisa se houver +).
  const runCatchUp = (since: number) => {
    const now = Date.now()
    const floor = now - CATCHUP_FLOOR_MS
    const from = Math.max(since, floor)
    const missed = remindersRef.current.filter((r) => {
      if (r.status === 'archived' || !r.remindAt) return false
      const t = new Date(r.remindAt).getTime()
      const key = `${r.id}:${r.remindAt}`
      return Number.isFinite(t) && t > from && t <= now && !fired.current.has(key)
    })
    if (missed.length === 0) return
    missed.sort((a, b) => new Date(b.remindAt!).getTime() - new Date(a.remindAt!).getTime())
    missed.forEach((r) => fired.current.add(`${r.id}:${r.remindAt}`))
    // No Android o alarme nativo já alertou cada um enquanto o app esteve fora — não reabre o overlay.
    if (nativeAlarm) return
    openTrigger(missed[0].id)
    if (missed.length > 1) {
      showToast(`${missed.length} lembretes venceram enquanto você esteve fora`)
    }
  }

  // Timers para os disparos FUTUROS (próximas 24h), com o app aberto.
  useEffect(() => {
    const now = Date.now()
    const timers: ReturnType<typeof setTimeout>[] = []

    for (const r of reminders) {
      if (r.status === 'archived' || !r.remindAt) continue
      const at = new Date(r.remindAt).getTime()
      if (Number.isNaN(at)) continue
      const delay = at - now
      const key = `${r.id}:${r.remindAt}` // reagenda se o horário mudar
      if (delay <= 0 || delay > HORIZON_MS || fired.current.has(key)) continue

      timers.push(
        setTimeout(() => {
          fired.current.add(key)
          // Android: o alarme nativo mostra o disparo; aqui não abrimos o overlay (evita duplicar).
          if (!nativeAlarm) openTrigger(r.id)
          // Recorrência: reagenda para a próxima ocorrência (o mural re-sincroniza; e o efeito de
          // agendamento nativo re-agenda o próximo alarme). Vale nas duas plataformas.
          if (r.recurrence !== 'once' && r.remindAt) {
            const next = nextOccurrence(r.remindAt, r.recurrence, r.recurrenceRule)
            if (next) setRemindAt.mutate({ id: r.id, iso: next })
          }
        }, delay),
      )
    }

    return () => timers.forEach(clearTimeout)
  }, [reminders, openTrigger, setRemindAt])

  // Notificação NATIVA agendada (Android/Capacitor): dispara mesmo com o app fechado. Agenda os
  // lembretes futuros no SO e cancela os que saem (concluídos/excluídos/reagendados p/ o passado).
  // Na web/Tauri é no-op — não atrapalha. Cobre a lacuna do RF-06 no Android.
  const nativeScheduled = useRef<Set<string>>(new Set())
  useEffect(() => {
    const desired = new Set<string>()
    for (const r of reminders) {
      if (r.kind !== 'reminder' || r.status === 'archived' || !r.remindAt) continue
      if (new Date(r.remindAt).getTime() <= Date.now()) continue
      desired.add(r.id)
      void platform.scheduleReminder(r, { soundUri: alarmSoundUri, accent })
    }
    for (const id of nativeScheduled.current) {
      if (!desired.has(id)) void platform.cancelReminder(id)
    }
    nativeScheduled.current = desired
  }, [reminders, alarmSoundUri, accent])

  // Catch-up na primeira carga (após os dados chegarem).
  const caughtUp = useRef(false)
  useEffect(() => {
    if (caughtUp.current || isLoading) return
    caughtUp.current = true
    runCatchUp(readLastActive())
    writeLastActive()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoading, reminders])

  // Heartbeat de "última atividade" + catch-up ao voltar o foco (aba/janela).
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        runCatchUp(readLastActive()) // recupera o que venceu enquanto esteve escondido
        writeLastActive()
      } else {
        writeLastActive() // marca o instante em que saiu
      }
    }
    const hb = setInterval(writeLastActive, 30_000)
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', writeLastActive)
    return () => {
      clearInterval(hb)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', writeLastActive)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return null
}
