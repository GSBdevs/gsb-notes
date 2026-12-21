-- ─────────────────────────────────────────────────────────────────────────────
-- 0048 — Grupos (doc 24). FERRAMENTA DE TESTE: só o master usa (public.org_enabled()).
--
-- Um grupo reúne pessoas (empresa, equipe). Entre membros do mesmo grupo, adicionar como contato
-- NÃO precisa de convite: org_add_contacts cria o contato nos dois sentidos e avisa a pessoa.
-- Quem põe gente num grupo: master, admin ou o GESTOR daquele grupo.
-- Decisões do dono (08/12/2026): contatos automáticos desligados por padrão; ao sair do grupo os
-- contatos ficam; quem é adicionado recebe notificação; nome na tela = "Grupo".
--
-- Liberar para todos depois = trocar o corpo de org_enabled() por `select auth.uid() is not null`
-- (e tirar o gate de master no app). Idempotente. Rode no SQL Editor.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.org_enabled()
returns boolean language sql security definer stable set search_path = public as $$
  select public.is_master();
$$;

-- Master ou admin (administração global).
create or replace function public.org_is_admin()
returns boolean language sql security definer stable set search_path = public as $$
  select exists (
    select 1 from public.user_roles where user_id = auth.uid() and role in ('master', 'admin')
  );
$$;

-- ── Tabelas ──────────────────────────────────────────────────────────────────
create table if not exists public.orgs (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (char_length(trim(name)) between 1 and 80),
  color         text not null default '#FACC15',
  auto_contacts boolean not null default false,
  created_by    uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  created_at    timestamptz not null default now(),
  archived_at   timestamptz
);

create table if not exists public.org_members (
  org_id   uuid not null references public.orgs(id) on delete cascade,
  user_id  uuid not null references public.profiles(id) on delete cascade,
  role     text not null default 'member' check (role in ('member', 'manager')),
  added_by uuid default auth.uid() references public.profiles(id) on delete set null,
  added_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index if not exists org_members_user_idx on public.org_members (user_id);

-- ── Funções de apoio (usadas na RLS) ─────────────────────────────────────────
create or replace function public.org_is_member(p_org uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.org_members where org_id = p_org and user_id = auth.uid());
$$;

create or replace function public.org_can_manage(p_org uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select public.org_is_admin() or exists (
    select 1 from public.org_members where org_id = p_org and user_id = auth.uid() and role = 'manager'
  );
$$;

-- ── RLS ──────────────────────────────────────────────────────────────────────
alter table public.orgs        enable row level security;
alter table public.org_members enable row level security;

drop policy if exists orgs_select on public.orgs;
create policy orgs_select on public.orgs for select to authenticated
  using (public.org_enabled() and (public.org_is_admin() or public.org_is_member(id)));

drop policy if exists orgs_insert on public.orgs;
create policy orgs_insert on public.orgs for insert to authenticated
  with check (public.org_enabled() and public.org_is_admin() and created_by = (select auth.uid()));

drop policy if exists orgs_update on public.orgs;
create policy orgs_update on public.orgs for update to authenticated
  using (public.org_enabled() and public.org_can_manage(id))
  with check (public.org_enabled() and public.org_can_manage(id));

drop policy if exists org_members_select on public.org_members;
create policy org_members_select on public.org_members for select to authenticated
  using (public.org_enabled() and (public.org_is_admin() or public.org_is_member(org_id)));

drop policy if exists org_members_insert on public.org_members;
create policy org_members_insert on public.org_members for insert to authenticated
  with check (public.org_enabled() and public.org_can_manage(org_id));

drop policy if exists org_members_update on public.org_members;
create policy org_members_update on public.org_members for update to authenticated
  using (public.org_enabled() and public.org_can_manage(org_id))
  with check (public.org_enabled() and public.org_can_manage(org_id));

drop policy if exists org_members_delete on public.org_members;
create policy org_members_delete on public.org_members for delete to authenticated
  using (public.org_enabled() and public.org_can_manage(org_id));

grant select, insert, update on public.orgs to authenticated;
grant select, insert, update, delete on public.org_members to authenticated;
revoke all on public.orgs, public.org_members from anon;

-- ── Colegas dos meus grupos (tela Pessoas) ───────────────────────────────────
create or replace function public.org_peers()
returns table (org_id uuid, org_name text, org_color text, user_id uuid, display_name text,
               avatar_color text, avatar_url text, role text, is_contact boolean)
language sql security definer stable set search_path = public as $$
  select o.id, o.name, o.color, p.id, p.display_name, p.avatar_color, p.avatar_url, m.role,
         exists (select 1 from public.contacts c where c.owner_id = auth.uid() and c.contact_id = p.id)
    from public.org_members me
    join public.orgs o on o.id = me.org_id and o.archived_at is null
    join public.org_members m on m.org_id = o.id and m.user_id <> auth.uid()
    join public.profiles p on p.id = m.user_id
   where public.org_enabled() and me.user_id = auth.uid()
   order by o.name, p.display_name;
$$;

-- ── Quem pode ser adicionado a um grupo (gestor/admin escolhe na lista) ─────
create or replace function public.org_candidates()
returns table (user_id uuid, display_name text, avatar_color text, avatar_url text)
language sql security definer stable set search_path = public as $$
  select p.id, p.display_name, p.avatar_color, p.avatar_url
    from public.profiles p
   where public.org_enabled()
     and (public.org_is_admin()
          or exists (select 1 from public.org_members where user_id = auth.uid() and role = 'manager'))
   order by p.display_name;
$$;

-- ── Adicionar colegas como contato, sem convite ─────────────────────────────
-- p_users nulo = todos os colegas do grupo que ainda não são contato. Devolve quantos entraram.
create or replace function public.org_add_contacts(p_org uuid, p_users uuid[] default null)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_name text;
  v_count integer := 0;
  r record;
begin
  if not public.org_enabled() then
    raise exception 'Grupos ainda não estão liberados';
  end if;
  if not public.org_is_member(p_org) then
    raise exception 'Você não faz parte deste grupo';
  end if;
  select name into v_name from public.orgs where id = p_org and archived_at is null;
  if v_name is null then
    raise exception 'Grupo não encontrado';
  end if;

  for r in
    select m.user_id
      from public.org_members m
     where m.org_id = p_org
       and m.user_id <> v_me
       and (p_users is null or m.user_id = any (p_users))
       and not exists (select 1 from public.contacts c where c.owner_id = v_me and c.contact_id = m.user_id)
  loop
    -- Convite pendente entre os dois deixa de fazer sentido.
    delete from public.contact_invites
     where status = 'pending'
       and ((from_user = v_me and to_user = r.user_id) or (from_user = r.user_id and to_user = v_me));
    insert into public.contacts (owner_id, contact_id) values (v_me, r.user_id) on conflict do nothing;
    insert into public.contacts (owner_id, contact_id) values (r.user_id, v_me) on conflict do nothing;
    perform public.push_notification(
      r.user_id, v_me, 'group_contact_added', null,
      '', 'te adicionou como contato (grupo ' || v_name || ')', jsonb_build_object('org_id', p_org)
    );
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- ── Contatos automáticos (opção do grupo, desligada por padrão) ─────────────
create or replace function public.org_auto_contacts()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.orgs where id = new.org_id and auto_contacts and archived_at is null) then
    insert into public.contacts (owner_id, contact_id)
      select new.user_id, m.user_id from public.org_members m
       where m.org_id = new.org_id and m.user_id <> new.user_id
      on conflict do nothing;
    insert into public.contacts (owner_id, contact_id)
      select m.user_id, new.user_id from public.org_members m
       where m.org_id = new.org_id and m.user_id <> new.user_id
      on conflict do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists org_members_auto_contacts on public.org_members;
create trigger org_members_auto_contacts
  after insert on public.org_members
  for each row execute function public.org_auto_contacts();

-- ── Permissões das funções (padrão da 0044) ──────────────────────────────────
do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig, p.prorettype = 'trigger'::regtype as is_trigger
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('org_enabled', 'org_is_admin', 'org_is_member', 'org_can_manage',
                         'org_peers', 'org_candidates', 'org_add_contacts', 'org_auto_contacts')
  loop
    execute format('revoke execute on function %s from public, anon', r.sig);
    if r.is_trigger then
      execute format('revoke execute on function %s from authenticated', r.sig);
    else
      execute format('grant execute on function %s to authenticated', r.sig);
    end if;
  end loop;
end;
$$;
