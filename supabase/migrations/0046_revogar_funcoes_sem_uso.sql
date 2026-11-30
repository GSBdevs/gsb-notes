-- ─────────────────────────────────────────────────────────────────────────────
-- 0046 — Segurança (doc 12 §10.7): fecha 3 funções SECURITY DEFINER que nada mais usa.
--
--   toggle_checklist_item  substituída por resolve_checklist_item (0036); o app não chama mais
--   app_role / is_app_admin  helpers da 0024 que nenhuma política nem o app usam
--
-- As outras funções que o Advisors ainda lista para `authenticated` são RPCs do app ou funções
-- usadas nas políticas de RLS: precisam continuar executáveis por usuário logado.
-- Idempotente. Rode no SQL Editor.
-- ─────────────────────────────────────────────────────────────────────────────

do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('toggle_checklist_item', 'app_role', 'is_app_admin')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', r.sig);
  end loop;
end;
$$;
