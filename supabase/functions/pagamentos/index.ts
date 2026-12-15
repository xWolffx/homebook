// Cobrança das assinaturas (Asaas), conferência do CNPJ (BrasilAPI) e análise do CRECI pela equipe.
// Ações (POST JSON {acao}): cadastro, verificar, equipe_listar, equipe_aprovar, equipe_recusar.
// Marketing (fotos e vídeos) é parceiro: cadastro sem cobrança, a equipe aprova.
// Aviso do Asaas (webhook): POST ?webhook=1. Nunca confiamos no conteúdo do aviso: o pagamento é consultado de novo no Asaas.
import { createClient } from 'npm:@supabase/supabase-js@2.119.2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const ASAAS = Deno.env.get('ASAAS_URL') ?? 'https://api-sandbox.asaas.com/v3'; // produção: secret ASAAS_URL=https://api.asaas.com/v3
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
// preços aprovados (MEMORY.md); anual = 10 mensalidades
// shortcut: imobiliária não cobra corretor extra (R$ 29) ainda; adicionar quando houver convite de corretores
const PRECO: Record<string, number> = { corretor: 39, imobiliaria: 249, construtora: 199 };
const PLANO: Record<string, string> = { corretor: 'Corretor', imobiliaria: 'Imobiliária', construtora: 'Construtora Essencial' };
const PAGO = ['CONFIRMED', 'RECEIVED', 'RECEIVED_IN_CASH'];

class Erro extends Error {}
const ok = (o: unknown, status = 200) => Response.json(o, { status, headers: cors });

async function asaas(path: string, init: RequestInit = {}) {
  const key = Deno.env.get('ASAAS_API_KEY');
  if (!key) throw new Erro('Pagamento ainda não configurado. Tente mais tarde.');
  const r = await fetch(ASAAS + path, { ...init, headers: { access_token: key, 'content-type': 'application/json', 'User-Agent': 'homebook' } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { console.error('asaas', path, r.status, JSON.stringify(j)); throw new Erro(j?.errors?.[0]?.description ?? 'Erro no pagamento. Tente de novo.'); }
  return j;
}

const so = (v: unknown) => String(v ?? '').replace(/\D/g, '');
const txt = (v: unknown, min: number, max: number, campo: string) => {
  const s = String(v ?? '').trim();
  if (s.length < min || s.length > max) throw new Erro(`Confira o campo ${campo}.`);
  return s;
};
export function cpfValido(v: string) {
  const d = so(v);
  if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false;
  const dv = (n: number) => { let s = 0; for (let i = 0; i < n; i++) s += +d[i] * (n + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r; };
  return dv(9) === +d[9] && dv(10) === +d[10];
}

async function usuario(req: Request) {
  const jwt = req.headers.get('authorization')?.replace(/^Bearer /i, '');
  const { data } = jwt ? await db.auth.getUser(jwt) : { data: { user: null } };
  if (!data.user) throw new Erro('Entre na sua conta de novo.');
  return data.user;
}
const perfil = async (id: string) => (await db.from('profiles').select('*').eq('id', id).maybeSingle()).data;

// aplica o estado atual do pagamento (consultado no Asaas) ao perfil
async function aplicar(p: any, pg: any) {
  if (PAGO.includes(pg.status)) {
    const status = p.status === 'pagamento' ? (p.papel === 'corretor' ? 'analise' : 'ativo') : p.status === 'bloqueado' ? 'ativo' : p.status;
    await db.from('profiles').update({ status, asaas_pagamento: pg.id, pagamento_url: null }).eq('id', p.id);
  } else if (pg.status === 'OVERDUE' && p.status === 'ativo') {
    await db.from('profiles').update({ status: 'bloqueado', pagamento_url: pg.invoiceUrl }).eq('id', p.id);
  }
}

async function cadastro(req: Request, b: any) {
  const u = await usuario(req);
  const atual = await perfil(u.id);
  if (atual?.status === 'pagamento' && atual.pagamento_url) return { url: atual.pagamento_url };
  if (atual) throw new Erro('Esta conta já tem cadastro.');
  const papel = b.papel;
  if (papel === 'marketing') return cadastroMarketing(u, b);
  if (!PRECO[papel]) throw new Erro('Escolha o tipo de conta.');
  const anual = b.ciclo === 'anual';
  const forma = b.forma === 'PIX' ? 'PIX' : 'CREDIT_CARD';
  const nome = txt(b.nome, 2, 120, 'nome');
  const cidade = txt(b.cidade, 2, 80, 'cidade');
  const uf = txt(b.uf, 2, 2, 'estado').toUpperCase();
  const telefone = txt(b.telefone, 10, 20, 'WhatsApp');
  const documento = txt(b.documento, 3, 20, papel === 'corretor' ? 'CRECI' : 'CNPJ');
  let cpfCnpj = '', razao_social: string | null = null, cpf: string | null = null;
  if (papel === 'corretor') {
    cpf = so(b.cpf);
    if (!cpfValido(cpf)) throw new Erro('CPF inválido.');
    cpfCnpj = cpf;
  } else {
    cpfCnpj = so(documento);
    razao_social = await cnpjAtivo(cpfCnpj);
  }
  const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  const valor = PRECO[papel] * (anual ? 10 : 1);
  const cli = await asaas('/customers', { method: 'POST', body: JSON.stringify({ name: razao_social ?? nome, cpfCnpj, email: u.email, mobilePhone: so(telefone), externalReference: u.id }) });
  const ass = await asaas('/subscriptions', { method: 'POST', body: JSON.stringify({
    customer: cli.id, billingType: forma, value: valor, nextDueDate: hoje, cycle: anual ? 'YEARLY' : 'MONTHLY',
    description: `homebook – plano ${PLANO[papel]} ${anual ? 'anual' : 'mensal'}`, externalReference: u.id }) });
  let url = '';
  for (let i = 0; i < 5 && !url; i++) {
    const l = await asaas(`/subscriptions/${ass.id}/payments`);
    url = l.data?.[0]?.invoiceUrl ?? '';
    if (!url) await new Promise((r) => setTimeout(r, 800));
  }
  const { error } = await db.from('profiles').insert({ id: u.id, papel, nome, documento, cpf, razao_social, cidade, uf, telefone,
    plano: `${papel}-${anual ? 'anual' : 'mensal'}`, status: 'pagamento', asaas_cliente: cli.id, asaas_assinatura: ass.id, pagamento_url: url || null });
  if (error) { await asaas(`/subscriptions/${ass.id}`, { method: 'DELETE' }).catch(() => {}); console.error(error); throw new Erro('Confira os dados do cadastro.'); }
  return { url };
}

async function cnpjAtivo(cnpj: string) {
  const r = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`, { headers: { 'User-Agent': 'homebook' } });
  if (r.status === 404 || r.status === 400) throw new Erro('CNPJ não encontrado na Receita.');
  if (!r.ok) throw new Erro('Não conseguimos consultar a Receita agora. Tente em alguns minutos.');
  const c = await r.json();
  if (String(c.descricao_situacao_cadastral ?? '').toUpperCase() !== 'ATIVA') throw new Erro('Este CNPJ não está ativo na Receita.');
  return c.razao_social ?? null;
}

async function cadastroMarketing(u: any, b: any) {
  const doc = so(b.documento);
  let razao_social: string | null = null;
  if (doc.length === 11) { if (!cpfValido(doc)) throw new Erro('CPF inválido.'); }
  else if (doc.length === 14) razao_social = await cnpjAtivo(doc);
  else throw new Erro('Informe um CNPJ ou CPF.');
  const { error } = await db.from('profiles').insert({ id: u.id, papel: 'marketing', nome: txt(b.nome, 2, 120, 'nome'), documento: doc,
    razao_social, cidade: txt(b.cidade, 2, 80, 'cidade'), uf: txt(b.uf, 2, 2, 'estado').toUpperCase(), telefone: txt(b.telefone, 10, 20, 'WhatsApp'),
    plano: 'marketing', status: 'analise' });
  if (error) { console.error(error); throw new Erro('Confira os dados do cadastro.'); }
  return {};
}

async function verificar(req: Request) {
  const p = await perfil((await usuario(req)).id);
  if (!p?.asaas_assinatura) throw new Erro('Cadastro não encontrado.');
  const l = await asaas(`/subscriptions/${p.asaas_assinatura}/payments`);
  const pg = l.data?.find((x: any) => PAGO.includes(x.status)) ?? l.data?.find((x: any) => x.status === 'OVERDUE');
  if (pg) await aplicar(p, pg);
  return { status: (await perfil(p.id))?.status };
}

async function webhook(b: any) {
  if (!b?.payment?.id) return {}; // aplicar() é idempotente: reenvio do mesmo aviso não muda nada
  const pg = await asaas(`/payments/${encodeURIComponent(b.payment.id)}`); // fonte da verdade
  if (!pg.subscription) return {};
  const { data: p } = await db.from('profiles').select('*').eq('asaas_assinatura', pg.subscription).maybeSingle();
  if (p) await aplicar(p, pg);
  return {};
}

async function equipe(req: Request, b: any) {
  const eu = await perfil((await usuario(req)).id);
  if (!eu?.admin) throw new Erro('Só a equipe homebook.');
  if (b.acao === 'equipe_listar') {
    const { data } = await db.from('profiles').select('id,papel,nome,documento,cpf,cidade,uf,telefone,created_at').eq('status', 'analise').order('created_at');
    return { pendentes: data ?? [] };
  }
  const p = await perfil(String(b.id));
  if (p?.status !== 'analise') throw new Erro('Esse cadastro não está em análise.');
  if (b.acao === 'equipe_aprovar') {
    await db.from('profiles').update({ status: 'ativo' }).eq('id', p.id);
  } else if (b.acao === 'equipe_recusar') {
    if (p.asaas_pagamento) await asaas(`/payments/${p.asaas_pagamento}/refund`, { method: 'POST', body: '{}' });
    if (p.asaas_assinatura) await asaas(`/subscriptions/${p.asaas_assinatura}`, { method: 'DELETE' });
    await db.from('profiles').update({ status: 'recusado' }).eq('id', p.id);
  } else throw new Erro('Ação inválida.');
  return { ok: true };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return ok({ erro: 'Use POST.' }, 405);
  try {
    const b = await req.json().catch(() => ({}));
    if (new URL(req.url).searchParams.has('webhook')) return ok(await webhook(b));
    if (b.acao === 'cadastro') return ok(await cadastro(req, b));
    if (b.acao === 'verificar') return ok(await verificar(req));
    if (String(b.acao).startsWith('equipe_')) return ok(await equipe(req, b));
    return ok({ erro: 'Ação inválida.' }, 400);
  } catch (e) {
    if (!(e instanceof Erro)) console.error(e);
    return ok({ erro: e instanceof Erro ? e.message : 'Erro inesperado. Tente de novo.' }, 400);
  }
});
