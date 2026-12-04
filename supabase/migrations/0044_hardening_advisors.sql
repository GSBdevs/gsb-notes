-- ─────────────────────────────────────────────────────────────────────────────
-- 0044 — Segurança, fase 2 (doc 12 §10.5): zera os avisos do Advisors de 30/11/2026.
--
-- 1) Funções SECURITY DEFINER do schema public:
--    - NINGUÉM sem login executa (as migrações antigas faziam `revoke ... from public`, mas o
--      Supabase concede EXECUTE explícito ao `anon`, então o revoke não bastava);
--    - funções de GATILHO: nem usuário logado executa (só o próprio gatilho, que não precisa de EXECUTE);
--    - as demais (RPCs do app e funções usadas na RLS) continuam para `authenticated`.
-- 2) search_path fixo nas 5 funções apontadas.
-- 3) Bucket `avatars`: tira a leitura geral que permitia LISTAR todas as fotos. O link público da
--    foto continua funcionando (bucket público não depende dessa política para servir o arquivo).
-- 4) Realtime: políticas para os canais de presença e de sincronização ficarem PRIVADOS
--    (o app novo já entra neles como privados). Depois que todos atualizarem o app, desligue
--    Realtime → Settings → "Allow public access".
--
-- Idempotente. Rode no SQL Editor e rode o Advisors de novo.
-- ─────────────────────────────────────────────────────────────────────────────

-- 1) Funções SECURITY DEFINER ────────────────────────────────────────────────
do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig,
           p.prorettype = 'trigger'::regtype as is_trigger
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.prosecdef
       and p.prokind = 'f'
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

-- Internas que não são gatilho mas o app nunca chama (gatilhos/cron chamam como postgres).
do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('push_notification', 'fcm_dispatch', 'cleanup_old_data', 'dm_conversation_for')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', r.sig);
  end loop;
end;
$$;

-- 2) search_path fixo ────────────────────────────────────────────────────────
do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('set_updated_at', 'note_kind_noun', 'stamp_contact_invite_response',
                         'set_completed_at', 'logistics_city_label')
  loop
    execute format('alter function %s set search_path = public', r.sig);
  end loop;
end;
$$;

-- 3) avatars: sem listagem geral ─────────────────────────────────────────────
-- Cada um ainda "vê" a própria pasta (o upload com substituição precisa disso).
drop policy if exists avatars_select on storage.objects;
create policy avatars_select on storage.objects
  for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- 4) Realtime: presença e sincronização como canais privados ────────────────
-- Só usuários logados entram (o login do app é fechado: só quem o master criou).
drop policy if exists sb_notas_presence_read on realtime.messages;
create policy sb_notas_presence_read on realtime.messages
  for select to authenticated
  using (realtime.topic() = 'sb-notas:presence' and realtime.messages.extension = 'presence');

drop policy if exists sb_notas_presence_write on realtime.messages;
create policy sb_notas_presence_write on realtime.messages
  for insert to authenticated
  with check (realtime.topic() = 'sb-notas:presence' and realtime.messages.extension = 'presence');

-- Canal de sincronização (postgres_changes): a RLS das tabelas continua filtrando o que chega;
-- esta política só autoriza entrar no canal.
drop policy if exists sb_notas_sync_read on realtime.messages;
create policy sb_notas_sync_read on realtime.messages
  for select to authenticated
  using (realtime.topic() = 'sb-notas-sync');
