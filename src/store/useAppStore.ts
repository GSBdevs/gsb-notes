import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Reminder, ReminderDraft, Settings, Status } from '@/types'
import { nowRoundedIso } from '@/lib/reminders'
import { GENERAL_SCOPE_ID } from '@/lib/constants'

/** Quadro de destino ao criar: o escopo "Geral" não é um container real → cai para Pessoal (null). */
function creationWorkspaceId(scope: string | null): string | null {
  return scope === GENERAL_SCOPE_ID ? null : scope
}

/** Rascunho novo com algo escrito (vale guardar ao cancelar). */
function hasContent(d: ReminderDraft, itemInput = ''): boolean {
  return (
    !!d.title.trim() ||
    !!d.body.trim() ||
    d.tags.length > 0 ||
    d.checklist.length > 0 ||
    d.shares.length > 0 ||
    !!itemInput.trim()
  )
}

/** Ao recuperar um rascunho, um horário que já passou volta para "agora" (senão dispararia na hora). */
function refreshPastTime(d: ReminderDraft): ReminderDraft {
  if (d.remindAt && new Date(d.remindAt).getTime() < Date.now()) return { ...d, remindAt: nowRoundedIso() }
  return d
}

function blankDraft(kind: 'reminder' | 'doc' = 'reminder'): ReminderDraft {
  return {
    mode: 'new',
    id: null,
    title: '',
    body: '',
    color: '#FACC15',
    priority: 'normal',
    pinned: false,
    remindAt: null,
    recurrence: 'once',
    recurrenceRule: null,
    shares: [],
    tags: [],
    workspaceId: null,
    kind,
    checklist: [],
    ownedByMe: true,
    autoSnooze: false,
    snoozeIntervalMin: 10,
  }
}

/** Reconstrói o rascunho a partir de um lembrete/tarefa existente. */
function draftFrom(reminder: Reminder): ReminderDraft {
  return {
    mode: 'edit',
    id: reminder.id,
    title: reminder.title,
    body: reminder.body,
    color: reminder.color,
    priority: reminder.priority,
    pinned: reminder.pinned,
    remindAt: reminder.remindAt,
    recurrence: reminder.recurrence,
    recurrenceRule: reminder.recurrenceRule ?? null,
    shares: reminder.shares.slice(),
    tags: reminder.tags.slice(),
    workspaceId: reminder.workspaceId,
    kind: reminder.kind,
    checklist: reminder.checklist.map((c) => ({ ...c })),
    ownedByMe: reminder.mine,
    autoSnooze: reminder.autoSnooze,
    snoozeIntervalMin: reminder.snoozeIntervalMin,
  }
}

/** Perfil do usuário logado (mock na Fase 1; Fase 2 hidrata do Supabase Auth/profiles). */
export interface UserProfile {
  name: string
  /** Cor do avatar (uma das CARD_COLORS). */
  color: string
  /** Foto de perfil (URL pública no Storage; null = usa iniciais + cor). */
  avatarUrl?: string | null
}

/** Ordenação da aba Concluídos: mais recentes, mais antigos ou alfabética (A–Z). */
export type CompletedSort = 'recent' | 'old' | 'az'

interface AppState {
  // auth (mock na Fase 1; Supabase na Fase 2 dirige via setAuthed)
  authed: boolean
  login: () => void
  logout: () => void
  setAuthed: (v: boolean) => void
  /** Id do usuário logado (Supabase Auth). Null no mock/deslogado. NÃO persistido — vem da sessão. */
  userId: string | null
  /** Precisa definir uma senha própria antes de usar o app (doc 22). Vem da sessão; não persiste. */
  mustChangePassword: boolean
  setMustChangePassword: (v: boolean) => void
  setUserId: (id: string | null) => void

  // perfil do usuário (persistido; Fase 2: vem do Supabase)
  profile: UserProfile
  setProfile: (patch: Partial<UserProfile>) => void
  profileOpen: boolean
  openProfile: () => void
  closeProfile: () => void

  // onboarding de permissões do alarme (Android) — abre uma vez e re-abrível em Ajustes
  alarmPermsOpen: boolean
  openAlarmPerms: () => void
  closeAlarmPerms: () => void

  // painel de perfil de uma pessoa (Pessoas)
  selectedPersonId: string | null
  openPerson: (id: string) => void
  closePerson: () => void

  // presença (Realtime Presence) — ids dos usuários online agora
  onlineIds: string[]
  setOnlineIds: (ids: string[]) => void

  // quadro (workspace) ativo no mural — null = "Pessoal", GENERAL_SCOPE_ID = "Geral" (só leitura)
  activeWorkspaceId: string | null
  setActiveWorkspace: (id: string | null) => void

  // navegação do mural
  activeTab: Status
  setTab: (t: Status) => void
  query: string
  setQuery: (q: string) => void
  /** Visualização do mural: cards (masonry) ou lista compacta. */
  muralView: 'cards' | 'list'
  setMuralView: (v: 'cards' | 'list') => void
  /** Ordenação da aba Concluídos (lembretes e tarefas). Persistida. */
  completedSort: CompletedSort
  setCompletedSort: (s: CompletedSort) => void

  // editor (lembretes)
  editorOpen: boolean
  draft: ReminderDraft
  openEditor: (reminder?: Reminder | null) => void
  /** Abre o editor de lembrete novo já pré-preenchido (ex.: proposta da IA). O usuário confirma/salva. */
  openEditorWithDraft: (partial: Partial<ReminderDraft>) => void
  /** Abre o editor de um item EXISTENTE com mudanças pré-aplicadas (ex.: editar/ação da IA). Confirma/salva. */
  openEditorForEdit: (reminder: Reminder, patch: Partial<ReminderDraft>) => void
  /** Cancelar: um lembrete NOVO com algo escrito fica guardado e volta no próximo "Novo lembrete". */
  closeEditor: () => void
  /** Fecha depois de salvar: descarta o rascunho guardado. */
  finishEditor: () => void
  /** Rascunho de lembrete novo cancelado (só em memória). */
  reminderStash: ReminderDraft | null
  /** "Descartar" do aviso de rascunho recuperado: volta o editor ao lembrete em branco. */
  discardReminderDraft: () => void
  patchDraft: (patch: Partial<ReminderDraft>) => void

  // editor (tarefas — kind 'doc')
  taskOpen: boolean
  taskDraft: ReminderDraft
  openTask: (reminder?: Reminder | null) => void
  /** Cancelar: uma tarefa NOVA com algo escrito fica guardada (com o item digitado) e volta depois. */
  closeTask: () => void
  /** Fecha depois de salvar: descarta o rascunho guardado. */
  finishTask: () => void
  /** Texto do campo "adicionar item" da tarefa (no store para sobreviver ao cancelar). */
  taskItemInput: string
  setTaskItemInput: (v: string) => void
  taskStash: { draft: ReminderDraft; itemInput: string } | null
  discardTaskDraft: () => void
  /** Abre o editor de tarefas em MODO ROTA (Logística): existente (com a nota) ou nova numa vaga. */
  openRoute: (reminder: Reminder | null, route: NonNullable<ReminderDraft['route']>) => void
  patchTask: (patch: Partial<ReminderDraft>) => void

  // modal de visualização de um lembrete (clique no card)
  viewId: string | null
  openView: (id: string) => void
  closeView: () => void

  // editor de blocos (kind 'block') — abre em cima de uma nota existente
  blockId: string | null
  openBlock: (id: string) => void
  closeBlock: () => void

  // disparo (overlay) — fila: vários lembretes no mesmo horário aparecem um de cada vez.
  triggerOpen: boolean
  triggerId: string | null
  /** Lembretes esperando atrás do atual (aparecem quando o da frente é fechado). */
  triggerQueue: (string | null)[]
  /** Como o último disparo foi fechado — o AutoSnooze usa para decidir se re-alerta. */
  triggerOutcome: TriggerOutcome | null
  /** Última ocorrência fechada (id+desfecho+seq) — o AutoSnooze reage a isto mesmo com fila. */
  lastClosed: { id: string; outcome: TriggerOutcome; seq: number } | null
  openTrigger: (id: string | null) => void
  closeTrigger: (outcome?: TriggerOutcome) => void

  // feedback
  toast: ToastState | null
  showToast: (message: string, action?: ToastAction) => void
  dismissToast: () => void

  // preferências
  settings: Settings
  toggleSetting: (key: keyof Settings) => void
  setSetting: (key: keyof Settings, value: boolean) => void
  setAccent: (hex: string) => void
  /** Escala da interface (zoom): 0.9 = compacto … 1.25 = grande. */
  setScale: (n: number) => void
  /** Intervalo padrão do auto-snooze (min) para lembretes novos. */
  setSnoozeInterval: (n: number) => void
  /** Tema: escuro / claro / seguir o sistema. */
  setTheme: (t: 'dark' | 'light' | 'system') => void
  /** Som do alarme (Android): URI + nome do toque escolhido no seletor do sistema. */
  setAlarmSound: (uri: string | null, name: string) => void

  // Meu Dia (doc 23, teste, master): horários do ritual e o timer de foco (persistidos).
  dayRitual: { plan: string; close: string }
  setDayRitual: (patch: Partial<{ plan: string; close: string }>) => void
  /** Foco em andamento (Pomodoro). `endsAt` em ms. null = parado. */
  focus: { label: string; itemId: string | null; minutes: number; endsAt: number } | null
  startFocus: (f: { label: string; itemId: string | null; minutes: number }) => void
  stopFocus: () => void

  // Rotas (teste, master): ponto de partida das rotas e horário de saída (doc 19 §3.2 — base única).
  routeBase: RouteBase | null
  setRouteBase: (b: RouteBase | null) => void
  /** Horário de saída da base ('HH:MM') — base do ETA de cada parada. */
  routeStart: string
  setRouteStart: (hhmm: string) => void
}

/** Base/garagem de onde as rotas partem. */
export interface RouteBase {
  label: string
  lat: number
  lon: number
}

/** Desfecho de um disparo (para o auto-snooze): concluído, adiado, ou apenas dispensado. */
export type TriggerOutcome = 'done' | 'snoozed' | 'dismiss'

/** Ação opcional do toast (padrão snackbar: um botão "Desfazer"/"Ver"). */
export interface ToastAction {
  label: string
  run: () => void
}
export interface ToastState {
  message: string
  action?: ToastAction
}

let toastTimer: ReturnType<typeof setTimeout> | undefined

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      authed: false,
      login: () => set({ authed: true }),
      logout: () => set({ authed: false, userId: null, mustChangePassword: false }),
      setAuthed: (v) => set({ authed: v }),
      userId: null,
      setUserId: (userId) => set({ userId }),
      mustChangePassword: false,
      setMustChangePassword: (mustChangePassword) => set({ mustChangePassword }),

      profile: { name: 'Você', color: '#FACC15', avatarUrl: null },
      setProfile: (patch) => set((s) => ({ profile: { ...s.profile, ...patch } })),
      profileOpen: false,
      openProfile: () => set({ profileOpen: true }),
      closeProfile: () => set({ profileOpen: false }),

      alarmPermsOpen: false,
      openAlarmPerms: () => set({ alarmPermsOpen: true }),
      closeAlarmPerms: () => set({ alarmPermsOpen: false }),

      selectedPersonId: null,
      openPerson: (id) => set({ selectedPersonId: id }),
      closePerson: () => set({ selectedPersonId: null }),

      onlineIds: [],
      setOnlineIds: (ids) => set({ onlineIds: ids }),

      activeWorkspaceId: GENERAL_SCOPE_ID, // abre no quadro Geral (visão agregada) por padrão
      setActiveWorkspace: (id) => set({ activeWorkspaceId: id }),

  activeTab: 'active',
  setTab: (t) => set({ activeTab: t }),
  query: '',
  setQuery: (q) => set({ query: q }),
  muralView: 'cards',
  setMuralView: (v) => set({ muralView: v }),
  completedSort: 'recent',
  setCompletedSort: (completedSort) => set({ completedSort }),

  editorOpen: false,
  draft: blankDraft(),
  openEditor: (reminder) => {
    const stash = reminder ? null : get().reminderStash
    set({
      editorOpen: true,
      draft: reminder
        ? draftFrom(reminder)
        : stash
          ? refreshPastTime(stash)
          : // Novo lembrete: já abre com a data/hora atuais, no quadro ativo e com o padrão de auto-snooze.
            {
              ...blankDraft(),
              remindAt: nowRoundedIso(),
              workspaceId: creationWorkspaceId(get().activeWorkspaceId),
              autoSnooze: get().settings.autoSnooze,
              snoozeIntervalMin: get().settings.snoozeInterval,
            },
    })
    if (stash) get().showToast('Rascunho recuperado', { label: 'Descartar', run: () => get().discardReminderDraft() })
  },
  openEditorWithDraft: (partial) =>
    set({
      editorOpen: true,
      draft: {
        ...blankDraft(),
        remindAt: nowRoundedIso(),
        workspaceId: creationWorkspaceId(get().activeWorkspaceId),
        autoSnooze: get().settings.autoSnooze,
        snoozeIntervalMin: get().settings.snoozeInterval,
        ...partial, // a proposta sobrepõe os padrões (title, body, remindAt, priority, …)
      },
    }),
  openEditorForEdit: (reminder, patch) =>
    set({ editorOpen: true, draft: { ...draftFrom(reminder), ...patch } }),
  closeEditor: () =>
    set((s) =>
      s.draft.mode === 'new'
        ? { editorOpen: false, reminderStash: hasContent(s.draft) ? s.draft : null }
        : { editorOpen: false },
    ),
  finishEditor: () => set({ editorOpen: false, reminderStash: null }),
  reminderStash: null,
  discardReminderDraft: () =>
    set({
      reminderStash: null,
      draft: {
        ...blankDraft(),
        remindAt: nowRoundedIso(),
        workspaceId: creationWorkspaceId(get().activeWorkspaceId),
        autoSnooze: get().settings.autoSnooze,
        snoozeIntervalMin: get().settings.snoozeInterval,
      },
    }),
  patchDraft: (patch) => set((s) => ({ draft: { ...s.draft, ...patch } })),

  taskOpen: false,
  taskDraft: blankDraft('doc'),
  openTask: (reminder) => {
    const stash = reminder ? null : get().taskStash
    set({
      taskOpen: true,
      taskItemInput: stash?.itemInput ?? '',
      taskDraft: reminder
        ? draftFrom(reminder)
        : stash
          ? stash.draft
          : { ...blankDraft('doc'), workspaceId: creationWorkspaceId(get().activeWorkspaceId) }, // nova tarefa no quadro ativo
    })
    if (stash) get().showToast('Rascunho recuperado', { label: 'Descartar', run: () => get().discardTaskDraft() })
  },
  closeTask: () =>
    set((s) =>
      // Rota nova não é guardada: depende da vaga/cidade de onde foi aberta.
      s.taskDraft.mode === 'new' && s.taskDraft.kind === 'doc'
        ? {
            taskOpen: false,
            taskStash: hasContent(s.taskDraft, s.taskItemInput)
              ? { draft: s.taskDraft, itemInput: s.taskItemInput }
              : null,
          }
        : { taskOpen: false },
    ),
  finishTask: () => set({ taskOpen: false, taskStash: null }),
  taskItemInput: '',
  setTaskItemInput: (taskItemInput) => set({ taskItemInput }),
  taskStash: null,
  discardTaskDraft: () =>
    set({
      taskStash: null,
      taskItemInput: '',
      taskDraft: { ...blankDraft('doc'), workspaceId: creationWorkspaceId(get().activeWorkspaceId) },
    }),
  openRoute: (reminder, route) =>
    set({
      taskOpen: true,
      taskItemInput: '',
      taskDraft: reminder ? { ...draftFrom(reminder), route } : { ...blankDraft('doc'), kind: 'route', route },
    }),
  patchTask: (patch) => set((s) => ({ taskDraft: { ...s.taskDraft, ...patch } })),

  viewId: null,
  openView: (id) => set({ viewId: id }),
  closeView: () => set({ viewId: null }),

  blockId: null,
  openBlock: (id) => set({ blockId: id }),
  closeBlock: () => set({ blockId: null }),

  triggerOpen: false,
  triggerId: null,
  triggerQueue: [],
  triggerOutcome: null,
  lastClosed: null,
  openTrigger: (id) =>
    set((s) => {
      // Nada aberto → abre já. Já aberto → enfileira atrás (sem duplicar o atual nem a fila).
      if (!s.triggerOpen) return { triggerOpen: true, triggerId: id, triggerOutcome: null }
      if (id === s.triggerId || s.triggerQueue.includes(id)) return {}
      return { triggerQueue: [...s.triggerQueue, id] }
    }),
  closeTrigger: (outcome = 'dismiss') =>
    set((s) => {
      const closed = s.triggerId
      const lastClosed =
        closed != null ? { id: closed, outcome, seq: (s.lastClosed?.seq ?? 0) + 1 } : s.lastClosed
      // Tem alguém na fila → mostra o próximo (aparece "por trás"); senão, fecha.
      if (s.triggerQueue.length > 0) {
        const [next, ...rest] = s.triggerQueue
        return { triggerId: next, triggerQueue: rest, triggerOutcome: outcome, lastClosed }
      }
      return { triggerOpen: false, triggerId: null, triggerOutcome: outcome, lastClosed }
    }),

  toast: null,
  showToast: (message, action) => {
    set({ toast: { message, action } })
    clearTimeout(toastTimer)
    // Com ação (ex.: Desfazer) fica mais tempo em tela; sem ação, some rápido.
    toastTimer = setTimeout(() => set({ toast: null }), action ? 4200 : 2200)
  },
  dismissToast: () => {
    clearTimeout(toastTimer)
    set({ toast: null })
  },

      settings: { alarm: true, ontop: true, sound: false, presence: true, reduce: false, autostart: false, push: false, accent: '#FACC15', scale: 1, theme: 'dark', autoSnooze: false, snoozeInterval: 10, alarmSoundUri: null, alarmSoundName: 'Padrão do sistema' },
      toggleSetting: (key) =>
        set((s) => ({ settings: { ...s.settings, [key]: !s.settings[key] } })),
      setSetting: (key, value) =>
        set((s) => ({ settings: { ...s.settings, [key]: value } })),
      setAccent: (hex) => set((s) => ({ settings: { ...s.settings, accent: hex } })),
      setScale: (n) => set((s) => ({ settings: { ...s.settings, scale: n } })),
      setSnoozeInterval: (n) => set((s) => ({ settings: { ...s.settings, snoozeInterval: n } })),
      setTheme: (t) => set((s) => ({ settings: { ...s.settings, theme: t } })),
      setAlarmSound: (uri, name) =>
        set((s) => ({ settings: { ...s.settings, alarmSoundUri: uri, alarmSoundName: name } })),

      dayRitual: { plan: '08:00', close: '17:00' },
      setDayRitual: (patch) => set((s) => ({ dayRitual: { ...s.dayRitual, ...patch } })),
      focus: null,
      startFocus: (f) => set({ focus: { ...f, endsAt: Date.now() + f.minutes * 60_000 } }),
      stopFocus: () => set({ focus: null }),

      routeBase: null,
      setRouteBase: (b) => set({ routeBase: b }),
      routeStart: '08:00',
      setRouteStart: (hhmm) => set({ routeStart: hhmm }),
    }),
    {
      name: 'sb-notas.app.v1',
      // Só auth, perfil e preferências persistem; estado efêmero (editor/disparo/toast) não.
      partialize: (s) => ({ authed: s.authed, settings: s.settings, profile: s.profile, muralView: s.muralView, completedSort: s.completedSort, routeBase: s.routeBase, routeStart: s.routeStart, dayRitual: s.dayRitual, focus: s.focus }),
      // Deep-merge para blobs antigos herdarem chaves novas (ex.: autostart, profile.color).
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<AppState>
        return {
          ...current,
          ...p,
          settings: { ...current.settings, ...(p.settings ?? {}) },
          profile: { ...current.profile, ...(p.profile ?? {}) },
        }
      },
    },
  ),
)
