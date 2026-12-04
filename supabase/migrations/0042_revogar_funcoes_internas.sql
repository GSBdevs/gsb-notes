-- ─────────────────────────────────────────────────────────────────────────────
-- 0042 — Segurança (doc 12 §10): fecha funções SECURITY DEFINER que estavam abertas ao público.
--
-- No Postgres, toda função nova pode ser executada por PUBLIC. No Supabase isso inclui o papel
-- `anon` (quem só tem a chave pública que vai dentro do app). Funções SECURITY DEFINER rodam como
-- `postgres` e ignoram a RLS, então qualquer um podia chamá-las por /rest/v1/rpc:
--
--   push_notification  → criava notificação para QUALQUER usuário, com remetente falso (vira push).
--   fcm_dispatch       → mandava payload arbitrário à Edge Function send-push, com o segredo.
--   cleanup_old_data   → rodava a limpeza diária fora de hora.
--
-- O app nunca chama essas três: só gatilhos (todos SECURITY DEFINER, donos = postgres) e o cron
-- (roda como postgres). Revogar não quebra nada.
--
-- As RPCs que o app chama exigem login; aqui elas deixam de aceitar `anon`, e o `authenticated`
-- recebe o EXECUTE explícito (antes vinha só por PUBLIC).
--
-- Idempotente. Rode no SQL Editor. Depois confira em Advisors → Security.
-- ─────────────────────────────────────────────────────────────────────────────

do $$
declare
  r record;
begin
  -- 1) Internas: ninguém além do dono (postgres) e do service_role.
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('push_notification', 'fcm_dispatch', 'cleanup_old_data')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', r.sig);
  end loop;

  -- 2) RPCs do app: só usuários logados.
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in (
         'broadcast_fire',
         'dm_get_or_create_conversation',
         'dm_inbox',
         'find_profile_by_email',
         'resolve_checklist_item',
         'toggle_checklist_item'
       )
  loop
    execute format('revoke execute on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated', r.sig);
  end loop;
end;
$$;

-- Conferência (opcional): deve listar só postgres/service_role para as três internas.
-- select p.proname, p.proacl
--   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'public'
--    and p.proname in ('push_notification', 'fcm_dispatch', 'cleanup_old_data');
