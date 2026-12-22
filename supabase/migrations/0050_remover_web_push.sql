-- ─────────────────────────────────────────────────────────────────────────────
-- 0050 — Remove o Web Push (navegador fechado). Decisão do dono em 22/12/2026: recurso adiado,
-- o app não é hospedado na web, e o cron de minuto dele encheu o log do banco (ver 0049).
--
-- O que sai:
--   • o agendamento de minuto do dispatch-reminders-push (se a 0049 ainda não rodou);
--   • a tabela public.push_subscriptions (inscrições de navegador — só o Web Push usava);
--   • a coluna notes.pushed_at (marcava "já enviado por Web Push").
--
-- CONFLITO RESOLVIDO AQUI: o gatilho de webhooks (0013) escuta `update of status, pushed_at` e
-- emite `nota.disparada` quando pushed_at muda. Só o Web Push mexia em pushed_at, então esse
-- evento nunca mais aconteceria. O gatilho é recriado só com `status` ANTES do drop da coluna
-- (senão o Postgres recusa o drop). `nota.criada` e `nota.concluida` seguem iguais.
--
-- NÃO afeta: push do Android (send-push + fcm_tokens), avisos do Windows, alarmes, a limpeza
-- diária das 03:00 (sbnotas-cleanup-old-data) nem a do log do cron (sbnotas-cleanup-cron-log).
--
-- Depois de rodar, apague a Edge Function no painel (Edge Functions → dispatch-reminders-push →
-- Delete) ou `supabase functions delete dispatch-reminders-push`, e os secrets VAPID_* dela.
-- Não dá para desfazer o drop da tabela (só continha inscrições de navegador). Idempotente.
-- ─────────────────────────────────────────────────────────────────────────────

-- 1) Garante que o agendamento de minuto do Web Push não existe mais.
do $$
declare
  r record;
begin
  for r in select jobid from cron.job where command ilike '%dispatch-reminders-push%' loop
    perform cron.unschedule(r.jobid);
  end loop;
exception
  when undefined_table or invalid_schema_name then null; -- pg_cron ausente: nada a fazer
end;
$$;

-- 2) Webhooks sem o evento de Web Push.
create or replace function public.notify_webhook()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  hook text;
  evt  text;
begin
  select webhook_url into hook from public.profiles where id = new.owner_id;
  if hook is null or hook !~* '^https://' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    evt := 'nota.criada';
  elsif new.status = 'archived' and old.status is distinct from 'archived' then
    evt := 'nota.concluida';
  else
    return new;
  end if;

  begin
    perform net.http_post(
      url     := hook,
      body    := jsonb_build_object(
        'event', evt,
        'note', jsonb_build_object(
          'id', new.id,
          'title', new.title,
          'kind', new.kind,
          'status', new.status,
          'remind_at', new.remind_at
        ),
        'at', now()
      ),
      headers := jsonb_build_object('content-type', 'application/json')
    );
  exception when others then
    null; -- webhook fora do ar não pode travar o app
  end;

  return new;
end;
$$;

drop trigger if exists notes_webhook_update on public.notes;
create trigger notes_webhook_update
  after update of status on public.notes
  for each row execute function public.notify_webhook();

-- 3) Tabela e coluna do Web Push.
drop table if exists public.push_subscriptions;
alter table public.notes drop column if exists pushed_at;

-- Conferência: devem sobrar só as tarefas diárias.
select jobname, schedule, active from cron.job order by jobname;
