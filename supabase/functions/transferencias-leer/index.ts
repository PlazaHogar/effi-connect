// transferencias-leer: lee la foto de un comprobante de transferencia con Claude y devuelve valor, fecha, hora, banco
// y número de comprobante. La usa el módulo de transferencias del panel. La API key de Anthropic nunca sale de aquí
// (es la misma que se activa en Nómina → Datos y llave → Lectura automática).
//
// POST /functions/v1/transferencias-leer   (Authorization: Bearer <sesión de quien tiene el módulo Transferencias>)
//   { imagen: { media_type: "image/jpeg" | ..., data: <base64> } }   → { ok: true, json: {...} }

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON_ENV = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const MODELO = 'claude-sonnet-5-5';
const TIPOS = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const PROMPT = `Esta imagen debería ser el comprobante de una transferencia o consignación bancaria en Colombia (Bancolombia, Nequi, Daviplata, Davivienda, PSE, etc.), enviado por un cliente como prueba de pago. Hoy es {HOY} (hora de Colombia).
Responde SOLO con un objeto JSON, sin texto alrededor, con estas claves:
{"es_comprobante": true|false, "legible": true|false, "valor": número en pesos sin puntos ni signos (ej. 1250000), "fecha": "AAAA-MM-DD", "hora": "HH:MM" en 24 horas o null, "banco": "banco o app de origen", "referencia": "número de comprobante, aprobación o referencia tal como aparece" o null, "cuenta_destino": "cuenta o últimos dígitos de destino" o null, "titular_origen": "quién envía" o null, "estado_transaccion": "exitosa|pendiente|rechazada|desconocido", "observacion": "algo raro: montos tachados, imagen editada, fecha distinta, comprobante incompleto" o null}
Reglas: el valor es el monto transferido (no el saldo ni el costo). En Colombia el punto separa miles y la coma los decimales. Si la hora dice a. m./p. m. conviértela a 24 horas. Si un dato no se ve, pon null; no inventes.`;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, apikey, authorization, x-client-info',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

async function rpc(fn: string, body: unknown, token = SERVICE_KEY, apikey = SERVICE_KEY) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${fn} HTTP ${res.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

// Saca el primer objeto JSON de la respuesta (por si viene con texto o con ```json alrededor).
function extraerJson(t: string) {
  const limpio = t.replace(/```(?:json)?/gi, '').trim();
  try { return JSON.parse(limpio); } catch { /* sigue */ }
  const i = limpio.indexOf('{'), j = limpio.lastIndexOf('}');
  if (i >= 0 && j > i) return JSON.parse(limpio.slice(i, j + 1));
  throw new Error('La respuesta no trae JSON.');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json(405, { ok: false, mensaje: 'Solo POST' });
  try {
    const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
    const ANON_KEY = req.headers.get('apikey') || ANON_ENV;
    const puede = token ? await rpc('app_puede_transferencias', {}, token, ANON_KEY).catch(() => false) : false;
    if (puede !== true) return json(403, { ok: false, mensaje: 'No tienes acceso al módulo de transferencias.' });

    const llave: string | null = await rpc('nomina_get_ia_key', {});
    if (!llave) return json(200, { ok: false, mensaje: 'Falta activar la lectura automática: la dueña pega la llave de Anthropic en Nómina → Datos y llave.' });

    const b = await req.json().catch(() => ({}));
    const img = b.imagen ?? {};
    if (!TIPOS.has(String(img.media_type)) || typeof img.data !== 'string' || img.data.length > 7_000_000) {
      return json(400, { ok: false, mensaje: 'Falta la foto del comprobante (JPG, PNG o WEBP).' });
    }
    const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Bogota' });
    const content = [
      { type: 'image', source: { type: 'base64', media_type: img.media_type, data: img.data } },
      { type: 'text', text: PROMPT.replace('{HOY}', hoy) },
    ];
    for (let intento = 0; ; intento++) {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': llave, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model: MODELO, max_tokens: 1500, messages: [{ role: 'user', content }] }),
      });
      if ((res.status === 429 || res.status === 529 || res.status >= 500) && intento < 2) { await new Promise((r) => setTimeout(r, 3000 * (intento + 1))); continue; }
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        const m = j?.error?.message ?? `error ${res.status}`;
        const msg = res.status === 401 ? 'Anthropic no aceptó la llave. Revísala en Nómina → Datos y llave.'
          : /credit|billing|balance/i.test(m) ? 'La cuenta de Anthropic no tiene saldo. Recárgala en console.anthropic.com.'
          : `Claude no pudo leer el archivo: ${m}`;
        return json(200, { ok: false, mensaje: msg });
      }
      const texto = (j.content ?? []).filter((c: { type: string }) => c.type === 'text').map((c: { text: string }) => c.text).join('');
      return json(200, { ok: true, json: extraerJson(texto) });
    }
  } catch (e) {
    console.error('transferencias-leer', e);
    return json(500, { ok: false, mensaje: String(e instanceof Error ? e.message : e).slice(0, 300) });
  }
});
