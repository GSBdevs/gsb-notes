-- ─────────────────────────────────────────────────────────────────────────────
-- 0047 — Logística: cards extras passam a ter Pré-Rota, igual às cidades (pedido de 04/12/2026).
--
-- Antes (0040): card extra = uma rota só; os ✗ ficavam só no histórico.
-- Agora: card extra = Rota do dia + Pré-Rota. Ao concluir a Rota do dia, os ✗ vão para a Pré-Rota
-- (criada na hora, se não existir) e a Pré-Rota vira a nova Rota do dia — o mesmo ciclo das cidades.
-- Técnico continua vendo só a Rota do dia dele (can_view_route não muda: Pré-Rota é só de gerente).
-- Idempotente. Rode no SQL Editor ANTES de publicar a versão do app que mostra a Pré-Rota nos cards.
-- ─────────────────────────────────────────────────────────────────────────────

-- 1) Card pode ter Pré-Rota; uma de cada vaga ativa por card.
alter table public.logistics_routes drop constraint if exists logistics_routes_board_no_pre;
drop index if exists public.logistics_routes_board_uniq;
create unique index if not exists logistics_routes_board_slot_uniq
  on public.logistics_routes (board_id, slot) where slot in ('rota', 'pre_rota') and board_id is not null;

-- 2) Criar rota: cidade OU card, em qualquer das duas vagas.
create or replace function public.logistics_create_route(
  p_city text, p_board uuid, p_slot text, p_title text, p_body text, p_items text[], p_technician uuid
)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.is_logistics_manager() then
    raise exception 'Só Master, Admin ou Suporte criam rotas';
  end if;
  if (p_city is null) = (p_board is null) then
    raise exception 'Informe a cidade OU o card';
  end if;
  if p_slot not in ('rota', 'pre_rota') then
    raise exception 'Vaga inválida: %', p_slot;
  end if;
  if p_board is not null and not exists (
    select 1 from public.logistics_boards where id = p_board and archived_at is null
  ) then
    raise exception 'Card não encontrado';
  end if;
  if exists (
    select 1 from public.logistics_routes
     where slot = p_slot
       and ((p_city is not null and city = p_city) or (p_board is not null and board_id = p_board))
  ) then
    raise exception 'Já existe uma % aqui', case p_slot when 'rota' then 'Rota do dia' else 'Pré-Rota' end;
  end if;
  if p_technician is not null
     and not exists (select 1 from public.logistics_technicians where user_id = p_technician) then
    raise exception 'O usuário escolhido não é técnico';
  end if;

  insert into public.notes (owner_id, title, body, kind, status)
  values (auth.uid(), coalesce(nullif(trim(p_title), ''), 'Rota'), coalesce(p_body, ''), 'route', 'active')
  returning id into v_id;
  insert into public.logistics_routes (note_id, city, board_id, slot, technician_id)
  values (v_id, p_city, p_board, p_slot, p_technician);
  insert into public.note_checklist_items (note_id, position, text, done)
  select v_id, (o.i - 1)::int, o.t, false
    from unnest(coalesce(p_items, '{}'::text[])) with ordinality as o(t, i)
   where trim(o.t) <> '';
  return v_id;
end;
$$;

-- 3) Ciclo do dia: o mesmo para cidade e card.
create or replace function public.logistics_day_cycle()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_city text; v_board uuid; v_slot text; v_pre uuid; v_failed int; v_base int; v_label text;
begin
  select city, board_id, slot into v_city, v_board, v_slot from public.logistics_routes where note_id = new.id;
  if v_slot is distinct from 'rota' then
    return null;
  end if;

  select count(*) into v_failed
    from public.note_checklist_items where note_id = new.id and done and failed;

  select note_id into v_pre
    from public.logistics_routes
   where slot = 'pre_rota'
     and ((v_city is not null and city = v_city) or (v_board is not null and board_id = v_board));

  if v_failed > 0 then
    if v_pre is null then
      v_label := case
        when v_city is not null then public.logistics_city_label(v_city)
        else coalesce((select name from public.logistics_boards where id = v_board), 'Card')
      end;
      insert into public.notes (owner_id, title, kind, status)
      values (new.owner_id, 'Pré-Rota — ' || v_label, 'route', 'active')
      returning id into v_pre;
      insert into public.logistics_routes (note_id, city, board_id, slot)
      values (v_pre, v_city, v_board, 'pre_rota');
    end if;
    select coalesce(max(position), -1) + 1 into v_base
      from public.note_checklist_items where note_id = v_pre;
    insert into public.note_checklist_items (note_id, position, text, done)
    select v_pre, v_base + (row_number() over (order by position))::int - 1, text, false
      from public.note_checklist_items
     where note_id = new.id and done and failed;
  end if;

  update public.logistics_routes set slot = 'concluida' where note_id = new.id;

  if v_pre is not null then
    update public.logistics_routes set slot = 'rota' where note_id = v_pre;
    update public.notes set updated_at = now() where id = v_pre;
  end if;
  return null;
end;
$$;

-- 4) Excluir card: apaga as rotas ATIVAS (Rota do dia e Pré-Rota); o histórico fica.
create or replace function public.logistics_delete_board(p_board uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.logistics_boards where id = p_board and created_by = auth.uid()) then
    raise exception 'Só quem criou o card pode excluí-lo';
  end if;
  delete from public.notes
   where id in (
     select note_id from public.logistics_routes
      where board_id = p_board and slot in ('rota', 'pre_rota')
   );
  update public.logistics_boards set archived_at = now() where id = p_board;
end;
$$;
