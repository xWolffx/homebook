// Imóveis fictícios de demonstração (fotos reais do Unsplash, licença livre).
// Roda com o login de quem chamou (sem chave de serviço): o banco só deixa publicar quem já pode publicar.
// POST {acao:'criar'|'apagar'}. Identificados pelas fotos <owner>/demo-*.jpg.
import { createClient } from 'npm:@supabase/supabase-js@2';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const U = (id: string) => `https://images.unsplash.com/photo-${id}?w=1200&q=80&fm=jpg&fit=crop`;
const IMOVEIS = [
  { titulo: 'Casa com piscina e área gourmet', tipo: 'Casa', bairro: 'Eucaliptos', preco: 1150000, quartos: 4, area: 280, vendido: false,
    descricao: 'Casa ampla com piscina, área gourmet com churrasqueira, suíte master e garagem para 3 carros. Imóvel fictício de demonstração.',
    fotos: ['1564013799919-ab600027ffc6', '1600607687939-ce8a6c25118c', '1600566753190-17f0baa2a6c3'] },
  { titulo: 'Sobrado moderno com 3 suítes', tipo: 'Sobrado', bairro: 'Nações', preco: 890000, quartos: 3, area: 210, vendido: false,
    descricao: 'Sobrado novo, acabamento de alto padrão, sala integrada e quintal. Imóvel fictício de demonstração.',
    fotos: ['1568605114967-8130f3a36994', '1600210492486-724fe5c67fb0', '1505691938895-1758d7feb511'] },
  { titulo: 'Apartamento 2 quartos perto do centro', tipo: 'Apartamento', bairro: 'Centro', preco: 340000, quartos: 2, area: 62, vendido: false,
    descricao: 'Apartamento com sacada, cozinha planejada e 1 vaga. Imóvel fictício de demonstração.',
    fotos: ['1545324418-cc1a3fa10c00', '1502672260266-1c1ef2d93688', '1522708323590-d24dbb6b0267'] },
  { titulo: 'Casa térrea com quintal', tipo: 'Casa', bairro: 'Gralha Azul', preco: 520000, quartos: 3, area: 140, vendido: false,
    descricao: 'Casa térrea em rua tranquila, quintal gramado e cozinha ampla. Imóvel fictício de demonstração.',
    fotos: ['1570129477492-45c003edd2be', '1484154218962-a197022b5858', '1560448204-e02f11c3d0e2'] },
  { titulo: 'Casa alto padrão com vista', tipo: 'Casa', bairro: 'Iguaçu', preco: 1980000, quartos: 4, area: 360, vendido: true,
    descricao: 'Casa de alto padrão com piscina, pé-direito duplo e espaço gourmet. Imóvel fictício de demonstração.',
    fotos: ['1613490493576-7fde63acd811', '1600585154340-be6161a56a0c', '1600047509807-ba8f99d2cdde'] },
];
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'content-type': 'application/json' } });
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return json({ erro: 'Entre na sua conta.' }, 401);
  const { acao } = await req.json().catch(() => ({}));
  const pre = `${user.id}/demo-`;
  // sempre limpa os anteriores, para 'criar' poder ser repetido
  const { data: velhos } = await sb.from('imoveis').select('id,fotos').eq('owner', user.id);
  const demo = (velhos ?? []).filter((i) => i.fotos?.[0]?.startsWith(pre));
  if (demo.length) {
    const { error } = await sb.from('imoveis').delete().in('id', demo.map((i) => i.id));
    if (error) return json({ erro: error.message }, 400);
    await sb.storage.from('midia').remove(demo.flatMap((i) => i.fotos));
  }
  if (acao !== 'criar') return json({ apagados: demo.length });
  const falhas: string[] = [], criados: string[] = [];
  for (const [n, im] of IMOVEIS.entries()) {
    const fotos: string[] = [];
    for (const [k, id] of im.fotos.entries()) {
      const r = await fetch(U(id));
      if (!r.ok || !r.headers.get('content-type')?.startsWith('image/')) { falhas.push(`${im.titulo}: foto ${id} (${r.status})`); continue; }
      const path = `${pre}${Date.now()}-${n}-${k}.jpg`;
      const { error } = await sb.storage.from('midia').upload(path, await r.arrayBuffer(), { contentType: 'image/jpeg' });
      error ? falhas.push(`${im.titulo}: ${error.message}`) : fotos.push(path);
    }
    if (!fotos.length) continue;
    const { fotos: _f, vendido, ...dados } = im;
    // o banco só aceita publicar como disponível; o vendido é marcado depois, como no app
    const { data, error } = await sb.from('imoveis').insert({ ...dados, fotos, cidade: 'Fazenda Rio Grande', uf: 'PR' }).select('id').single();
    if (error) { falhas.push(`${im.titulo}: ${error.message}`); continue; }
    if (vendido) await sb.from('imoveis').update({ vendido }).eq('id', data.id);
    criados.push(im.titulo);
  }
  return json({ criados, falhas });
});
