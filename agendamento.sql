-- homebook: agendamento de fotos/vídeos de verdade, com o 4º pilar "marketing" (fotógrafo / empresa de fotos e vídeos).
-- Rodar depois de status.sql. Sem cobrança real: extras (R$ 149, vídeo, drone) ficam só registrados.
-- Fluxo: construtora agenda (imóvel vira rascunho) -> marketing aceita -> visita -> marketing envia fotos
--        -> construtora aprova (publica) ou pede 1 ajuste grátis -> sem resposta em 7 dias, publica sozinho.

-- 1. Novo tipo de conta: marketing. Cadastro sem mensalidade; a equipe aprova (status "analise" -> "ativo").
alter table public.profiles drop constraint profiles_papel_check;
alter table public.profiles add constraint profiles_papel_check check (papel in ('construtora','corretor','imobiliaria','marketing'));
alter table public.profiles drop constraint documento_ok;
alter table public.profiles add constraint documento_ok check (case
  when papel = 'corretor' then regexp_replace(documento, '[\s.]', '', 'g') ~ '^\d{3,6}-?[A-Za-z]?$'
  when papel = 'marketing' then public.cnpj_valido(documento) or regexp_replace(documento, '\D', '', 'g') ~ '^\d{11}$'
  else public.cnpj_valido(documento) end);

-- 2. Imóvel em rascunho até as fotos serem aprovadas
alter table public.imoveis add column publicado boolean not null default true;

-- 3. Agendamento ligado ao imóvel e ao marketing
alter table public.agendamentos
  add column imovel uuid references public.imoveis on delete set null,
  add column marketing uuid references public.profiles on delete set null,
  add column extra boolean not null default false,          -- passou dos 3 imóveis do mês (R$ 149, ainda não cobrado)
  add column ajuste_usado boolean not null default false,
  add column ajuste_obs text check (length(ajuste_obs) <= 500),
  add column entregue_em timestamptz,
  add column cancelado_tarde boolean not null default false; -- cancelou com menos de 24h: consome o saldo
alter table public.agendamentos add constraint status_ok
  check (status in ('solicitado','confirmado','entregue','ajuste','publicado','cancelado'));
create index on public.agendamentos (marketing);
create index on public.agendamentos (status);

-- agora tudo passa pelas funções abaixo (que conferem papel, dono e etapa)
drop policy "criar agendamento" on public.agendamentos;
revoke insert, update, delete on public.agendamentos from authenticated, anon;

-- 4. Construtora agenda: cria o imóvel em rascunho e a visita juntos
create function public.agendar_visita(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_imovel uuid; v_id uuid; v_data date := (p->>'data')::date; v_usados int;
begin
  if public.meu_papel() is distinct from 'construtora' then raise exception 'Agendamento é para construtoras.'; end if;
  if v_data <= (now() at time zone 'America/Sao_Paulo')::date then raise exception 'Escolha uma data a partir de amanhã.'; end if;
  insert into public.imoveis (owner, titulo, tipo, cidade, uf, bairro, preco, quartos, area, descricao, publicado)
  values (auth.uid(), trim(p->>'titulo'), p->>'tipo', trim(p->>'cidade'), p->>'uf', nullif(trim(p->>'bairro'), ''),
          (p->>'preco')::numeric, nullif(p->>'quartos', '')::int, nullif(p->>'area', '')::int, nullif(trim(p->>'descricao'), ''), false)
  returning id into v_imovel;
  -- saldo conta na data da visita: 3 imóveis por mês, não acumula
  select count(*) into v_usados from public.agendamentos
   where owner = auth.uid() and date_trunc('month', data) = date_trunc('month', v_data) and (status <> 'cancelado' or cancelado_tarde);
  insert into public.agendamentos (owner, endereco, cidade, data, periodo, pacote, imovel, extra)
  values (auth.uid(), trim(p->>'endereco'), trim(p->>'cidade'), v_data, p->>'periodo', p->>'pacote', v_imovel, v_usados >= 3)
  returning id into v_id;
  return v_id;
end $$;

create function public.cancelar_visita(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.agendamentos;
begin
  select * into a from public.agendamentos where id = p_id and owner = auth.uid() and status in ('solicitado','confirmado') for update;
  if a.id is null then raise exception 'Essa visita não pode mais ser cancelada.'; end if;
  update public.agendamentos set status = 'cancelado',
    cancelado_tarde = ((a.data + time '08:00') at time zone 'America/Sao_Paulo') - now() < interval '24 hours'
   where id = p_id;
  delete from public.imoveis where id = a.imovel and not publicado;
end $$;

-- 5. Marketing: vê as visitas em aberto e as suas, com o contato da construtora
create function public.visitas_marketing() returns json
language sql stable security definer set search_path = '' as $$
  select coalesce(json_agg(json_build_object('id', a.id, 'data', a.data, 'periodo', a.periodo, 'pacote', a.pacote,
    'endereco', a.endereco, 'cidade', a.cidade, 'status', a.status, 'minha', a.marketing = auth.uid(), 'ajuste_obs', a.ajuste_obs,
    'owner', a.owner, 'construtora', p.nome, 'telefone', p.telefone, 'titulo', i.titulo) order by a.data), '[]')
  from public.agendamentos a join public.profiles p on p.id = a.owner left join public.imoveis i on i.id = a.imovel
  where (public.meu_papel() = 'marketing' or public.sou_admin())
    and ((a.status = 'solicitado' and a.marketing is null) or (a.marketing = auth.uid() and a.status <> 'cancelado'))
$$;

create function public.aceitar_visita(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.meu_papel() is distinct from 'marketing' and not public.sou_admin() then raise exception 'Só a equipe de marketing.'; end if;
  update public.agendamentos set marketing = auth.uid(), status = 'confirmado' where id = p_id and status = 'solicitado' and marketing is null;
  if not found then raise exception 'Outra pessoa já pegou essa visita.'; end if;
end $$;

-- o marketing sobe as fotos na pasta da construtora: <construtora>/<visita>/arquivo
create function public.posso_enviar_visita(p_owner text, p_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.agendamentos where id::text = p_id and owner::text = p_owner
                 and marketing = auth.uid() and status in ('confirmado','ajuste'))
$$;
create policy "marketing envia midia" on storage.objects for insert to authenticated
  with check (bucket_id = 'midia' and public.posso_enviar_visita((storage.foldername(name))[1], (storage.foldername(name))[2]));

create function public.entregar_visita(p_id uuid, p_fotos text[], p_video text) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.agendamentos; pasta text;
begin
  select * into a from public.agendamentos where id = p_id and marketing = auth.uid() and status in ('confirmado','ajuste') for update;
  if a.id is null then raise exception 'Essa visita não está esperando fotos.'; end if;
  pasta := a.owner || '/' || a.id || '/';
  if coalesce(cardinality(p_fotos), 0) = 0 then raise exception 'Envie pelo menos uma foto.'; end if;
  if exists (select 1 from unnest(p_fotos) f where f not like pasta || '%') or coalesce(p_video not like pasta || '%', false)
    then raise exception 'Arquivos fora da pasta da visita.'; end if;
  update public.imoveis set fotos = p_fotos, video = p_video, selo = true where id = a.imovel;
  update public.agendamentos set status = 'entregue', entregue_em = now() where id = p_id;
end $$;

-- 6. Construtora aprova (publica) ou pede 1 ajuste grátis
create function public.aprovar_visita(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.agendamentos;
begin
  select * into a from public.agendamentos where id = p_id and owner = auth.uid() and status = 'entregue' for update;
  if a.id is null then raise exception 'Essa visita não está esperando aprovação.'; end if;
  update public.imoveis set publicado = true, created_at = now() where id = a.imovel;
  update public.agendamentos set status = 'publicado' where id = p_id;
end $$;

create function public.pedir_ajuste(p_id uuid, p_obs text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.agendamentos set status = 'ajuste', ajuste_usado = true, ajuste_obs = left(trim(p_obs), 500)
   where id = p_id and owner = auth.uid() and status = 'entregue' and not ajuste_usado;
  if not found then raise exception 'O ajuste grátis já foi usado.'; end if;
end $$;

-- 7. Sem resposta em 7 dias, publica sozinho (de hora em hora)
create function public.publicar_vencidos() returns void
language sql security definer set search_path = '' as $$
  with v as (update public.agendamentos set status = 'publicado'
             where status = 'entregue' and entregue_em < now() - interval '7 days' returning imovel)
  update public.imoveis set publicado = true, created_at = now() where id in (select imovel from v);
$$;
create extension if not exists pg_cron;
select cron.schedule('publicar-visitas', '0 * * * *', 'select public.publicar_vencidos()');

revoke execute on function public.agendar_visita(jsonb), public.cancelar_visita(uuid), public.visitas_marketing(), public.aceitar_visita(uuid),
  public.posso_enviar_visita(text, text), public.entregar_visita(uuid, text[], text), public.aprovar_visita(uuid),
  public.pedir_ajuste(uuid, text), public.publicar_vencidos() from public, anon;
revoke execute on function public.publicar_vencidos() from authenticated; -- só o agendador (pg_cron) roda
grant execute on function public.agendar_visita(jsonb), public.cancelar_visita(uuid), public.visitas_marketing(), public.aceitar_visita(uuid),
  public.posso_enviar_visita(text, text), public.entregar_visita(uuid, text[], text), public.aprovar_visita(uuid),
  public.pedir_ajuste(uuid, text) to authenticated;

-- 8. Link público só para imóvel publicado
create or replace function public.imovel_publico(p_id uuid, p_corretor uuid) returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object(
    'titulo', i.titulo, 'tipo', i.tipo, 'cidade', i.cidade, 'uf', i.uf, 'bairro', i.bairro,
    'preco', i.preco, 'quartos', i.quartos, 'area', i.area, 'descricao', i.descricao,
    'fotos', i.fotos, 'video', i.video, 'vendido', i.vendido, 'selo', i.selo,
    'corretor', json_build_object('nome', p.nome, 'telefone', p.telefone, 'papel', p.papel))
  from public.imoveis i
  join public.profiles p on p.id = p_corretor and p.papel in ('corretor','imobiliaria') and p.status = 'ativo'
  where i.id = p_id and i.publicado
$$;

-- 9. Rascunho só aparece para o dono (e equipe)
alter policy "ver imoveis" on public.imoveis
  using ((select public.meu_papel()) is not null and (publicado or owner = (select auth.uid()) or (select public.sou_admin())));
