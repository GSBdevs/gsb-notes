-- ─────────────────────────────────────────────────────────────────────────────
-- 0049 — Limpeza do log do agendador (doc 25 §7).
--
-- O pg_cron grava uma linha em cron.job_run_details a cada execução e NUNCA apaga. O agendamento de
-- minuto do Web Push (dispatch-reminders-push) rodou ~185 mil vezes: 245 MB, 87% do banco (cota do
-- plano gratuito = 500 MB).
--
-- 1) Desliga o agendamento de minuto. O Web Push (navegador fechado) está adiado e o app não é
--    hospedado na web. NÃO afeta: push do Android (send-push, por gatilho), avisos do Windows,
--    alarmes nem a limpeza diária das 03:00.
-- 2) Esvazia o log (só histórico de execuções; não há dado do app ali). Não dá para desfazer.
-- 3) Passa a apagar o log com mais de 7 dias, todo dia.
--
-- Idempotente. Rode no SQL Editor.
-- ─────────────────────────────────────────────────────────────────────────────

-- 1) Web Push de minuto em minuto: desligado.
do $$
declare
  r record;
begin
  for r in select jobid from cron.job where command ilike '%dispatch-reminders-push%' loop
    perform cron.unschedule(r.jobid);
  end loop;
end;
$$;

-- 2) Esvazia o log e devolve o espaço na hora (delete deixaria o arquivo do mesmo tamanho).
truncate table cron.job_run_details;

-- 3) Limpeza diária do log.
do $$
begin
  perform cron.unschedule('sbnotas-cleanup-cron-log');
exception
  when others then null; -- ainda não existe: segue
end;
$$;

select cron.schedule(
  'sbnotas-cleanup-cron-log',
  '30 3 * * *',
  $$ delete from cron.job_run_details where coalesce(end_time, start_time) < now() - interval '7 days' $$
);

-- Conferência: devem sobrar só as tarefas diárias, e o banco deve cair para uns 40 MB.
select jobname, schedule, active, pg_size_pretty(pg_database_size(current_database())) as tamanho_do_banco
  from cron.job
 order by jobname;
