-- Editar perfil: bio e foto. Rodar depois de seguidores.sql.
alter table public.profiles add column if not exists bio text, add column if not exists foto text;
alter table public.profiles add constraint bio_ok check (bio is null or length(bio) <= 300),
  add constraint foto_ok check (foto is null or (foto like id::text || '/%' and length(foto) <= 200));
grant select (bio, foto) on public.profiles to authenticated;
grant update (bio, foto) on public.profiles to authenticated;
-- recria para devolver as colunas novas
create or replace function public.meu_perfil() returns public.profiles language sql stable security definer set search_path to ''
as $$ select * from public.profiles where id = auth.uid() $$;
-- fotos de perfil: públicas (só a foto), cada um mexe só na própria pasta, até 2 MB
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatares', 'avatares', true, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
create policy "enviar avatar" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatares' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "apagar avatar" on storage.objects for delete to authenticated
  using (bucket_id = 'avatares' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "ver meu avatar" on storage.objects for select to authenticated
  using (bucket_id = 'avatares' and (storage.foldername(name))[1] = (select auth.uid())::text);
