-- ─────────────────────────────────────────────────────────────────────────────
-- 0043 — Meu Dia (doc 23): organização diária. FERRAMENTA DE TESTE: só o master usa.
--
-- Tabelas (todas por usuário; RLS cada um com o seu):
--   day_items     itens do dia: referência a uma nota/item de checklist OU texto solto
--   day_logs      um registro por dia: intenção, anotação, humor, minutos de foco, ritual, resumo
--   habits        hábitos do usuário   ·  habit_checks  marcações por dia
--   week_goals    metas da semana
--
-- Liberação controlada por public.day_enabled() (hoje = só master). Para lançar para todos,
-- basta trocar o corpo por `select auth.uid() is not null` numa migração futura.
-- Gerentes (master/admin/suporte, is_logistics_manager) LEEM o dia da equipe; ninguém escreve no
-- dia de outra pessoa. Itens que apontam para nota que o gerente não pode ver chegam sem título
-- (a RLS de notes continua valendo).
--
-- Idempotente. Rode no SQL Editor.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.day_enabled()
returns boolean language sql security definer stable set search_path = public as $$
  select public.is_master();
$$;
revoke execute on function public.day_enabled() from public, anon;
grant execute on function public.day_enabled() to authenticated;

-- ── Itens do dia ─────────────────────────────────────────────────────────────
create table if not exists public.day_items (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  day               date not null,
  note_id           uuid references public.notes(id) on delete cascade,
  checklist_item_id uuid references public.note_checklist_items(id) on delete cascade,
  text              text not null default '' check (char_length(text) <= 500),
  is_top            boolean not null default false,
  done              boolean not null default false,
  position          integer not null default 0,
  start_time        time,
  duration_min      integer check (duration_min between 5 and 720),
  created_at        timestamptz not null default now()
);
create index if not exists day_items_user_day on public.day_items (user_id, day);
create index if not exists day_items_day on public.day_items (day);

-- ── Registro do dia ──────────────────────────────────────────────────────────
create table if not exists public.day_logs (
  user_id        uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  day            date not null,
  intention      text not null default '' check (char_length(intention) <= 500),
  note           text not null default '' check (char_length(note) <= 5000),
  mood           smallint check (mood between 1 and 5),
  focus_minutes  integer not null default 0 check (focus_minutes >= 0),
  planned_at     timestamptz,
  closed_at      timestamptz,
  ai_summary     text not null default '' check (char_length(ai_summary) <= 4000),
  updated_at     timestamptz not null default now(),
  primary key (user_id, day)
);
create index if not exists day_logs_day on public.day_logs (day);

-- ── Hábitos ──────────────────────────────────────────────────────────────────
create table if not exists public.habits (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  title      text not null check (char_length(title) between 1 and 80),
  position   integer not null default 0,
  archived   boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists habits_user on public.habits (user_id);

create table if not exists public.habit_checks (
  habit_id uuid not null references public.habits(id) on delete cascade,
  day      date not null,
  user_id  uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  primary key (habit_id, day)
);
create index if not exists habit_checks_user_day on public.habit_checks (user_id, day);

-- ── Metas da semana ──────────────────────────────────────────────────────────
create table if not exists public.week_goals (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  week_start date not null,
  text       text not null check (char_length(text) between 1 and 200),
  done       boolean not null default false,
  position   integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists week_goals_user_week on public.week_goals (user_id, week_start);

-- ── RLS ──────────────────────────────────────────────────────────────────────
alter table public.day_items    enable row level security;
alter table public.day_logs     enable row level security;
alter table public.habits       enable row level security;
alter table public.habit_checks enable row level security;
alter table public.week_goals   enable row level security;

do $$
declare
  t text;
begin
  foreach t in array array['day_items', 'day_logs', 'habits', 'habit_checks', 'week_goals'] loop
    execute format('drop policy if exists %1$s_select on public.%1$s', t);
    execute format('drop policy if exists %1$s_insert on public.%1$s', t);
    execute format('drop policy if exists %1$s_update on public.%1$s', t);
    execute format('drop policy if exists %1$s_delete on public.%1$s', t);

    -- Leitura: o próprio dia; gerentes leem o da equipe.
    execute format(
      'create policy %1$s_select on public.%1$s for select to authenticated
         using (public.day_enabled() and (user_id = (select auth.uid()) or public.is_logistics_manager()))', t);
    -- Escrita: só no próprio.
    execute format(
      'create policy %1$s_insert on public.%1$s for insert to authenticated
         with check (public.day_enabled() and user_id = (select auth.uid()))', t);
    execute format(
      'create policy %1$s_update on public.%1$s for update to authenticated
         using (public.day_enabled() and user_id = (select auth.uid()))
         with check (public.day_enabled() and user_id = (select auth.uid()))', t);
    execute format(
      'create policy %1$s_delete on public.%1$s for delete to authenticated
         using (public.day_enabled() and user_id = (select auth.uid()))', t);
  end loop;
end;
$$;

-- habit_checks: o hábito marcado precisa ser do próprio usuário.
drop policy if exists habit_checks_insert on public.habit_checks;
create policy habit_checks_insert on public.habit_checks for insert to authenticated
  with check (
    public.day_enabled()
    and user_id = (select auth.uid())
    and exists (select 1 from public.habits h where h.id = habit_id and h.user_id = (select auth.uid()))
  );

-- day_items: a nota referenciada precisa estar visível para quem cria o item.
drop policy if exists day_items_insert on public.day_items;
create policy day_items_insert on public.day_items for insert to authenticated
  with check (
    public.day_enabled()
    and user_id = (select auth.uid())
    and (note_id is null or public.can_see_note(note_id))
  );

grant select, insert, update, delete on public.day_items, public.day_logs, public.habits,
  public.habit_checks, public.week_goals to authenticated;
revoke all on public.day_items, public.day_logs, public.habits, public.habit_checks,
  public.week_goals from anon;
