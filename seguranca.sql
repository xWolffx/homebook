-- homebook: reforço de segurança (aplicado depois de schema.sql)

-- 1. CNPJ/CRECI conferidos também no servidor, não só na tela
create function public.cnpj_valido(v text) returns boolean language plpgsql immutable set search_path = '' as $$
declare d text := regexp_replace(coalesce(v,''), '\D', '', 'g'); s int; p int; r int; n int;
begin
  if length(d) <> 14 or d ~ '^(\d)\1+$' then return false; end if;
  foreach n in array array[12, 13] loop
    s := 0; p := n - 7;
    for i in 1..n loop s := s + substr(d, i, 1)::int * p; p := p - 1; if p < 2 then p := 9; end if; end loop;
    r := s % 11; r := case when r < 2 then 0 else 11 - r end;
    if r <> substr(d, n + 1, 1)::int then return false; end if;
  end loop;
  return true;
end $$;

alter table public.profiles
  add constraint documento_ok check (case when papel = 'corretor'
    then regexp_replace(documento, '[\s.]', '', 'g') ~ '^\d{3,6}-?[A-Za-z]?$' else public.cnpj_valido(documento) end),
  add constraint tamanhos_ok check (length(nome) between 2 and 120 and length(cidade) between 2 and 80
    and uf ~ '^[A-Z]{2}$' and length(telefone) between 10 and 20 and length(plano) <= 40);

alter table public.imoveis
  add constraint tamanhos_ok check (length(titulo) between 3 and 120 and length(tipo) <= 40 and length(cidade) between 2 and 80
    and uf ~ '^[A-Z]{2}$' and length(coalesce(bairro,'')) <= 80 and length(coalesce(descricao,'')) <= 5000
    and cardinality(fotos) <= 30 and preco < 1e10 and coalesce(quartos,0) between 0 and 50 and coalesce(area,0) between 0 and 1000000);

alter table public.agendamentos
  add constraint tamanhos_ok check (length(endereco) between 5 and 200 and length(cidade) <= 80
    and length(periodo) <= 40 and length(pacote) <= 80);

-- 2. Dados de cadastro (CNPJ/CRECI, telefone, plano) só para o próprio dono; os outros veem só nome/papel/cidade
revoke select on public.profiles from authenticated, anon;
grant select (id, papel, nome, cidade, uf) on public.profiles to authenticated;
create function public.meu_perfil() returns public.profiles language sql stable security definer set search_path = '' as
$$ select * from public.profiles where id = auth.uid() $$;
revoke execute on function public.meu_perfil() from public, anon;
grant execute on function public.meu_perfil() to authenticated;

-- 3. Imóvel só pode usar fotos/vídeo da pasta da própria construtora
create function public.midia_minha(fotos text[], video text) returns boolean language sql stable set search_path = '' as
$$ select coalesce(bool_and(f like auth.uid()::text || '/%'), true) and coalesce(video like auth.uid()::text || '/%', true)
   from unnest(fotos) f $$;
drop policy "publicar" on public.imoveis;
create policy "publicar" on public.imoveis for insert to authenticated
  with check (owner = (select auth.uid()) and selo = false and vendido = false and public.midia_minha(fotos, video)
              and (public.meu_papel() = 'construtora' or public.sou_admin()));
drop policy "editar meus" on public.imoveis;
create policy "editar meus" on public.imoveis for update to authenticated
  using (owner = (select auth.uid()) or public.sou_admin())
  with check ((owner = (select auth.uid()) and public.midia_minha(fotos, video)) or public.sou_admin());

-- 4. Agendamento: construtora só cria (data futura); status é da equipe
drop policy "meus agendamentos" on public.agendamentos;
create policy "ver meus agendamentos" on public.agendamentos for select to authenticated
  using (owner = (select auth.uid()) or public.sou_admin());
create policy "criar agendamento" on public.agendamentos for insert to authenticated
  with check (owner = (select auth.uid()) and public.meu_papel() = 'construtora' and status = 'solicitado' and data > current_date);
revoke update, delete on public.agendamentos from authenticated, anon;

-- 5. Link público só funciona com um corretor/imobiliária ativo que compartilhou
create or replace function public.imovel_publico(p_id uuid, p_corretor uuid) returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object(
    'titulo', i.titulo, 'tipo', i.tipo, 'cidade', i.cidade, 'uf', i.uf, 'bairro', i.bairro,
    'preco', i.preco, 'quartos', i.quartos, 'area', i.area, 'descricao', i.descricao,
    'fotos', i.fotos, 'video', i.video, 'vendido', i.vendido, 'selo', i.selo,
    'corretor', json_build_object('nome', p.nome, 'telefone', p.telefone, 'papel', p.papel))
  from public.imoveis i
  join public.profiles p on p.id = p_corretor and p.papel in ('corretor','imobiliaria') and p.status = 'ativo'
  where i.id = p_id
$$;

-- só a função de servidor "link-publico" chama isto (com links temporários das fotos)
revoke execute on function public.imovel_publico(uuid, uuid) from public, anon, authenticated;
grant execute on function public.imovel_publico(uuid, uuid) to service_role;

-- 6. Fotos/vídeos: pasta privada; links temporários (1h) só para assinante ativo e para a própria construtora.
--    O cliente do link público recebe links temporários pela função "link-publico".
update storage.buckets set public = false,
  allowed_mime_types = array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/quicktime','video/webm']
  where id = 'midia';
create policy "ver midia assinante" on storage.objects for select to authenticated
  using (bucket_id = 'midia' and (public.meu_papel() is not null or (storage.foldername(name))[1] = (select auth.uid())::text));
