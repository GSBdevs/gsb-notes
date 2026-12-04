-- ─────────────────────────────────────────────────────────────────────────────
-- 0045 — Segurança, fase 2 (doc 12 §10, A10): figurinhas em bucket PRIVADO.
--
-- RODE SÓ DEPOIS DE PUBLICAR a versão do app que pede link assinado (createSignedUrls).
-- Antes disso, quem estiver na versão antiga deixa de ver as figurinhas.
--
-- Quem pode ler um arquivo do bucket 'stickers':
--   - o dono (pasta = próprio uid);
--   - quem participa de uma conversa de DM em que essa figurinha foi enviada.
-- Escrita/exclusão continuam só na própria pasta (políticas da 0025).
-- Idempotente.
-- ─────────────────────────────────────────────────────────────────────────────

update storage.buckets set public = false where id = 'stickers';

create index if not exists dm_messages_sticker_path_idx
  on public.dm_messages (sticker_path) where sticker_path is not null;

drop policy if exists stickers_read on storage.objects;
create policy stickers_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'stickers'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or exists (
        select 1 from public.dm_messages m
         where m.sticker_path = storage.objects.name
           and public.dm_is_participant(m.conversation_id)
      )
    )
  );
