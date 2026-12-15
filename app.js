{
const sb = supabase.createClient(window.HB_URL, window.HB_KEY);
const $ = s => document.querySelector(s);
const app = $('#app');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const brl = n => Number(n).toLocaleString('pt-BR', {style:'currency', currency:'BRL', maximumFractionDigits:0});
// mídia é privada: troca os caminhos por links temporários (1h); o banco só assina para assinante ativo ou dono
async function assinar(lista) {
  const paths = lista.flatMap(i => [...i.fotos, i.video]).filter(Boolean);
  const {data} = paths.length ? await sb.storage.from('midia').createSignedUrls(paths, 3600) : {data: []};
  const m = Object.fromEntries((data || []).filter(u => u.signedUrl).map(u => [u.path, u.signedUrl]));
  lista.forEach(i => { i.fotosUrl = i.fotos.map(f => m[f]).filter(Boolean); i.videoUrl = i.video && m[i.video]; });
  return lista;
}
const LOGO = '<h1><img src="logo.svg" alt="homebook"></h1>';
const PAPEL = {construtora:'Construtora', corretor:'Corretor', imobiliaria:'Imobiliária', marketing:'Marketing'};
const UFS = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');
// preços aprovados pelo usuário (MEMORY.md); anual = paga 10 meses, usa 12
const PLANOS = {
  corretor: {nome:'Corretor', mensal:39, depois:59, obs:'Preço de lançamento por 12 meses, depois R$ 59/mês'},
  imobiliaria: {nome:'Imobiliária', mensal:249, obs:'Até 5 corretores, + R$ 29 por corretor extra'},
  construtora: {nome:'Construtora Essencial', mensal:199, obs:'Fotos de até 3 imóveis por mês (não acumula). Imóvel extra R$ 149, vídeo + R$ 300, drone + R$ 200'},
  marketing: {nome:'Parceiro de marketing', mensal:0, obs:'Fotos e vídeos dos imóveis das construtoras. Sem mensalidade.'}
};
let me = null; // perfil do usuário logado

// chama a função de servidor "pagamentos" e devolve a mensagem de erro dela
async function fn(body) {
  const {data, error} = await sb.functions.invoke('pagamentos', {body});
  if (error) { let m = 'Algo deu errado. Tente de novo.'; try { m = (await error.context.json()).erro || m; } catch {} throw new Error(m); }
  return data;
}
const toast = t => { const d = document.createElement('div'); d.className = 'toast'; d.textContent = t; document.body.append(d); setTimeout(() => d.remove(), 2600); };
const ico = {
  feed:'<path d="M3 11 12 4l9 7v9h-6v-6H9v6H3z"/>',
  mais:'<path d="M12 5v14M5 12h14"/>',
  cal:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  user:'<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',
  env:'<path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4z"/>',
  foto:'<rect x="3" y="7" width="18" height="13" rx="3"/><circle cx="12" cy="13.5" r="3.5"/><path d="M8 7l2-3h4l2 3"/>'
};
const svg = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">${ico[k]}</svg>`;

function shell(html, tab, right = '') {
  const links = [['feed','Início','feed']];
  if (me?.papel === 'construtora') links.push(['publicar','Publicar','mais'], ['agendar','Agendar fotos','cal']);
  if (me?.papel === 'marketing') links.push(['agendar','Visitas','cal']);
  links.push(['perfil','Perfil','user']);
  // celular: barra flutuante embaixo; computador (CSS): menu à esquerda e sugestões à direita
  app.innerHTML = `<nav aria-label="Menu"><a href="#feed" class="marca"><img src="logo.svg" alt="homebook"></a><div>${links.map(([h,t,i]) => `<a href="#${h}" class="${h==='publicar'?'mais':''} ${tab===h?'on':''}" ${tab===h?'aria-current="page"':''}>${svg(i)}<span>${t}</span></a>`).join('')}</div></nav>
    <div class="centro"><header>${LOGO}<span class="sp"></span>${right}</header><main>${html}</main></div><aside id="lado"></aside>`;
  if (me && matchMedia('(min-width: 1000px)').matches) lateral();
}

// ---------- seguir construtoras ----------
let segue = null; // ids que eu sigo
async function carregarSegue() {
  segue ??= new Set(((await sb.from('seguidores').select('seguido').eq('seguidor', me.id)).data ?? []).map(r => r.seguido));
  return segue;
}
async function seguir(id, b) {
  b.disabled = true;
  const sigo = segue.has(id);
  const {error} = sigo ? await sb.from('seguidores').delete().eq('seguidor', me.id).eq('seguido', id) : await sb.from('seguidores').insert({seguido: id});
  b.disabled = false;
  if (error) return toast('Não deu certo. Tente de novo.');
  sigo ? segue.delete(id) : segue.add(id);
  document.querySelectorAll(`[data-seg="${id}"]`).forEach(x => { x.textContent = sigo ? 'Seguir' : 'Seguindo'; x.classList.toggle('on', !sigo); });
}
const botaoSeguir = id => id === me.id ? '' : `<button class="seguir ${segue.has(id) ? 'on' : ''}" data-seg="${esc(id)}">${segue.has(id) ? 'Seguindo' : 'Seguir'}</button>`;
const ligarSeguir = el => el.querySelectorAll('[data-seg]').forEach(b => b.onclick = () => seguir(b.dataset.seg, b));
const inicial = n => esc((n || '?').trim()[0].toUpperCase());
// foto de perfil (bucket público "avatares"); sem foto, a inicial do nome
const fotoUrl = f => f ? `${window.HB_URL}/storage/v1/object/public/avatares/${f}` : '';
const avatar = p => p?.foto ? `<img src="${esc(fotoUrl(p.foto))}" alt="">` : inicial(p?.nome);
function ha(d) {
  const m = (Date.now() - new Date(d)) / 6e4;
  return m < 60 ? `há ${Math.max(1, m | 0)} min` : m < 1440 ? `há ${m / 60 | 0} h` : m < 43200 ? `há ${m / 1440 | 0} d` : new Date(d).toLocaleDateString('pt-BR');
}
// coluna da direita no computador: eu + construtoras para seguir
async function lateral() {
  const el = $('#lado'); if (!el) return;
  await carregarSegue();
  const cons = ((await sb.from('profiles').select('id,nome,papel,cidade,uf,foto').neq('id', me.id).limit(40)).data ?? []).filter(p => p.id !== me.id && !segue.has(p.id)).slice(0, 5);
  el.innerHTML = `<a class="eu" href="#perfil"><span class="av">${avatar(me)}</span><span><b>${esc(me.nome)}</b><span class="mut">${PAPEL[me.papel]} · ${esc(me.cidade)}/${esc(me.uf)}</span></span></a>
    <h3>Perfis para seguir</h3>${cons.map(p => `<div class="sug"><a href="#construtora/${esc(p.id)}" class="av">${avatar(p)}</a><a href="#construtora/${esc(p.id)}"><b>${esc(p.nome)}</b><span class="mut">${PAPEL[p.papel]} · ${esc(p.cidade)}/${esc(p.uf)}</span></a>${botaoSeguir(p.id)}</div>`).join('') || '<p class="mut">Você já segue todos os perfis por enquanto.</p>'}
    <p class="mut" style="margin-top:24px">homebook · imóveis à venda, direto de quem constrói</p>`;
  ligarSeguir(el);
}

// ---------- validação ----------
function cnpjValido(v) {
  const d = v.replace(/\D/g, '');
  if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
  const dv = n => { let s = 0, p = n - 7; for (let i = 0; i < n; i++) { s += d[i] * p--; if (p < 2) p = 9; } const r = s % 11; return r < 2 ? 0 : 11 - r; };
  return dv(12) == d[12] && dv(13) == d[13];
}
function cpfValido(v) {
  const d = v.replace(/\D/g, '');
  if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false;
  const dv = n => { let s = 0; for (let i = 0; i < n; i++) s += d[i] * (n + 1 - i); const r = s * 10 % 11; return r === 10 ? 0 : r; };
  return dv(9) == d[9] && dv(10) == d[10];
}
const creciValido = v => /^\d{3,6}(-?[A-Za-z])?$/.test(v.replace(/[\s.]/g, ''));
console.assert(cnpjValido('11.222.333/0001-81') && !cnpjValido('11.222.333/0001-82') && !cnpjValido('11111111111111'), 'cnpj');
console.assert(cpfValido('529.982.247-25') && !cpfValido('529.982.247-24'), 'cpf');
console.assert(creciValido('12345') && creciValido('12.345-F') && !creciValido('abc'), 'creci');

// ---------- entrar / cadastro ----------
function telaEntrar(modo = 'entrar') {
  app.innerHTML = `<main><div class="hero"><img src="logo.svg" alt="homebook" style="height:40px;background:#fff;border-radius:10px;padding:6px 10px"><h1 style="margin-top:20px">Os imóveis à venda da sua região, num feed só.</h1><p>Para construtoras, corretores e imobiliárias.</p></div>
  <div class="tabs"><button id="tE" class="${modo==='entrar'?'on':''}">Entrar</button><button id="tC" class="${modo!=='entrar'?'on':''}">Criar conta</button></div>
  <div id="box"></div></main>`;
  $('#tE').onclick = () => telaEntrar('entrar');
  $('#tC').onclick = () => telaEntrar('criar');
  modo === 'entrar' ? formEntrar() : cadastro();
}

function formEntrar() {
  $('#box').innerHTML = `<form id="f"><label for="em">E-mail</label><input id="em" type="email" required autocomplete="email">
    <label for="pw">Senha</label><input id="pw" type="password" required autocomplete="current-password">
    <p id="er" class="err"></p><button class="full">Entrar</button></form>`;
  $('#f').onsubmit = async e => {
    e.preventDefault();
    const bt = e.target.querySelector('button'); bt.disabled = true;
    const {error} = await sb.auth.signInWithPassword({email: $('#em').value, password: $('#pw').value});
    bt.disabled = false;
    if (error) return $('#er').textContent = error.message.includes('confirmed') ? 'Confirme seu e-mail antes de entrar.' : 'E-mail ou senha incorretos.';
    rota();
  };
}

const cad = {passo: 1};
function cadastro() {
  const box = $('#box');
  if (cad.passo === 1) {
    box.innerHTML = `<h2>Você é…</h2><div class="choice">${Object.entries(PAPEL).map(([k,t]) =>
      `<button data-k="${k}" class="${cad.papel===k?'on':''}"><b>${t}</b><span class="mut">${k==='corretor'?'Cadastro com CRECI':k==='marketing'?'Fotos e vídeos dos imóveis · parceiro, sem mensalidade':'Cadastro com CNPJ'}</span></button>`).join('')}</div>`;
    box.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { cad.papel = b.dataset.k; cad.passo = 2; cadastro(); });
    return;
  }
  if (cad.passo === 2) {
    const creci = cad.papel === 'corretor', mkt = cad.papel === 'marketing';
    box.innerHTML = `<form id="f"><h2>${PAPEL[cad.papel]}: seus dados</h2>
      <label for="nm">${creci ? 'Nome completo' : 'Nome da empresa'}</label><input id="nm" required>
      <label for="dc">${creci ? 'CRECI' : mkt ? 'CNPJ ou CPF' : 'CNPJ'}</label><input id="dc" required inputmode="${creci?'text':'numeric'}" placeholder="${creci?'12345-F':'00.000.000/0000-00'}">
      ${creci ? '<label for="cp">CPF (para a cobrança)</label><input id="cp" required inputmode="numeric" placeholder="000.000.000-00">' : ''}
      <div class="row"><div><label for="ci">Cidade</label><input id="ci" required></div><div><label for="uf">Estado</label><select id="uf" required><option value="">UF</option>${UFS.map(u=>`<option>${u}</option>`).join('')}</select></div></div>
      <label for="tl">WhatsApp</label><input id="tl" required type="tel" placeholder="(11) 99999-9999">
      <label for="em">E-mail</label><input id="em" type="email" required autocomplete="email">
      <label for="pw">Senha (mín. 8)</label><input id="pw" type="password" required minlength="8" autocomplete="new-password">
      <p id="er" class="err"></p>
      <div class="row" style="margin-top:12px"><button type="button" class="sec" id="vt">Voltar</button><button>Continuar</button></div></form>`;
    for (const k of ['nm','dc','cp','ci','uf','tl','em']) if (cad[k] && $('#'+k)) $('#'+k).value = cad[k];
    $('#vt').onclick = () => { cad.passo = 1; cadastro(); };
    $('#f').onsubmit = e => {
      e.preventDefault();
      for (const k of ['nm','dc','cp','ci','uf','tl','em','pw']) cad[k] = $('#'+k)?.value.trim();
      if (mkt ? !(cnpjValido(cad.dc) || cpfValido(cad.dc)) : creci ? !creciValido(cad.dc) : !cnpjValido(cad.dc)) return $('#er').textContent = 'CNPJ ou CPF inválido. Confira os números.';
      if (!mkt && (creci ? !creciValido(cad.dc) : !cnpjValido(cad.dc))) return $('#er').textContent = creci ? 'CRECI inválido.' : 'CNPJ inválido. Confira os números.';
      if (creci && !cpfValido(cad.cp)) return $('#er').textContent = 'CPF inválido.';
      if (cad.tl.replace(/\D/g,'').length < 10) return $('#er').textContent = 'WhatsApp com DDD, por favor.';
      cad.passo = 3; cadastro();
    };
    return;
  }
  const p = PLANOS[cad.papel];
  cad.ciclo ??= 'mensal';
  const val = cad.ciclo === 'mensal' ? p.mensal : p.mensal * 10;
  if (cad.papel === 'marketing') box.innerHTML = `<h2>Parceiro de marketing</h2>
    <div class="card"><b>Sem mensalidade</b><p class="mut">Você recebe as visitas que as construtoras agendam, fotografa e envia as fotos e vídeos pelo app. Nossa equipe confere seus dados e libera a conta.</p></div>
    <p id="er" class="err"></p><div class="row"><button type="button" class="sec" id="vt">Voltar</button><button id="ok">Enviar cadastro</button></div>`;
  else box.innerHTML = `<h2>Plano e pagamento</h2>
    <div class="card"><b>${p.nome}</b><div class="price">${brl(p.mensal)}<span class="mut">/mês</span></div><p class="mut">${p.obs}</p></div>
    <div class="choice"><button data-c="mensal" class="${cad.ciclo==='mensal'?'on':''}"><b>Mensal</b><span class="mut">${brl(p.mensal)} por mês</span></button>
    <button data-c="anual" class="${cad.ciclo==='anual'?'on':''}"><b>Anual</b><span class="mut">${brl(p.mensal*10)} por ano (paga 10, usa 12)</span></button></div>
    <h2 style="margin-top:16px">Forma de pagamento</h2>
    <div class="choice"><button data-f="CREDIT_CARD" class="${cad.forma!=='PIX'?'on':''}"><b>Cartão de crédito</b><span class="mut">Cobrança automática, sem se preocupar</span></button>
    <button data-f="PIX" class="${cad.forma==='PIX'?'on':''}"><b>Pix</b><span class="mut">Você recebe a cobrança a cada ${cad.ciclo==='anual'?'ano':'mês'}</span></button></div>
    <p class="mut">${cad.papel==='corretor'?'Depois do pagamento, nossa equipe confere seu CRECI em até 24h. Se for recusado, devolvemos o valor.':'Conferimos seu CNPJ na Receita Federal antes da cobrança.'} O pagamento é feito na página segura do Asaas.</p>
    <p id="er" class="err"></p>
    <div class="row"><button type="button" class="sec" id="vt">Voltar</button><button id="ok">Pagar ${brl(val)}</button></div>`;
  box.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { cad.ciclo = b.dataset.c; cadastro(); });
  box.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { cad.forma = b.dataset.f; cadastro(); });
  $('#vt').onclick = () => { cad.passo = 2; cadastro(); };
  $('#ok').onclick = async () => {
    $('#ok').disabled = true;
    let {data: {session}} = await sb.auth.getSession();
    if (!session) {
      const {data, error} = await sb.auth.signUp({email: cad.em, password: cad.pw});
      if (error || !data.user) { $('#ok').disabled = false; return $('#er').textContent = error?.message.includes('registered') ? 'Esse e-mail já tem conta. Use "Entrar".' : 'Não deu para criar a conta: ' + (error?.message || ''); }
      if (!data.session) { $('#ok').disabled = false; return $('#er').textContent = 'Confirme o e-mail que enviamos, entre de novo e conclua o cadastro.'; }
      session = data.session;
    }
    $('#ok').textContent = 'Conferindo dados…';
    try {
      const {url} = await fn({acao: 'cadastro', papel: cad.papel, nome: cad.nm, documento: cad.dc, cpf: cad.cp, cidade: cad.ci, uf: cad.uf, telefone: cad.tl, ciclo: cad.ciclo, forma: cad.forma || 'CREDIT_CARD'});
      Object.keys(cad).forEach(k => delete cad[k]); cad.passo = 1;
      if (url) location.href = url; else rota();
    } catch (err) { $('#ok').disabled = false; $('#ok').textContent = cad.papel === 'marketing' ? 'Enviar cadastro' : `Pagar ${brl(val)}`; $('#er').textContent = err.message; }
  };
}

// ---------- feed ----------
function galeria(i) {
  const fotos = i.fotosUrl;
  return `<div class="gal" tabindex="0" role="region" aria-label="Fotos: ${esc(i.titulo)}">${fotos.length ? fotos.map((f, n) => `<img src="${esc(f)}" alt="Foto ${n + 1} de ${fotos.length}" loading="${n ? 'lazy' : 'eager'}">`).join('') : '<div class="empty">Sem fotos</div>'}</div>
  ${i.vendido ? '<span class="badge v">Vendido</span>' : '<span class="badge">Disponível</span>'}${i.selo ? '<span class="selo">Fotos homebook</span>' : ''}${fotos.length > 1 || i.video ? `<span class="count">${fotos.length} fotos${i.video ? ' · vídeo' : ''}</span>` : ''}`;
}
const fatos = i => [i.tipo, i.quartos && i.quartos + ' quartos', i.area && i.area + ' m²', [i.bairro, i.cidade + '/' + i.uf].filter(Boolean).join(', ')].filter(Boolean).map(esc).map(t => `<span>${t}</span>`).join('');

const fatosDetalhe = i => [[i.quartos, 'quartos'], [i.area && i.area + ' m²', 'área'], [i.tipo, 'tipo']].filter(([v]) => v).map(([v, t]) => `<div><b>${esc(v)}</b>${t}</div>`).join('');
// corretor/imobiliária manda o link do imóvel ao cliente: compartilhar do celular, senão copia o link
async function compartilhar(i) {
  const link = `${location.origin}${location.pathname}?i=${i.id}&c=${me.id}`;
  try { await navigator.share({title: i.titulo, text: `${i.titulo} – ${brl(i.preco)}`, url: link}); }
  catch (e) { if (e.name === 'AbortError') return; try { await navigator.clipboard.writeText(link); toast('Link copiado'); } catch { prompt('Copie o link:', link); } }
}
const TIPOS = ['Casa', 'Apartamento', 'Sobrado', 'Terreno', 'Sala comercial', 'Galpão'];

async function telaFeed() {
  const cidade = sessionStorage.getItem('cidade') ?? me.cidade;
  const tipo = sessionStorage.getItem('tipo') || '';
  await carregarSegue();
  shell(`<div id="dest" class="destaques" aria-label="Status e perfis"></div>
    <form id="fc" class="cidade"><input id="ci" placeholder="Qual cidade?" value="${esc(cidade)}" aria-label="Cidade"><button>Buscar</button></form>
    <div class="chips" role="group" aria-label="Filtro">${['', 'Seguindo', ...TIPOS].map(t => `<button data-t="${t}" class="${t === tipo ? 'on' : ''}" aria-pressed="${t === tipo}">${t || 'Tudo'}</button>`).join('')}</div>
    <div id="lista"><p class="mut">Carregando…</p></div>`, 'feed');
  destaques();
  $('#fc').onsubmit = e => { e.preventDefault(); sessionStorage.setItem('cidade', $('#ci').value.trim()); telaFeed(); };
  document.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { sessionStorage.setItem('tipo', b.dataset.t); telaFeed(); });
  // barra de filtros rola na horizontal: roda do mouse também rola, o escolhido fica à vista, e o esmaecido some no fim
  const ch = $('.chips'), fim = () => ch.classList.toggle('fim', ch.scrollLeft + ch.clientWidth >= ch.scrollWidth - 2);
  ch.onwheel = e => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { ch.scrollLeft += e.deltaY; e.preventDefault(); } };
  ch.onscroll = fim;
  ch.querySelector('.on')?.scrollIntoView({block: 'nearest', inline: 'center'}); fim();
  let q = sb.from('imoveis').select('*, profiles(nome,foto)').eq('publicado', true).order('created_at', {ascending: false}).limit(50);
  if (cidade) q = q.ilike('cidade', `%${cidade}%`);
  if (tipo === 'Seguindo') q = q.in('owner', [...segue]); else if (tipo) q = q.eq('tipo', tipo);
  const {data, error} = await q;
  if (error) return $('#lista').innerHTML = `<p class="err">${esc(error.message)}</p>`;
  await assinar(data);
  $('#lista').innerHTML = data.length ? data.map(post).join('') : `<p class="mut">Nenhum imóvel${tipo === 'Seguindo' ? ' das construtoras que você segue' : ''}${cidade ? ' em ' + esc(cidade) : ''}${tipo && tipo !== 'Seguindo' ? ' do tipo ' + esc(tipo) : ''} ainda. ${cidade || tipo ? 'Tente tirar os filtros para ver mais.' : ''}</p>`;
  ligarPosts($('#lista'), data);
}
// um imóvel no feed: quem publicou, fotos, ações e a descrição embaixo
function post(i) {
  const desc = i.descricao || '';
  return `<article class="post">
    <div class="ptop"><a href="#construtora/${esc(i.owner)}" class="av">${avatar(i.profiles)}</a><div style="flex:1"><a href="#construtora/${esc(i.owner)}"><b>${esc(i.profiles?.nome)}</b></a><div class="mut">${esc(i.cidade)}/${esc(i.uf)} · ${ha(i.created_at)}</div></div>${botaoSeguir(i.owner)}</div>
    <div class="wrap">${galeria(i)}</div>
    <div class="acoes">${['corretor', 'imobiliaria'].includes(me.papel) ? `<button class="sec" data-sh="${esc(i.id)}">${svg('env')}Enviar ao cliente</button>` : ''}<a class="btn sec" href="#imovel/${esc(i.id)}">Ver detalhes</a></div>
    <div class="corpo"><div class="price">${brl(i.preco)}</div><b>${esc(i.titulo)}</b><div class="facts">${fatos(i)}</div>
    ${desc ? `<p class="desc">${esc(desc)}</p>${desc.length > 120 ? `<button class="ghost mais-txt">mais</button>` : ''}` : ''}</div>
  </article>`;
}
function ligarPosts(el, data) {
  el.querySelectorAll('[data-sh]').forEach(b => b.onclick = () => compartilhar(data.find(i => i.id === b.dataset.sh)));
  el.querySelectorAll('.mais-txt').forEach(b => b.onclick = () => { b.previousElementSibling.classList.add('aberta'); b.remove(); });
  ligarSeguir(el);
}
// faixa do topo: meu status, quem postou status nas últimas 24h e atalhos para os perfis (construtoras, corretores, imobiliárias)
let stories = [];
const vistos = () => new Set(JSON.parse(localStorage.getItem('status_vistos') || '[]'));
async function destaques() {
  const desde = new Date(Date.now() - 864e5).toISOString();
  const [st, pf] = await Promise.all([
    sb.from('status').select('id,owner,foto,texto,created_at,profiles(nome,foto,papel)').gt('created_at', desde).order('created_at').limit(200),
    sb.from('profiles').select('id,nome,papel,cidade,uf,foto').neq('id', me.id).limit(60)]);
  const lista = st.data ?? [];
  const {data: urls} = lista.length ? await sb.storage.from('status').createSignedUrls(lista.map(x => x.foto), 3600) : {data: []};
  lista.forEach((x, n) => x.url = urls?.[n]?.signedUrl);
  stories = lista.filter(x => x.url);
  const donos = [...new Set(stories.map(x => x.owner))], visto = vistos();
  const meus = stories.some(x => x.owner === me.id);
  const outrosDonos = donos.filter(o => o !== me.id).sort((a, b) => stories.some(x => x.owner === a && !visto.has(x.id)) ? -1 : stories.some(x => x.owner === b && !visto.has(x.id)) ? 1 : 0);
  const peso = p => (segue.has(p.id) ? 0 : 2) + (p.cidade === me.cidade ? 0 : 1);
  const perfis = (pf.data ?? []).filter(p => !donos.includes(p.id)).sort((a, b) => peso(a) - peso(b) || a.nome.localeCompare(b.nome));
  const el = $('#dest'); if (!el) return;
  const item = (p, rotulo) => `<span>${avatar(p)}</span><em>${esc(rotulo ?? p.nome)}</em><small>${PAPEL[p.papel] || ''}</small>`;
  el.innerHTML = `<div class="st"><button class="${meus ? 'novo' : ''}" data-ver="${esc(me.id)}" aria-label="${meus ? 'Ver seu status' : 'Postar status'}">${item(me, 'Seu status')}</button><label class="add" for="nst" aria-label="Postar status">+<input id="nst" type="file" accept="image/jpeg,image/png,image/webp" style="position:absolute;width:1px;height:1px;opacity:0"></label></div>`
    + outrosDonos.map(o => { const x = stories.find(y => y.owner === o); return `<button class="${stories.some(y => y.owner === o && !visto.has(y.id)) ? 'novo' : 'visto'}" data-ver="${esc(o)}" aria-label="Ver status de ${esc(x.profiles?.nome)}">${item({id: o, ...x.profiles})}</button>`; }).join('')
    + perfis.map(p => `<a href="#construtora/${esc(p.id)}">${item(p)}</a>`).join('');
  el.querySelectorAll('[data-ver]').forEach(b => b.onclick = () => b.dataset.ver === me.id && !meus ? $('#nst').click() : verStatus(b.dataset.ver, donos));
  $('#nst').onchange = () => { const f = $('#nst').files[0]; $('#nst').value = ''; if (f) novoStatus(f); };
}
function folha(html) {
  const d = document.createElement('div'); d.className = 'folha'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true');
  d.innerHTML = html; document.body.append(d); return d;
}
async function novoStatus(f) {
  let blob;
  try { blob = await reduzir(f, 1080); } catch (err) { return toast(err.message); }
  const d = folha(`<div class="caixa"><h2>Novo status</h2><img src="${URL.createObjectURL(blob)}" alt="Prévia do status" class="prev">
    <label for="stx">Texto (opcional)</label><input id="stx" maxlength="200" placeholder="Ex.: Lançamento no bairro Eucaliptos!">
    <p class="mut">Some sozinho em 24 horas.</p><p id="ster" class="err"></p>
    <div class="row"><button class="sec" id="stc">Cancelar</button><button id="sto">Publicar</button></div></div>`);
  d.querySelector('#stx').focus();
  d.querySelector('#stc').onclick = () => d.remove();
  d.querySelector('#sto').onclick = async () => {
    const b = d.querySelector('#sto'); b.disabled = true; b.textContent = 'Enviando…';
    const foto = `${me.id}/${Date.now()}.jpg`;
    const up = await sb.storage.from('status').upload(foto, blob, {contentType: 'image/jpeg'});
    const {error} = up.error ? up : await sb.from('status').insert({foto, texto: d.querySelector('#stx').value.trim() || null});
    if (error) { b.disabled = false; b.textContent = 'Publicar'; return d.querySelector('#ster').textContent = 'Não deu para publicar: ' + error.message; }
    d.remove(); toast('Status publicado'); destaques();
  };
}
// visualizador: um status por vez, passa sozinho a cada 6 s; toque à direita avança, à esquerda volta
function verStatus(dono, donos) {
  let lista = stories.filter(x => x.owner === dono), n = 0, timer;
  const visto = vistos();
  const d = folha('<div class="story" tabindex="-1"></div>'), el = d.querySelector('.story');
  const fechar = () => { clearTimeout(timer); d.remove(); destaques(); };
  const ir = passo => {
    n += passo;
    if (n >= lista.length || n < 0) { // próximo (ou anterior) perfil com status
      const k = donos.indexOf(dono) + (n < 0 ? -1 : 1);
      if (k < 0 || k >= donos.length) return fechar();
      dono = donos[k]; lista = stories.filter(x => x.owner === dono); n = passo < 0 ? lista.length - 1 : 0;
    }
    mostrar();
  };
  function mostrar() {
    clearTimeout(timer);
    const x = lista[n]; visto.add(x.id); localStorage.setItem('status_vistos', JSON.stringify([...visto].slice(-500)));
    el.innerHTML = `<div class="barras">${lista.map((_, k) => `<i class="${k < n ? 'ok' : k === n ? 'ag' : ''}"></i>`).join('')}</div>
      <div class="stopo"><a href="#construtora/${esc(x.owner)}" class="av">${avatar(x.profiles)}</a><div style="flex:1"><b>${esc(x.profiles?.nome)}</b><div>${ha(x.created_at)}</div></div>
      ${x.owner === me.id ? '<button class="ghost" id="sad">Novo</button><button class="ghost" id="sap">Apagar</button>' : ''}<button class="ghost" id="sfe" aria-label="Fechar">✕</button></div>
      <img src="${esc(x.url)}" alt="Status de ${esc(x.profiles?.nome)}">${x.texto ? `<p>${esc(x.texto)}</p>` : ''}
      <button class="lado esq" aria-label="Anterior"></button><button class="lado dir" aria-label="Próximo"></button>`;
    el.querySelector('.esq').onclick = () => ir(-1);
    el.querySelector('.dir').onclick = () => ir(1);
    el.querySelector('#sfe').onclick = fechar;
    el.querySelector('.stopo a').onclick = fechar;
    if (x.owner === me.id) {
      el.querySelector('#sad').onclick = () => { fechar(); $('#nst')?.click(); };
      el.querySelector('#sap').onclick = async () => {
        clearTimeout(timer);
        if (!confirm('Apagar este status?')) return mostrar();
        const {error} = await sb.from('status').delete().eq('id', x.id);
        if (error) return toast('Não deu para apagar.');
        await sb.storage.from('status').remove([x.foto]);
        stories = stories.filter(y => y.id !== x.id); lista = lista.filter(y => y.id !== x.id);
        if (!lista.length) return fechar();
        n = Math.min(n, lista.length - 1); mostrar();
      };
    }
    timer = setTimeout(() => ir(1), 6000);
  }
  el.onkeydown = e => { if (e.key === 'Escape') fechar(); if (e.key === 'ArrowRight') ir(1); if (e.key === 'ArrowLeft') ir(-1); };
  mostrar(); el.focus();
}

// ---------- detalhe ----------
function detalheHtml(i) {
  return `<div class="wrap" style="margin:-8px -16px 16px">${galeria(i)}</div>
    <div class="price">${brl(i.preco)}</div><h2 style="font-size:20px;margin:2px 0 4px">${esc(i.titulo)}</h2><div class="facts">${esc([i.bairro, i.cidade + '/' + i.uf].filter(Boolean).join(', '))}</div>
    <div class="tiles">${fatosDetalhe(i)}</div>
    ${i.descricao ? `<p style="white-space:pre-line">${esc(i.descricao)}</p>` : ''}
    ${i.videoUrl ? `<video src="${esc(i.videoUrl)}" controls playsinline preload="metadata"></video>` : ''}`;
}
async function telaImovel(id) {
  shell('<p class="mut">Carregando…</p>', 'feed');
  const {data: i} = await sb.from('imoveis').select('*, profiles(nome,foto)').eq('id', id).maybeSingle();
  if (!i) return shell('<p>Imóvel não encontrado.</p><a href="#feed">Voltar ao feed</a>', 'feed');
  await assinar([i]);
  const dono = i.owner === me.id || me.admin;
  shell((i.publicado ? '' : '<div class="note">Rascunho: só você vê. Ele entra no feed quando você aprovar as fotos em Agendar fotos.</div>') + detalheHtml(i) + `<p class="mut">Publicado por <a href="#construtora/${esc(i.owner)}">${esc(i.profiles?.nome)}</a> · ${ha(i.created_at)}</p>
    ${dono ? `<div class="card"><b>Status</b><p class="mut">Só você (construtora) pode mudar.</p><button id="vd" class="${i.vendido ? 'sec' : 'red'} full">${i.vendido ? 'Marcar como disponível' : 'Marcar como vendido'}</button>
      <button id="ap" class="ghost full" style="margin-top:8px">Apagar imóvel</button></div>` : ''}
    ${['corretor', 'imobiliaria'].includes(me.papel) ? `<p class="mut">O cliente vê fotos, vídeo e o seu contato, sem precisar de conta.</p><div class="acao"><button id="sh">${svg('env')}Enviar para cliente</button></div>` : ''}`,
    'feed', '<a href="#feed" class="mut">Voltar</a>');
  if ($('#sh')) $('#sh').onclick = () => compartilhar(i);
  if ($('#vd')) $('#vd').onclick = async () => {
    const {error} = await sb.from('imoveis').update({vendido: !i.vendido}).eq('id', i.id);
    error ? toast(error.message) : telaImovel(id);
  };
  if ($('#ap')) $('#ap').onclick = async () => {
    if (!confirm('Apagar este imóvel?')) return;
    const {error} = await sb.from('imoveis').delete().eq('id', i.id);
    if (error) return toast('Não deu para apagar: ' + error.message);
    // apaga as fotos só depois do imóvel, para não deixar um anúncio sem fotos se algo falhar
    if (i.fotos.length || i.video) await sb.storage.from('midia').remove([...i.fotos, i.video].filter(Boolean));
    location.hash = '#perfil';
  };
}

// ---------- página pública (cliente, sem conta) ----------
async function telaPublica(id, corretor) {
  app.innerHTML = `<header>${LOGO}</header><main><p class="mut">Carregando…</p></main>`;
  const {data: i, error} = await sb.functions.invoke('link-publico', {body: {id, corretor}});
  if (i) { i.fotosUrl = i.fotos; i.videoUrl = i.video; }
  const m = $('main');
  if (error || !i) return m.innerHTML = '<p>Este imóvel não está mais disponível.</p>';
  const c = i.corretor, tel = c ? c.telefone.replace(/\D/g, '') : '';
  m.innerHTML = detalheHtml(i) + (c ? `<div class="contact"><b>Fale com ${esc(c.nome)}</b><div class="mut">${c.papel === 'imobiliaria' ? 'Imobiliária' : 'Corretor'} · ${esc(c.telefone)}</div>
    <a class="btn full" style="margin-top:12px" href="https://wa.me/55${esc(tel)}?text=${encodeURIComponent('Olá! Tenho interesse no imóvel: ' + i.titulo)}">Chamar no WhatsApp</a></div>` : '');
  document.title = i.titulo + ' · homebook';
}

// ---------- publicar (construtora) ----------
function telaPublicar() {
  if (me.papel !== 'construtora' && !me.admin) return shell('<p>Só construtoras publicam imóveis.</p>', 'feed');
  let fotos = [], video = null; // ordem escolhida; a primeira foto é a capa
  shell(`<h2>Novo imóvel</h2><form id="f">
    <label class="pick" for="md">${svg('foto')}Escolher fotos e vídeo<span class="mut" style="font-weight:400">Pode selecionar várias de uma vez</span><input id="md" type="file" accept="image/*,video/*" multiple></label>
    <div id="th" class="thumbs" aria-live="polite"></div><p id="dica" class="mut hidden">A primeira foto é a capa. Toque numa foto para ela virar a capa.</p>
    <label for="ti">Título</label><input id="ti" required placeholder="Casa 3 quartos com quintal">
    <div class="row"><div><label for="tp">Tipo</label><select id="tp">${TIPOS.map(t=>`<option>${t}</option>`).join('')}</select></div>
    <div><label for="pr">Preço (R$)</label><input id="pr" required inputmode="numeric" placeholder="450000"></div></div>
    <div class="row"><div><label for="ci">Cidade</label><input id="ci" required value="${esc(me.cidade)}"></div><div><label for="uf">Estado</label><select id="uf">${UFS.map(u=>`<option ${u===me.uf?'selected':''}>${u}</option>`).join('')}</select></div></div>
    <label for="ba">Bairro</label><input id="ba">
    <div class="row"><div><label for="qt">Quartos</label><input id="qt" type="number" min="0" inputmode="numeric"></div><div><label for="ar">Área (m²)</label><input id="ar" type="number" min="0" inputmode="numeric"></div></div>
    <label for="de">Descrição</label><textarea id="de"></textarea>
    <p class="mut">Sem o fotógrafo homebook na sua cidade, publique com fotos próprias (sem o selo "Fotos homebook").</p>
    <p id="er" class="err"></p><button id="ok" class="full">Publicar no feed</button></form>`, 'publicar');
  const mostrar = () => {
    $('#th').innerHTML = fotos.map((f, n) => `<button type="button" data-n="${n}" aria-label="Foto ${n + 1}${n ? ', tocar para virar capa' : ', capa'}"><img src="${URL.createObjectURL(f)}" alt=""><i>${n + 1}</i></button>`).join('')
      + (video ? `<button type="button" data-v aria-label="Tirar o vídeo"><video src="${URL.createObjectURL(video)}" muted playsinline></video><i>✕</i></button>` : '');
    $('#dica').classList.toggle('hidden', fotos.length < 2);
    $('#th').querySelectorAll('[data-n]').forEach(b => b.onclick = () => { fotos.unshift(...fotos.splice(+b.dataset.n, 1)); mostrar(); });
    if ($('[data-v]')) $('[data-v]').onclick = () => { video = null; mostrar(); };
  };
  $('#md').onchange = () => {
    const novos = [...$('#md').files]; $('#md').value = '';
    fotos.push(...novos.filter(f => f.type.startsWith('image/')));
    const v = novos.find(f => f.type.startsWith('video/'));
    if (v && v.size > 50e6) toast('O vídeo passa de 50 MB. Escolha um menor.'); else if (v) video = v;
    mostrar();
  };
  $('#f').onsubmit = async e => {
    e.preventDefault();
    const preco = Number($('#pr').value.replace(/\D/g, ''));
    if (!preco) return $('#er').textContent = 'Informe o preço só com números.';
    const ok = $('#ok'); ok.disabled = true;
    const subir = async f => {
      const path = `${me.id}/${crypto.randomUUID()}.${(f.name.split('.').pop() || 'bin').toLowerCase()}`;
      const {error} = await sb.storage.from('midia').upload(path, f, {contentType: f.type});
      if (error) throw error; return path;
    };
    try {
      const caminhos = [];
      for (const [n, f] of fotos.entries()) { ok.textContent = `Enviando foto ${n + 1} de ${fotos.length}…`; caminhos.push(await subir(f)); }
      let vid = null;
      if (video) { ok.textContent = 'Enviando vídeo…'; vid = await subir(video); }
      const int = v => v === '' ? null : Number(v);
      const {data, error} = await sb.from('imoveis').insert({titulo: $('#ti').value.trim(), tipo: $('#tp').value, preco, cidade: $('#ci').value.trim(), uf: $('#uf').value,
        bairro: $('#ba').value.trim() || null, quartos: int($('#qt').value), area: int($('#ar').value), descricao: $('#de').value.trim() || null, fotos: caminhos, video: vid}).select('id').single();
      if (error) throw error;
      toast('Imóvel publicado!'); location.hash = '#imovel/' + data.id;
    } catch (err) { ok.disabled = false; ok.textContent = 'Publicar no feed'; $('#er').textContent = 'Erro: ' + err.message; }
  };
}

// ---------- agendar fotos: construtora agenda, marketing fotografa e envia, construtora aprova ----------
const dataBR = d => d.split('-').reverse().join('/');
const hojeSP = () => new Date().toLocaleDateString('en-CA', {timeZone: 'America/Sao_Paulo'});
const rpc = async (f, args) => { const {data, error} = await sb.rpc(f, args); if (error) throw new Error(error.message); return data; };
const SITUACAO = {solicitado: 'Procurando fotógrafo', confirmado: 'Visita confirmada', entregue: 'Fotos prontas para você aprovar',
  ajuste: 'Ajuste pedido', publicado: 'Publicado no feed', cancelado: 'Cancelado'};
const acaoVisita = (b, fazer, ok) => b.onclick = async () => {
  b.disabled = true;
  try { await fazer(); toast(ok); telaAgendar(); } catch (err) { toast(err.message); b.disabled = false; }
};

async function telaAgendar() {
  if (me.papel === 'marketing') return telaVisitas();
  if (me.papel !== 'construtora') return shell('<p>Agendamento é para construtoras.</p>', 'feed');
  const mes = hojeSP().slice(0, 7);
  const ags = (await sb.from('agendamentos').select('*').order('data', {ascending: false})).data ?? [];
  // saldo conta na data da visita; cancelar com menos de 24h também consome
  const usados = ags.filter(a => a.data.startsWith(mes) && (a.status !== 'cancelado' || a.cancelado_tarde)).length;
  const amanha = new Date(Date.now() + 864e5).toLocaleDateString('en-CA', {timeZone: 'America/Sao_Paulo'});
  shell(`<h2>Agendar fotos e vídeo</h2>
    <div class="card"><b>Plano Essencial</b><p class="mut" style="margin:4px 0 0">${Math.min(usados, 3)} de 3 imóveis usados neste mês${usados >= 3 ? '. Novos agendamentos deste mês entram como extra (R$ 149).' : '.'}</p></div>
    <h3 style="margin-top:24px">Seus agendamentos</h3><div id="ags" class="list">${ags.length ? ags.map(itemVisita).join('') : '<p class="mut">Nenhum ainda.</p>'}</div>
    <h3 style="margin-top:24px">Nova visita</h3>
    <form id="f"><p class="mut">O imóvel fica em rascunho e entra no feed quando você aprovar as fotos.</p>
    <label for="ti">Título do anúncio</label><input id="ti" required minlength="3" maxlength="120" placeholder="Casa 3 quartos com quintal">
    <div class="row"><div><label for="tp">Tipo</label><select id="tp">${TIPOS.map(t => `<option>${t}</option>`).join('')}</select></div>
    <div><label for="pr">Preço (R$)</label><input id="pr" required inputmode="numeric" placeholder="450000"></div></div>
    <label for="en">Endereço do imóvel</label><input id="en" required minlength="5" maxlength="200" placeholder="Rua, número">
    <div class="row"><div><label for="ba">Bairro</label><input id="ba" maxlength="80"></div><div><label for="ci">Cidade</label><input id="ci" required value="${esc(me.cidade)}"></div></div>
    <div class="row"><div><label for="uf">Estado</label><select id="uf">${UFS.map(u => `<option ${u === me.uf ? 'selected' : ''}>${u}</option>`).join('')}</select></div><div><label for="dt">Data da visita</label><input id="dt" type="date" required min="${amanha}"></div></div>
    <div class="row"><div><label for="qt">Quartos</label><input id="qt" type="number" min="0" inputmode="numeric"></div><div><label for="ar">Área (m²)</label><input id="ar" type="number" min="0" inputmode="numeric"></div></div>
    <label for="de">Descrição</label><textarea id="de" maxlength="5000"></textarea>
    <label for="pe">Período</label><select id="pe"><option>Manhã (8h–12h)</option><option>Tarde (13h–17h)</option></select>
    <label for="pc">Pacote</label><select id="pc"><option>Só fotos (até 2h)</option><option>Fotos + vídeo (+ R$ 300, até 3h)</option><option>Fotos + drone (+ R$ 200, até 3h)</option><option>Fotos + vídeo + drone (+ R$ 500, até 3h)</option></select>
    <div class="note">Entrega: fotos em 3 dias úteis, vídeo em 5. Você aprova ou pede 1 ajuste grátis; sem resposta em 7 dias, o imóvel é publicado sozinho. Cancelar com menos de 24h consome o saldo. Extras ainda não são cobrados.</div>
    <p id="er" class="err"></p><button id="ok" class="full">Agendar visita</button></form>
    ${me.admin ? '<div id="eqv"></div>' : ''}`, 'agendar');
  ags.forEach(a => {
    const el = $(`[data-ag="${a.id}"]`); if (!el) return;
    const q = k => el.querySelector(`[data-x="${k}"]`);
    if (q('cancelar')) q('cancelar').onclick = async () => {
      const tarde = new Date(`${a.data}T08:00:00-03:00`) - Date.now() < 864e5;
      if (!confirm(tarde ? 'Falta menos de 24h para a visita: cancelar agora consome o saldo do mês. Cancelar mesmo?' : 'Cancelar esta visita?')) return;
      acaoVisita(q('cancelar'), () => rpc('cancelar_visita', {p_id: a.id}), 'Visita cancelada').call();
    };
    if (q('aprovar')) acaoVisita(q('aprovar'), () => rpc('aprovar_visita', {p_id: a.id}), 'Imóvel publicado no feed!');
    if (q('ajuste')) el.querySelector('form').onsubmit = e => {
      e.preventDefault();
      acaoVisita(q('ajuste'), () => rpc('pedir_ajuste', {p_id: a.id, p_obs: el.querySelector('textarea').value}), 'Ajuste pedido').call();
    };
  });
  $('#f').onsubmit = async e => {
    e.preventDefault();
    const preco = Number($('#pr').value.replace(/\D/g, ''));
    if (!preco) return $('#er').textContent = 'Informe o preço só com números.';
    $('#ok').disabled = true;
    try {
      await rpc('agendar_visita', {p: {titulo: $('#ti').value, tipo: $('#tp').value, preco, endereco: $('#en').value, bairro: $('#ba').value, cidade: $('#ci').value,
        uf: $('#uf').value, data: $('#dt').value, quartos: $('#qt').value, area: $('#ar').value, descricao: $('#de').value, periodo: $('#pe').value, pacote: $('#pc').value}});
      toast('Visita agendada!'); telaAgendar();
    } catch (err) { $('#ok').disabled = false; $('#er').textContent = err.message; }
  };
  // a equipe também pode fotografar (começo com um fotógrafo só)
  if (me.admin) painelVisitas($('#eqv'), '<h3 style="margin-top:32px">Equipe: visitas para fotografar</h3>');
}

function itemVisita(a) {
  const limite = a.entregue_em && new Date(new Date(a.entregue_em).getTime() + 7 * 864e5).toLocaleDateString('pt-BR');
  return `<div class="item" data-ag="${esc(a.id)}" style="flex-wrap:wrap"><div style="flex:1;min-width:200px"><b>${esc(dataBR(a.data))} · ${esc(a.periodo)}</b>
    <div class="mut">${esc(a.endereco)} · ${esc(a.pacote)}${a.extra ? ' · extra' : ''}</div>
    <div>${esc(SITUACAO[a.status] || a.status)}${a.status === 'entregue' ? ` (publica sozinho em ${limite})` : ''}${a.cancelado_tarde ? ' (consumiu o saldo)' : ''}</div>
    ${a.status === 'ajuste' && a.ajuste_obs ? `<div class="mut">Você pediu: ${esc(a.ajuste_obs)}</div>` : ''}</div>
    <div class="acoes" style="width:100%;padding:8px 0 0">${a.imovel ? `<a class="btn sec" href="#imovel/${esc(a.imovel)}">${a.status === 'entregue' ? 'Ver fotos' : 'Ver imóvel'}</a>` : ''}
    ${['solicitado', 'confirmado'].includes(a.status) ? '<button class="ghost" data-x="cancelar">Cancelar</button>' : ''}
    ${a.status === 'entregue' ? '<button data-x="aprovar">Aprovar e publicar</button>' : ''}</div>
    ${a.status === 'entregue' && !a.ajuste_usado ? `<form style="width:100%"><label for="aj-${esc(a.id)}">Algo para refazer? (1 ajuste grátis)</label><textarea id="aj-${esc(a.id)}" required maxlength="500" placeholder="Ex.: faltou foto da cozinha"></textarea><button class="sec" data-x="ajuste">Pedir ajuste</button></form>` : ''}</div>`;
}

// ---------- marketing: visitas para aceitar, fotografar e entregar ----------
function telaVisitas() {
  shell('<h2>Visitas</h2><p class="mut">Aceite as visitas que as construtoras agendaram, fotografe e envie as fotos por aqui.</p><div id="vs"></div>', 'agendar');
  painelVisitas($('#vs'), '');
}
async function painelVisitas(el, titulo) {
  el.innerHTML = titulo + '<div class="list"><p class="mut">Carregando…</p></div>';
  let vs;
  try { vs = await rpc('visitas_marketing'); } catch (err) { return el.querySelector('.list').innerHTML = `<p class="err">${esc(err.message)}</p>`; }
  const ST = {solicitado: 'Disponível', confirmado: 'Sua visita', ajuste: 'Ajuste pedido', entregue: 'Esperando a construtora aprovar', publicado: 'Publicado'};
  el.querySelector('.list').innerHTML = vs.map(v => `<div class="item" data-v="${esc(v.id)}" style="flex-wrap:wrap"><div style="flex:1;min-width:200px">
    <b>${esc(dataBR(v.data))} · ${esc(v.periodo)}</b><div>${esc(v.titulo || '')}</div>
    <div class="mut">${esc(v.endereco)}, ${esc(v.cidade)} · ${esc(v.pacote)}</div>
    <div class="mut">${esc(v.construtora)}${v.minha ? ` · <a href="https://wa.me/55${esc(String(v.telefone).replace(/\D/g, ''))}" target="_blank" rel="noopener">WhatsApp ${esc(v.telefone)}</a>` : ''}</div>
    <div>${esc(ST[v.status] || v.status)}</div>${v.status === 'ajuste' && v.ajuste_obs ? `<div class="note">A construtora pediu: ${esc(v.ajuste_obs)}</div>` : ''}</div>
    ${v.status === 'solicitado' ? '<button data-x="aceitar">Aceitar visita</button>' : ''}
    ${['confirmado', 'ajuste'].includes(v.minha && v.status) ? `<form style="width:100%"><label class="pick" for="up-${esc(v.id)}">${svg('foto')}Escolher fotos e vídeo<input id="up-${esc(v.id)}" type="file" accept="image/*,video/*" multiple></label>
      <p class="mut" data-x="qtd"></p><button data-x="enviar" class="full">Enviar para a construtora</button></form>` : ''}</div>`).join('') || '<p class="mut">Nenhuma visita por enquanto.</p>';
  vs.forEach(v => {
    const it = el.querySelector(`[data-v="${v.id}"]`), q = k => it.querySelector(`[data-x="${k}"]`);
    if (q('aceitar')) q('aceitar').onclick = async () => {
      q('aceitar').disabled = true;
      try { await rpc('aceitar_visita', {p_id: v.id}); toast('Visita aceita'); } catch (err) { toast(err.message); }
      painelVisitas(el, titulo);
    };
    const form = it.querySelector('form'); if (!form) return;
    const inp = form.querySelector('input');
    inp.onchange = () => q('qtd').textContent = `${[...inp.files].filter(f => f.type.startsWith('image/')).length} fotos${[...inp.files].some(f => f.type.startsWith('video/')) ? ' e 1 vídeo' : ''} escolhidos`;
    form.onsubmit = async e => {
      e.preventDefault();
      const fs = [...inp.files], fotos = fs.filter(f => f.type.startsWith('image/')), video = fs.find(f => f.type.startsWith('video/'));
      if (!fotos.length) return toast('Escolha pelo menos uma foto.');
      if (fotos.length > 30) return toast('No máximo 30 fotos.');
      if (video && video.size > 50e6) return toast('O vídeo passa de 50 MB. Escolha um menor.');
      const bt = q('enviar'); bt.disabled = true;
      // pasta da visita, dentro da pasta da construtora (o banco só deixa quem aceitou a visita enviar)
      const subir = async f => {
        const path = `${v.owner}/${v.id}/${crypto.randomUUID()}.${(f.name.split('.').pop() || 'bin').toLowerCase()}`;
        const {error} = await sb.storage.from('midia').upload(path, f, {contentType: f.type});
        if (error) throw error; return path;
      };
      try {
        const caminhos = [];
        for (const [n, f] of fotos.entries()) { bt.textContent = `Enviando foto ${n + 1} de ${fotos.length}…`; caminhos.push(await subir(f)); }
        let vid = null;
        if (video) { bt.textContent = 'Enviando vídeo…'; vid = await subir(video); }
        await rpc('entregar_visita', {p_id: v.id, p_fotos: caminhos, p_video: vid});
        toast('Fotos enviadas para a construtora!'); painelVisitas(el, titulo);
      } catch (err) { bt.disabled = false; bt.textContent = 'Enviar para a construtora'; toast('Não deu para enviar: ' + err.message); }
    };
  });
}

// ---------- perfil ----------
// cabeçalho de perfil (meu ou de uma construtora) com números e grade de imóveis
async function perfilTopo(p, el, acao) {
  const conta = async q => (await q).count ?? 0;
  const ehCons = p.papel === 'construtora';
  const [data, seguidores, seguindo] = await Promise.all([
    ehCons ? sb.from('imoveis').select('id,titulo,preco,fotos,video,vendido').eq('owner', p.id).eq('publicado', true).order('created_at', {ascending: false}).then(r => r.data ?? []) : [],
    conta(sb.from('seguidores').select('*', {count: 'exact', head: true}).eq('seguido', p.id)),
    conta(sb.from('seguidores').select('*', {count: 'exact', head: true}).eq('seguidor', p.id))]);
  await assinar(data);
  const vendidos = data.filter(i => i.vendido).length;
  el.innerHTML = `<div class="ptopo"><div class="av g">${avatar(p)}</div><div style="flex:1"><h2 style="margin:0">${esc(p.nome)}</h2><div class="mut">${PAPEL[p.papel]} · ${esc(p.cidade)}/${esc(p.uf)}</div></div></div>
    ${p.bio ? `<p class="bio">${esc(p.bio)}</p>` : ''}
    <div class="nums">${ehCons ? `<div><b>${data.length - vendidos}</b>à venda</div><div><b>${vendidos}</b>vendidos</div><div><b>${seguidores}</b>seguidores</div>` : `<div><b>${seguindo}</b>seguindo</div>`}</div>
    ${acao}
    ${ehCons ? (data.length ? `<div class="grade">${data.map(i => `<a href="#imovel/${esc(i.id)}" aria-label="${esc(i.titulo)}${i.vendido ? ' (vendido)' : ''}">${i.fotosUrl[0] ? `<img src="${esc(i.fotosUrl[0])}" alt="" loading="lazy">` : ''}<span>${brl(i.preco)}</span>${i.vendido ? '<span class="v">Vendido</span>' : ''}</a>`).join('')}</div>` : '<p class="mut">Nenhum imóvel publicado ainda.</p>') : ''}`;
  ligarSeguir(el);
}
async function telaConstrutora(id) {
  if (id === me.id) return location.hash = '#perfil';
  shell('<div id="pf"><p class="mut">Carregando…</p></div>', 'feed', '<a href="#feed" class="mut">Voltar</a>');
  const [{data: p}] = await Promise.all([sb.from('profiles').select('id,papel,nome,cidade,uf,bio,foto').eq('id', id).maybeSingle(), carregarSegue()]);
  if (!p) return $('#pf').innerHTML = '<p>Perfil não encontrado.</p>';
  await perfilTopo(p, $('#pf'), `<div class="acoes">${botaoSeguir(p.id).replace('class="seguir', 'class="seguir grande')}</div>`);
}
async function telaPerfil() {
  const [cicloP] = me.plano.split('-').slice(-1);
  shell(`<div id="pf"><p class="mut">Carregando…</p></div>
    <div class="card" style="margin-top:16px"><b>${PLANOS[me.papel].nome}${me.papel === 'marketing' ? '' : ` · ${cicloP === 'anual' ? 'anual' : 'mensal'}`}</b><div class="mut">${me.papel === 'corretor' ? 'CRECI' : me.papel === 'marketing' ? 'Documento' : 'CNPJ'} ${esc(me.documento)} · WhatsApp ${esc(me.telefone)}</div><div class="mut">Status: ${esc(me.status)}</div></div>
    <div id="eq"></div><button id="sair" class="sec full" style="margin-top:16px">Sair</button>`, 'perfil');
  $('#sair').onclick = async () => { await sb.auth.signOut(); me = null; segue = null; location.hash = ''; rota(); };
  if (me.admin) { painelEquipe($('#eq')); demoBotoes($('#eq')); }
  await carregarSegue();
  await perfilTopo(me, $('#pf'), `<div class="acoes"><a class="btn sec" href="#editar">Editar perfil</a>${me.papel === 'construtora' ? '<a class="btn" href="#publicar">Publicar imóvel</a>' : ''}</div>`);
}

// ---------- editar perfil ----------
// reduz a foto (padrão 512 px) (JPEG), para subir rápido e caber no limite de 2 MB
const reduzir = (f, max = 512) => new Promise((ok, erro) => {
  const img = new Image(); img.onerror = () => erro(new Error('Não consegui abrir essa imagem.'));
  img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
    c.width = img.width * k; c.height = img.height * k; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    c.toBlob(b => b ? ok(b) : erro(new Error('Não consegui ler essa imagem.')), 'image/jpeg', 0.85); URL.revokeObjectURL(img.src); };
  img.src = URL.createObjectURL(f);
});
function telaEditar() {
  let nova = null;
  shell(`<h2>Editar perfil</h2><form id="f">
    <div class="ptopo"><div class="av g" id="av">${avatar(me)}</div><label class="btn sec" for="ft" style="margin:0">Trocar foto<input id="ft" type="file" accept="image/jpeg,image/png,image/webp" style="position:absolute;width:1px;height:1px;opacity:0"></label></div>
    <label for="nm">${me.papel === 'corretor' ? 'Nome' : 'Nome da empresa'}</label><input id="nm" required minlength="2" maxlength="120" value="${esc(me.nome)}">
    <label for="bi">Sobre${me.papel === 'construtora' ? ' a construtora' : ' você'}</label><textarea id="bi" maxlength="300" placeholder="${me.papel === 'construtora' ? 'Ex.: Construímos casas de alto padrão em Curitiba e região desde 2010.' : 'Ex.: Corretor há 8 anos, especialista em imóveis na região sul.'}">${esc(me.bio)}</textarea><div class="mut" id="cb"></div>
    <label for="tl">WhatsApp</label><input id="tl" required type="tel" value="${esc(me.telefone)}">
    <div class="row"><div><label for="ci">Cidade</label><input id="ci" required minlength="2" maxlength="80" value="${esc(me.cidade)}"></div><div><label for="uf">Estado</label><select id="uf">${UFS.map(u => `<option ${u === me.uf ? 'selected' : ''}>${u}</option>`).join('')}</select></div></div>
    <p id="er" class="err"></p><div class="row" style="margin-top:12px"><a class="btn sec" href="#perfil">Cancelar</a><button id="ok">Salvar</button></div></form>`, 'perfil');
  const conta = () => $('#cb').textContent = `${$('#bi').value.length} de 300`; conta(); $('#bi').oninput = conta;
  $('#ft').onchange = async () => {
    const f = $('#ft').files[0]; if (!f) return;
    try { nova = await reduzir(f); $('#av').innerHTML = `<img src="${URL.createObjectURL(nova)}" alt="">`; $('#er').textContent = ''; }
    catch (err) { $('#er').textContent = err.message; }
  };
  $('#f').onsubmit = async e => {
    e.preventDefault();
    if ($('#tl').value.replace(/\D/g, '').length < 10) return $('#er').textContent = 'WhatsApp com DDD, por favor.';
    const ok = $('#ok'); ok.disabled = true; ok.textContent = 'Salvando…';
    try {
      const dados = {nome: $('#nm').value.trim(), bio: $('#bi').value.trim() || null, telefone: $('#tl').value.trim(), cidade: $('#ci').value.trim(), uf: $('#uf').value};
      if (nova) {
        dados.foto = `${me.id}/${Date.now()}.jpg`;
        const {error} = await sb.storage.from('avatares').upload(dados.foto, nova, {contentType: 'image/jpeg'});
        if (error) throw error;
      }
      const {error} = await sb.from('profiles').update(dados).eq('id', me.id);
      if (error) throw error;
      // só apaga a foto antiga depois que a nova ficou salva no perfil
      if (nova && me.foto) await sb.storage.from('avatares').remove([me.foto]);
      Object.assign(me, dados); toast('Perfil salvo'); location.hash = '#perfil';
    } catch (err) { ok.disabled = false; ok.textContent = 'Salvar'; $('#er').textContent = 'Não deu para salvar: ' + err.message; }
  };
}

// ---------- conta ainda não liberada ----------
function telaStatus() {
  const T = {
    pagamento: ['Falta o pagamento', 'Assim que o pagamento for confirmado, sua conta é liberada.'],
    analise: me.papel === 'marketing' ? ['Cadastro em análise', 'Recebemos seu cadastro de parceiro de marketing. Nossa equipe confere seus dados e libera sua conta.']
      : ['CRECI em análise', 'Pagamento recebido! Nossa equipe confere seu CRECI em até 24h e libera sua conta.'],
    bloqueado: ['Pagamento em atraso', 'Sua conta foi pausada. Pague a fatura em aberto para voltar a usar.'],
    recusado: ['Cadastro recusado', me.papel === 'marketing' ? 'Não conseguimos aprovar seu cadastro. Fale com a gente se achar que houve engano.' : 'Não conseguimos confirmar seu CRECI. O valor pago foi devolvido. Fale com a gente se achar que houve engano.']
  }[me.status] || ['Conta indisponível', ''];
  shell(`<h2>${T[0]}</h2><p>${T[1]}</p>
    ${me.pagamento_url ? `<a class="btn full" href="${esc(me.pagamento_url)}">Abrir pagamento</a>` : ''}
    ${['pagamento','bloqueado'].includes(me.status) ? '<button id="jp" class="sec full" style="margin-top:10px">Já paguei, verificar</button><p id="er" class="err"></p>' : ''}
    <button id="sair" class="ghost full" style="margin-top:10px">Sair</button>`, 'perfil');
  $('#sair').onclick = async () => { await sb.auth.signOut(); me = null; location.hash = ''; rota(); };
  if ($('#jp')) $('#jp').onclick = async () => {
    $('#jp').disabled = true;
    try { await fn({acao: 'verificar'}); await rota(); if (me?.status === 'pagamento') toast('Ainda não recebemos. Pix leva alguns segundos; cartão pode levar alguns minutos.'); }
    catch (err) { $('#er').textContent = err.message; $('#jp').disabled = false; }
  };
}

// ---------- equipe: imóveis fictícios para ver o feed (função demo-imoveis) ----------
function demoBotoes(el) {
  const d = document.createElement('div'); d.className = 'card'; d.style.marginTop = '16px';
  d.innerHTML = '<b>Imóveis de teste</b><p class="mut">Cria 5 imóveis fictícios com fotos reais na sua conta, para ver como fica o feed.</p><div class="row"><button class="sec" data-d="apagar">Apagar</button><button data-d="criar">Criar</button></div>';
  el.before(d);
  d.querySelectorAll('[data-d]').forEach(b => b.onclick = async () => {
    b.disabled = true; b.textContent = 'Aguarde…';
    const {data, error} = await sb.functions.invoke('demo-imoveis', {body: {acao: b.dataset.d}});
    toast(error ? 'Não deu certo. Tente de novo.' : data.criados ? `${data.criados.length} imóveis criados${data.falhas.length ? ` (${data.falhas.length} problemas)` : ''}` : `${data.apagados} imóveis apagados`);
    telaPerfil();
  });
}

// ---------- equipe: conferir CRECI ----------
async function painelEquipe(el) {
  el.innerHTML = '<h3 style="margin-top:24px">Equipe: cadastros para conferir</h3><div class="list"><p class="mut">Carregando…</p></div>';
  let lista = [];
  try { lista = (await fn({acao: 'equipe_listar'})).pendentes; } catch (err) { return el.querySelector('.list').innerHTML = `<p class="err">${esc(err.message)}</p>`; }
  el.querySelector('.list').innerHTML = lista.map(p => `<div class="card"><b>${esc(p.nome)}</b><div class="mut">${p.papel === 'marketing' ? 'Marketing · CNPJ/CPF' : 'CRECI'} ${esc(p.documento)} · ${esc(p.cidade)}/${esc(p.uf)} · ${esc(p.telefone)}</div>
    <div class="row" style="margin-top:10px"><button class="red" data-r="${esc(p.id)}">${p.papel === 'marketing' ? 'Recusar' : 'Recusar e devolver'}</button><button data-a="${esc(p.id)}">Aprovar</button></div></div>`).join('') || '<p class="mut">Nenhum cadastro esperando.</p>';
  el.querySelectorAll('[data-a],[data-r]').forEach(b => b.onclick = async () => {
    const aprovar = !!b.dataset.a;
    if (!confirm(aprovar ? 'Aprovar este cadastro?' : 'Recusar este cadastro? Se houve pagamento, ele é devolvido.')) return;
    b.disabled = true;
    try { await fn({acao: aprovar ? 'equipe_aprovar' : 'equipe_recusar', id: b.dataset.a || b.dataset.r}); toast(aprovar ? 'Aprovado' : 'Recusado'); painelEquipe(el); }
    catch (err) { toast(err.message); b.disabled = false; }
  });
}

// ---------- rotas ----------
async function carregarPerfil() {
  const {data: {session}} = await sb.auth.getSession();
  const p = session && (await sb.rpc('meu_perfil')).data;
  if (p?.id !== me?.id) segue = null;
  me = p?.id ? p : null;
  return session;
}
async function rota() {
  const qs = new URLSearchParams(location.search);
  if (qs.get('i')) return telaPublica(qs.get('i'), qs.get('c'));
  const session = await carregarPerfil();
  if (!session) return telaEntrar();
  if (!me) { cad.passo = cad.papel ? 3 : 1; cad.em = session.user.email; telaEntrar('criar'); return; } // conta sem perfil (ex.: confirmou o e-mail depois)
  if (me.status !== 'ativo' && !me.admin) return telaStatus();
  const [r, id] = location.hash.slice(1).split('/');
  ({imovel: () => telaImovel(id), construtora: () => telaConstrutora(id), editar: telaEditar, publicar: telaPublicar, agendar: telaAgendar, perfil: telaPerfil}[r] || telaFeed)();
  scrollTo(0, 0);
}
addEventListener('hashchange', rota);
rota();
}
