-- homebook: banco de dados (Supabase / Postgres)

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  papel text not null check (papel in ('construtora','corretor','imobiliaria')),
  nome text not null,
  documento text not null,           -- CNPJ (construtora/imobiliária) ou CRECI (corretor)
  cidade text not null,
  uf text not null,
  telefone text not null,
  plano text not null,               -- ex.: 'corretor-mensal'
  status text not null default 'ativo' check (status in ('ativo','pendente','bloqueado')),
  admin boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.imoveis (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references public.profiles on delete cascade,
  titulo text not null,
  tipo text not null,
  cidade text not null,
  uf text not null,
  bairro text,
  preco numeric not null check (preco > 0),
  quartos int,
  area int,
  descricao text,
  fotos text[] not null default '{}',
  video text,
  selo boolean not null default false,  -- "Fotos homebook" (feitas pelo fotógrafo do app)
  vendido boolean not null default false,
  created_at timestamptz not null default now()
);
create index on public.imoveis (cidade);
create index on public.imoveis (owner);

create table public.agendamentos (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references public.profiles on delete cascade,
  endereco text not null,
  cidade text not null,
  data date not null,
  periodo text not null,
  pacote text not null,
  status text not null default 'solicitado',
  created_at timestamptz not null default now()
);

-- helpers (security definer para não cair em recursão de RLS)
create function public.meu_papel() returns text language sql stable security definer set search_path = '' as
$$ select papel from public.profiles where id = auth.uid() and status = 'ativo' $$;

create function public.sou_admin() returns boolean language sql stable security definer set search_path = '' as
$$ select coalesce((select admin from public.profiles where id = auth.uid()), false) $$;

alter table public.profiles enable row level security;
alter table public.imoveis enable row level security;
alter table public.agendamentos enable row level security;

-- profiles: cada um cria/edita o seu; membros ativos veem nome/papel dos outros
create policy "ver perfis" on public.profiles for select to authenticated
  using (id = auth.uid() or public.meu_papel() is not null);
create policy "criar o meu" on public.profiles for insert to authenticated
  with check (id = auth.uid() and admin = false and status = 'ativo');
create policy "editar o meu" on public.profiles for update to authenticated
  using (id = auth.uid() or public.sou_admin());
-- quem não é admin só muda dados de contato (status/plano/admin ficam travados)
revoke update on public.profiles from authenticated, anon;
grant update (nome, cidade, uf, telefone) on public.profiles to authenticated;

-- imóveis: só assinantes ativos veem; só construtora (ou admin) publica; só o dono edita/marca vendido
create policy "ver imoveis" on public.imoveis for select to authenticated
  using (public.meu_papel() is not null);
create policy "publicar" on public.imoveis for insert to authenticated
  with check (owner = auth.uid() and selo = false and (public.meu_papel() = 'construtora' or public.sou_admin()));
create policy "editar meus" on public.imoveis for update to authenticated
  using (owner = auth.uid() or public.sou_admin());
create policy "apagar meus" on public.imoveis for delete to authenticated
  using (owner = auth.uid() or public.sou_admin());
revoke update on public.imoveis from authenticated, anon;
grant update (titulo, tipo, cidade, uf, bairro, preco, quartos, area, descricao, fotos, video, vendido) on public.imoveis to authenticated;

create policy "meus agendamentos" on public.agendamentos for all to authenticated
  using (owner = auth.uid() or public.sou_admin())
  with check (owner = auth.uid() and public.meu_papel() = 'construtora');

-- link público: o cliente (sem conta) vê um imóvel e o contato do corretor que compartilhou, nunca o da construtora
create function public.imovel_publico(p_id uuid, p_corretor uuid) returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object(
    'titulo', i.titulo, 'tipo', i.tipo, 'cidade', i.cidade, 'uf', i.uf, 'bairro', i.bairro,
    'preco', i.preco, 'quartos', i.quartos, 'area', i.area, 'descricao', i.descricao,
    'fotos', i.fotos, 'video', i.video, 'vendido', i.vendido,
    'corretor', (select json_build_object('nome', p.nome, 'telefone', p.telefone, 'papel', p.papel)
                 from public.profiles p
                 where p.id = p_corretor and p.papel in ('corretor','imobiliaria') and p.status = 'ativo'))
  from public.imoveis i where i.id = p_id
$$;
revoke execute on function public.imovel_publico from public;
grant execute on function public.imovel_publico to anon, authenticated;
revoke execute on function public.meu_papel() from public, anon;
revoke execute on function public.sou_admin() from public, anon;
grant execute on function public.meu_papel() to authenticated;
grant execute on function public.sou_admin() to authenticated;

-- fotos e vídeos: pasta pública (links longos e aleatórios); só construtora envia, na própria pasta
insert into storage.buckets (id, name, public, file_size_limit)
values ('midia', 'midia', true, 52428800);
create policy "enviar midia" on storage.objects for insert to authenticated
  with check (bucket_id = 'midia' and (storage.foldername(name))[1] = auth.uid()::text
              and (public.meu_papel() = 'construtora' or public.sou_admin()));
create policy "apagar midia" on storage.objects for delete to authenticated
  using (bucket_id = 'midia' and (storage.foldername(name))[1] = auth.uid()::text);
