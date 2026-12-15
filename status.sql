-- Status (como stories): foto + texto curto que some em 24h. Rodar depois de perfil.sql.
create table if not exists public.status (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  foto text not null check (foto like owner::text || '/%' and length(foto) <= 200),
  texto text check (texto is null or length(texto) <= 200),
  created_at timestamptz not null default now()
);
create index if not exists status_recentes on public.status (created_at desc);
alter table public.status enable row level security;
create policy "ver status" on public.status for select to authenticated
  using ((select public.meu_papel()) is not null and created_at > now() - interval '24 hours');
create policy "postar status" on public.status for insert to authenticated
  with check (owner = (select auth.uid()) and (select public.meu_papel()) is not null);
create policy "apagar status" on public.status for delete to authenticated using (owner = (select auth.uid()));
revoke all on public.status from anon;
revoke update on public.status from authenticated;
-- fotos dos status: privadas (só quem tem conta vê, por link temporário), 5 MB, só imagens
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('status', 'status', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
create policy "ver fotos status" on storage.objects for select to authenticated
  using (bucket_id = 'status' and (select public.meu_papel()) is not null);
create policy "enviar foto status" on storage.objects for insert to authenticated
  with check (bucket_id = 'status' and (storage.foldername(name))[1] = (select auth.uid())::text and (select public.meu_papel()) is not null);
create policy "apagar foto status" on storage.objects for delete to authenticated
  using (bucket_id = 'status' and (storage.foldername(name))[1] = (select auth.uid())::text);
