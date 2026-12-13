-- homebook: pagamento real (Asaas) e análise de CRECI (aplicado depois de seguranca.sql)
-- status: pagamento (aguardando 1º pagamento) -> ativo (CNPJ) ou analise (CRECI, equipe confere em 24h) -> ativo/recusado
--         ativo -> bloqueado (pagamento atrasado) -> ativo (pagou)

alter table public.profiles drop constraint profiles_status_check;
alter table public.profiles alter column status set default 'pagamento';
alter table public.profiles add constraint profiles_status_check
  check (status in ('pagamento','analise','ativo','recusado','bloqueado'));
alter table public.profiles
  add column cpf text,                -- corretor (o Asaas cobra no CPF)
  add column razao_social text,       -- vinda da Receita (CNPJ)
  add column asaas_cliente text,
  add column asaas_assinatura text unique,
  add column asaas_pagamento text,    -- último pagamento confirmado (para reembolso)
  add column pagamento_url text;      -- fatura em aberto
alter table public.profiles add constraint cpf_ok check (papel <> 'corretor' or cpf ~ '^\d{11}$');

-- perfil agora só é criado pelo servidor (função "pagamentos"), depois de conferir CNPJ e gerar a cobrança
drop policy "criar o meu" on public.profiles;
revoke insert on public.profiles from authenticated, anon;

