// Página pública do imóvel (cliente sem conta): devolve o imóvel, o contato do corretor
// e links temporários (1h) das fotos/vídeo. A pasta de mídia é privada.
import { createClient } from 'npm:@supabase/supabase-js@2.119.2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const nada = () => Response.json(null, { status: 404, headers: cors });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return nada();
  try {
    const { id, corretor } = await req.json();
    if (!uuid.test(id) || !uuid.test(corretor)) return nada();
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: i } = await sb.rpc('imovel_publico', { p_id: id, p_corretor: corretor });
    if (!i) return nada();
    const paths = [...i.fotos, i.video].filter(Boolean);
    const { data: urls } = paths.length ? await sb.storage.from('midia').createSignedUrls(paths, 3600) : { data: [] };
    const m = Object.fromEntries((urls ?? []).map((u: { path: string; signedUrl: string }) => [u.path, u.signedUrl]));
    i.fotos = i.fotos.map((f: string) => m[f]).filter(Boolean);
    i.video = i.video ? m[i.video] ?? null : null;
    return Response.json(i, { headers: cors });
  } catch {
    return nada();
  }
});
