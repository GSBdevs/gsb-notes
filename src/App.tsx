import { lazy, useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { useAppStore } from '@/store/useAppStore'
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts'
import { useAuthSession } from '@/hooks/useAuthSession'
import { useRealtimeSync } from '@/hooks/useRealtimeSync'
import { useLiveTrigger } from '@/hooks/useLiveTrigger'
import { usePresence } from '@/hooks/usePresence'
import { AppShell } from '@/components/layout/AppShell'
import { AuthScreen } from '@/screens/AuthScreen'
import { ChangePasswordScreen } from '@/screens/ChangePasswordScreen'
// Telas de rota carregadas sob demanda (code splitting): cada uma vira um chunk próprio.
const MuralScreen = lazy(() => import('@/screens/MuralScreen').then((m) => ({ default: m.MuralScreen })))
const HojeScreen = lazy(() => import('@/screens/HojeScreen').then((m) => ({ default: m.HojeScreen })))
const TasksScreen = lazy(() => import('@/screens/TasksScreen').then((m) => ({ default: m.TasksScreen })))
const PeopleScreen = lazy(() => import('@/screens/PeopleScreen').then((m) => ({ default: m.PeopleScreen })))
const SettingsScreen = lazy(() =>
  import('@/screens/SettingsScreen').then((m) => ({ default: m.SettingsScreen })),
)
const NotificationsScreen = lazy(() =>
  import('@/screens/NotificationsScreen').then((m) => ({ default: m.NotificationsScreen })),
)
const BlocosScreen = lazy(() => import('@/screens/BlocosScreen').then((m) => ({ default: m.BlocosScreen })))
const MessagesScreen = lazy(() =>
  import('@/screens/MessagesScreen').then((m) => ({ default: m.MessagesScreen })),
)
const AdminScreen = lazy(() => import('@/screens/AdminScreen').then((m) => ({ default: m.AdminScreen })))
const AssistantScreen = lazy(() =>
  import('@/screens/AssistantScreen').then((m) => ({ default: m.AssistantScreen })),
)
// Meu Dia (doc 23, teste): só o master vê; os demais seguem com a aba Hoje.
const MeuDiaScreen = lazy(() => import('@/screens/MeuDiaScreen').then((m) => ({ default: m.MeuDiaScreen })))
// Logística (teste, master): rotas por cidade (doc 21).
const LogisticsScreen = lazy(() =>
  import('@/screens/LogisticsScreen').then((m) => ({ default: m.LogisticsScreen })),
)
import { ReminderEditor } from '@/components/editor/ReminderEditor'
import { TaskEditor } from '@/components/editor/TaskEditor'
import { BlockEditorSheet } from '@/components/editor/BlockEditorSheet'
import { ReminderViewSheet } from '@/components/ReminderViewSheet'
import { ThemeApplier } from '@/components/ThemeApplier'
import { TriggerOverlay } from '@/components/trigger/TriggerOverlay'
import { ReminderScheduler } from '@/components/ReminderScheduler'
import { AutoSnooze } from '@/components/AutoSnooze'
import { DesktopNotifier } from '@/components/DesktopNotifier'
import { DmNotifier } from '@/components/DmNotifier'
import { PushRegistrar } from '@/components/PushRegistrar'
import { AlarmActionHandler } from '@/components/AlarmActionHandler'
import { PinnedNotifier } from '@/components/PinnedNotifier'
import { AlarmPermissionsSheet } from '@/components/AlarmPermissionsSheet'
import { NotificationBootstrap } from '@/components/NotificationBootstrap'
import { ProfileSheet } from '@/components/profile/ProfileSheet'
import { PersonSheet } from '@/components/people/PersonSheet'
import { UpdateBanner } from '@/components/UpdateBanner'
import { WhatsNewModal } from '@/components/WhatsNewModal'
import { OfflineWatcher } from '@/components/OfflineWatcher'
import { NotificationToaster } from '@/components/NotificationToaster'
import { Toast } from '@/components/ui/Toast'
import { DayNotifier } from '@/components/day/DayNotifier'
import { useMyRole } from '@/hooks/useAdmin'

/** /hoje: master vê o Meu Dia (ferramenta de teste); os demais, a aba Hoje de sempre. */
function HojeRoute() {
  const { data: role, isLoading } = useMyRole()
  if (isLoading) return <p className="px-1 py-10 text-sm text-text-muted">Carregando…</p>
  return role === 'master' ? <MeuDiaScreen /> : <HojeScreen />
}

/** Avisos do Meu Dia (foco e ritual) — só para o master enquanto for teste. */
function DayNotifierGate() {
  const { data: role } = useMyRole()
  return role === 'master' ? <DayNotifier /> : null
}

function Protected({ children }: { children: React.ReactNode }) {
  const authed = useAppStore((s) => s.authed)
  if (!authed) return <Navigate to="/login" replace />
  return <>{children}</>
}

export default function App() {
  useKeyboardShortcuts()
  useAuthSession()
  useRealtimeSync()
  useLiveTrigger()
  usePresence()
  const authed = useAppStore((s) => s.authed)
  const mustChangePassword = useAppStore((s) => s.mustChangePassword)
  const openEditor = useAppStore((s) => s.openEditor)

  // Atalho do PWA "Novo lembrete" (?compose=new): abre o editor e limpa a URL.
  useEffect(() => {
    if (!authed) return
    const params = new URLSearchParams(window.location.search)
    if (params.get('compose') === 'new') {
      openEditor(null)
      window.history.replaceState({}, '', window.location.pathname)
    }
  }, [authed, openEditor])

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<AuthScreen />} />
        <Route
          path="/"
          element={
            <Protected>
              <AppShell>
                <MuralScreen />
              </AppShell>
            </Protected>
          }
        />
        <Route
          path="/hoje"
          element={
            <Protected>
              <AppShell>
                <HojeRoute />
              </AppShell>
            </Protected>
          }
        />
        <Route
          path="/tarefas"
          element={
            <Protected>
              <AppShell>
                <TasksScreen />
              </AppShell>
            </Protected>
          }
        />
        <Route
          path="/blocos"
          element={
            <Protected>
              <AppShell>
                <BlocosScreen />
              </AppShell>
            </Protected>
          }
        />
        <Route
          path="/pessoas"
          element={
            <Protected>
              <AppShell>
                <PeopleScreen />
              </AppShell>
            </Protected>
          }
        />
        <Route
          path="/mensagens"
          element={
            <Protected>
              <AppShell>
                <MessagesScreen />
              </AppShell>
            </Protected>
          }
        />
        <Route
          path="/ajustes"
          element={
            <Protected>
              <AppShell>
                <SettingsScreen />
              </AppShell>
            </Protected>
          }
        />
        <Route
          path="/notificacoes"
          element={
            <Protected>
              <AppShell>
                <NotificationsScreen />
              </AppShell>
            </Protected>
          }
        />
        <Route
          path="/admin"
          element={
            <Protected>
              <AppShell>
                <AdminScreen />
              </AppShell>
            </Protected>
          }
        />
        <Route
          path="/assistente"
          element={
            <Protected>
              <AppShell>
                <AssistantScreen />
              </AppShell>
            </Protected>
          }
        />
        <Route
          path="/logistica"
          element={
            <Protected>
              <AppShell>
                <LogisticsScreen />
              </AppShell>
            </Protected>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>

      {/* Overlays globais */}
      <NotificationBootstrap />
      <ThemeApplier />
      <ReminderEditor />
      <TaskEditor />
      <BlockEditorSheet />
      <ReminderViewSheet />
      <TriggerOverlay />
      <ProfileSheet />
      <PersonSheet />
      {authed && <ReminderScheduler />}
      {authed && <AutoSnooze />}
      {authed && <DesktopNotifier />}
      {authed && <DmNotifier />}
      {authed && <PushRegistrar />}
      {authed && <AlarmActionHandler />}
      {authed && <PinnedNotifier />}
      {authed && <AlarmPermissionsSheet />}
      {authed && <DayNotifierGate />}
      <UpdateBanner />
      <WhatsNewModal />
      {authed && <OfflineWatcher />}
      <Toast />
      <NotificationToaster />
      {authed && mustChangePassword && <ChangePasswordScreen />}
    </BrowserRouter>
  )
}
