-- homebook: desempenho das regras de acesso (aplicado depois de pagamento.sql)
-- (select f()) faz o banco checar o papel do usuário uma vez por consulta, não uma vez por imóvel/foto
-- (recomendação do guia oficial de boas práticas do Supabase). As regras continuam exatamente as mesmas.

alter policy "ver imoveis" on public.imoveis using ((select public.meu_papel()) is not null);
alter policy "publicar" on public.imoveis
  with check (owner = (select auth.uid()) and selo = false and vendido = false and public.midia_minha(fotos, video)
              and ((select public.meu_papel()) = 'construtora' or (select public.sou_admin())));
alter policy "editar meus" on public.imoveis
  using (owner = (select auth.uid()) or (select public.sou_admin()))
  with check ((owner = (select auth.uid()) and public.midia_minha(fotos, video)) or (select public.sou_admin()));
alter policy "apagar meus" on public.imoveis using (owner = (select auth.uid()) or (select public.sou_admin()));
alter policy "ver perfis" on public.profiles using (id = (select auth.uid()) or (select public.meu_papel()) is not null);
alter policy "editar o meu" on public.profiles using (id = (select auth.uid()) or (select public.sou_admin()));
alter policy "ver meus agendamentos" on public.agendamentos using (owner = (select auth.uid()) or (select public.sou_admin()));
alter policy "criar agendamento" on public.agendamentos
  with check (owner = (select auth.uid()) and (select public.meu_papel()) = 'construtora' and status = 'solicitado' and data > current_date);
alter policy "ver midia assinante" on storage.objects
  using (bucket_id = 'midia' and ((select public.meu_papel()) is not null or (storage.foldername(name))[1] = (select auth.uid())::text));
alter policy "enviar midia" on storage.objects
  with check (bucket_id = 'midia' and (storage.foldername(name))[1] = (select auth.uid())::text
              and ((select public.meu_papel()) = 'construtora' or (select public.sou_admin())));

-- o feed lista os mais novos primeiro
create index if not exists imoveis_recentes_idx on public.imoveis (created_at desc);
