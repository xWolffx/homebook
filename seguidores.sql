-- Seguir construtoras (rede social). Rodar depois de seguranca.sql.
create table if not exists public.seguidores (
  seguidor uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  seguido uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (seguidor, seguido),
  check (seguidor <> seguido)
);
create index if not exists seguidores_seguido on public.seguidores (seguido);
alter table public.seguidores enable row level security;
-- quem tem conta vê quem segue quem (para contar seguidores); só segue/deixa de seguir por si mesmo
create policy "ver seguidores" on public.seguidores for select to authenticated using ((select public.meu_papel()) is not null);
create policy "seguir" on public.seguidores for insert to authenticated with check (seguidor = (select auth.uid()));
create policy "deixar de seguir" on public.seguidores for delete to authenticated using (seguidor = (select auth.uid()));
revoke all on public.seguidores from anon;
revoke update on public.seguidores from authenticated;
