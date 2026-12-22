# SB Notas — instruções do projeto (para o Claude Code)

> Este arquivo é carregado automaticamente. `internal/` (HANDOFF + docs de pesquisa/escopo) é local e
> gitignored — pode não existir na máquina/sessão atual. O estado real está no código, nas migrações
> e no changelog (`src/data/changelog.ts`). Última revisão deste arquivo: **v1.9.1 (22/12/2026)**.

## O que é
**SB Notas** — sistema de lembretes e tarefas multiusuário do GrupoSB. Lembretes aparecem de forma
**chamativa** (overlay, alarme), são **customizáveis**, **compartilhados em tempo real** e organizados
em quadros/pastas. Inclui tarefas com checklist, blocos (editor rico), mensagens diretas, aba
**Logística** (rotas dos técnicos por cidade) e administração de usuários.
Plataformas: **Windows (Tauri)** + **Android (Capacitor)**. Web/PWA existe, mas o app não é
hospedado na web. **iOS fora de escopo.** Identidade: dark preto/cinza com destaque âmbar (`#FACC15`).

## Stack
- **Frontend único:** React 18 + TypeScript + Vite 5 + Tailwind 3 + Zustand (UI) + TanStack Query
  (dados, com cache persistido) + Framer Motion + react-router + lucide-react + BlockNote/Mantine
  (editor de blocos) + dnd-kit (arrastar).
- **Backend:** **Supabase** (Postgres + Auth + Realtime + RLS + Storage + Edge Functions + pg_cron).
  Sem `.env`, o app cai no **modo mock** (memória + `localStorage`) — útil só para UI.
- **Windows:** **Tauri 2** (`src-tauri/`) — bandeja, autostart, always-on-top, single-instance,
  autoupdate pelo `latest.json` publicado na release.
- **Android:** **Capacitor 8** (`android/`) — alarme nativo, notificações locais, push via **FCM**,
  autoupdate pelo `android-latest.json` da release.

## Regras de arquitetura
- **A UI nunca chama o backend direto.** Dados passam por `src/services/*` (`notesService` escolhe
  mock × `supabaseNotesService`). Hooks em `src/hooks/` embrulham os serviços com TanStack Query.
- **Tudo que é de SO fica atrás de `src/platform/`** (`web.ts`, `tauri.ts`, `capacitor.ts`,
  `nativeAlarm.ts`, `nativeUpdater.ts`). Telas não sabem em que casca estão.
- **Sync econômico das notas** (`src/lib/notesSync.ts` + `useRealtimeSync`): quando se sabe qual nota
  mudou, busca só ela. Lista inteira só na abertura / a cada 30 min. Não reintroduzir refetch
  da lista inteira a cada evento — era o maior gasto de egress do Supabase.
- **Tokens de cor = fonte única** em `src/styles/tokens.css` (espelhados no `tailwind.config.ts`).
  Amarelo é destaque, nunca fundo. Cor do lembrete vai na borda.
- **Papéis:** `master` > `admin` > `suporte` > `member` (`user_roles`). Só master/admin criam
  usuários (Edge Functions `admin-users` / `admin-reset-password`).
- **Em teste, só para master:** **Grupos** (migração 0048, gate `org_enabled()`) e **Meu Dia**
  (`/hoje` vira `MeuDiaScreen` para master). Manter assim até o dono liberar.

## Mapa rápido
```
src/
├── App.tsx              rotas: /login, / (mural), /hoje, /tarefas, /blocos, /pessoas, /mensagens,
│                        /ajustes, /notificacoes, /admin, /assistente, /logistica
├── data/changelog.ts    modal "Novidades" — 1º item = versão atual (igual ao package.json)
├── services/            notesService (+ supabaseNotesService), auth, admin, ai, dm, org (grupos),
│                        notifications, push (só FCM nativo), realtime, sticker, integration (webhook)
├── platform/            web / tauri / capacitor + alarme e updater nativos
├── hooks/ lib/ store/   dados (Query), utilitários (notesSync, logistics, day…), Zustand
├── components/          kit + day/ dm/ editor/ people/ trigger/ workspace/ …
└── screens/             Auth, Mural, Hoje, MeuDia, Tasks, Blocos, People, Messages, Settings,
                         Notifications, Admin, Assistant, Logistics, ChangePassword
supabase/migrations/     0001 → 0050, rodadas À MÃO no SQL Editor, em ordem
supabase/functions/      admin-users, admin-reset-password, ai-assistant, send-push (FCM)
archive/rotas-v1/        aba "Rotas" antiga, fora do build (ver README dela)
```

## Como rodar
```bash
npm install
npm run dev          # Vite em http://localhost:5173
npm run build        # tsc --noEmit + vite build (deve passar limpo)
npm run tauri:dev    # Windows nativo (precisa Rust + MSVC Build Tools)
npm run cap:sync     # build + sync do Android; depois npm run cap:open
```

## Release
1. Subir a versão em `package.json` e o fallback local de `android/app/build.gradle` (no CI a
   versão do APK vem da tag; versionCode = major*10000 + minor*100 + patch).
2. Novo item no topo de `src/data/changelog.ts`, em linguagem simples (é o que o usuário lê).
3. Tag `vX.Y.Z` → `.github/workflows/release.yml` gera instalador Windows + `latest.json` e APK +
   `android-latest.json` na GitHub Release. O workflow falha se a tag ≠ `package.json`.
4. Branch de trabalho: `to-the-main`; a `main` recebe via PR. Não deixar a `main` atrasar.

## Convenções / gotchas
- **Idioma:** UI, commits e docs em **pt-BR**.
- **Migrações:** idempotentes, comentário de cabeçalho explicando o que fazem e o que NÃO afetam.
  O dono roda no SQL Editor; o Claude não tem acesso ao banco.
- **pg_cron grava log e nunca apaga:** qualquer agendamento novo precisa caber na limpeza diária
  `sbnotas-cleanup-cron-log` (0049). Agendamentos ativos: `sbnotas-cleanup-old-data` (03:00) e
  `sbnotas-cleanup-cron-log` (03:30). **Nada de cron de minuto.**
- **Web Push (navegador fechado) foi removido** (0049 + 0050). Push só existe no Android via FCM.
- Não copiar `cron.job`/`cron.job_run_details` para lugar nenhum: podem conter a chave do banco.
- Botão "Simular disparo" e testes de alarme são **dev-only** (`import.meta.env.DEV`).
- `CLAUDE.md` está no `.gitignore`, mas continua versionado — edições entram normalmente.
