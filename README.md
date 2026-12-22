# SB Notas

Sistema de lembretes e tarefas multiusuário do GrupoSB: lembretes **chamativos** (overlay e alarme),
**customizáveis** e **compartilhados em tempo real**, com tarefas com checklist, blocos, mensagens,
aba **Logística** (rotas dos técnicos) e administração de usuários. Alvo: **Windows + Android**.
Tema dark preto/cinza com destaque em **amarelo âmbar**.

> **Status (v1.9.1 · 21/12/2026):** em produção no **Windows (Tauri)** e no **Android (Capacitor)**,
> com **Supabase** (Auth, Realtime, RLS, Storage, Edge Functions) e atualização automática nas duas
> plataformas. Em teste, só para master: **Grupos** e **Meu Dia**. Sem `.env`, roda em **modo mock**.
> Histórico de versões: [`src/data/changelog.ts`](src/data/changelog.ts).

## Começar (web)

Pré-requisitos: **Node.js 20 LTS ou 22+** e **Git**.

```bash
npm install
npm run dev      # http://localhost:5173
```

- **Modo mock** (sem `.env`): login simulado — preencha os campos e clique **Entrar**.
- **Modo Supabase** (com `.env`): cadastro/login reais. Ver [`supabase/README.md`](supabase/README.md).

Scripts: `npm run dev` (servidor) · `npm run build` (`tsc --noEmit` + build) · `npm run preview`.

## Rodar no desktop (Tauri — Windows)

App nativo com os recursos de SO: **iniciar com o Windows** (toggle nos Ajustes), **notificação
mesmo minimizado/na bandeja**, **overlay always-on-top** no disparo, e **fechar = esconder na
bandeja**.

**Pré-requisitos (instalar uma vez):**

| Item | Observação |
|---|---|
| **Rust** (via [rustup](https://rustup.rs)) | toolchain `x86_64-pc-windows-msvc` |
| **Microsoft C++ Build Tools** | workload "Desenvolvimento para desktop com C++". WebView2 já vem no Win11 |
| **Smart App Control DESLIGADO** | senão o Rust não compila as *proc-macros* (`os error 4551`). É irreversível — ver `internal/HANDOFF.md` §2 |

**Comandos:**

```bash
npm run tauri:dev      # abre a janela nativa com hot-reload (desenvolvimento)
```
```bash
npm run tauri:build    # gera o instalador .msi/.exe em src-tauri/target/release/bundle/
```

> Notas: em `tauri:dev`, o *toast* do Windows às vezes só aparece com o app **instalado**
> (`tauri:build`) — always-on-top e bandeja funcionam em dev. Não edite arquivos dentro de
> `src-tauri/` com o `tauri:dev` rodando (o watcher recompila a cada mudança).

## Rodar no Android (Capacitor)

Pré-requisitos: **Android Studio** (SDK + JDK 21).

```bash
npm run cap:sync     # build do front + sync no projeto android/
npm run cap:open     # abre no Android Studio para rodar no aparelho/emulador
```

Push com o app fechado vem do **FCM** (Edge Function `send-push`); alarmes usam o plugin nativo.

## Release

Tag `vX.Y.Z` (igual ao `package.json`) → o workflow [`release.yml`](.github/workflows/release.yml)
publica na GitHub Release o instalador Windows + `latest.json` (updater do Tauri) e o APK +
`android-latest.json` (updater do Android). Antes da tag: subir a versão no `package.json` e
adicionar o item no topo de `src/data/changelog.ts` (é o que aparece no modal "Novidades").

## Stack

React 18 · TypeScript · Vite 5 · Tailwind 3 · Zustand · TanStack Query · Framer Motion · BlockNote ·
dnd-kit · react-router · lucide-react. Backend **Supabase** (Postgres + Auth + Realtime + RLS +
Storage + Edge Functions + pg_cron). Cascas nativas: **Tauri 2** (Windows) e **Capacitor 8** (Android).

## Estrutura

```
src/        frontend (screens, components, hooks, services, platform, store, lib, styles)
src-tauri/  casca Windows (Tauri)
android/    casca Android (Capacitor)
supabase/   migrações (0001 → 0050, rodar em ordem no SQL Editor) + Edge Functions
design/     protótipo visual + tokens + handoff front→code
archive/    código arquivado fora do build (aba "Rotas" v1)
CLAUDE.md   contexto do projeto (carregado pelo Claude Code)
```

## Documentação

- **Contexto p/ Claude Code:** [`CLAUDE.md`](CLAUDE.md)
- **Backend (migrações, functions):** [`supabase/README.md`](supabase/README.md)
- **Design (tokens, protótipo, handoff):** [`design/`](design/)
- Docs internos (HANDOFF, pesquisa, roadmap) ficam em `internal/`, fora do GitHub.

## Licença

Projeto privado — GrupoSB.
