// compras-effi: el módulo de compras del panel habla con Effi por aquí. La API key nunca sale de esta función.
//
// POST /functions/v1/compras-effi   (Authorization: Bearer <sesión de quien tiene el módulo Compras>)
//   { accion: "consultar", recurso, filtros?, pagina?, por_pagina?, agrupar_por?, limite? }
//       → { ok, data, paginacion, resumen } (la respuesta de Effi).
//   { accion: "crear_orden_c", datos }   → crea la orden de compra en Effi → { ok, data }.
//
// Llave: la de escritura de la cuenta (la misma que se guarda en Nómina → "Llave de Effi", usuario que puede crear)
// y, para consultar, si no hay, la llave de la cuenta.

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON_ENV = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const EFFI_API = 'https://effi.com.co/api';
const RECURSOS = new Set(['articulo', 'proveedor', 'orden_c', 'factura_v', 'remision_v', 'factura_c', 'remision_c', 'marca_articulo']);

type Json = Record<string, any>;
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, apikey, authorization, x-client-info',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

function mensajeEffi(status: number, j: Json, que: string) {
  const m = String(j?.mensaje ?? j?.message ?? j?.error ?? '').slice(0, 300);
  if (status === 401) return 'Effi no aceptó la llave. Revísala en Nómina → Datos y llave de Effi.';
  if (status === 403) return `La llave de Effi no tiene permiso para ${que}. ${m}`.trim();
  return m || `Effi respondió con error ${status} al ${que}.`;
}

async function effiFetch(key: string, url: string, init: RequestInit = {}) {
  for (let intento = 0; ; intento++) {
    const res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${key}`, Accept: 'application/json', ...(init.headers ?? {}) } });
    if (res.status === 429 && intento < 4) { await sleep(Math.min(Number(res.headers.get('retry-after') || 4), 20) * 1000); continue; }
    if (res.status >= 500 && intento < 2 && (init.method ?? 'GET') === 'GET') { await sleep(1500); continue; }
    const t = await res.text();
    let j: Json;
    try { j = JSON.parse(t); } catch { j = { mensaje: t.slice(0, 300) }; }
    return { status: res.status, j };
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json(405, { ok: false, mensaje: 'Solo POST' });
  try {
    const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
    const ANON_KEY = req.headers.get('apikey') || ANON_ENV;
    const puede = token ? await rpc('app_puede_compras', {}, token, ANON_KEY).catch(() => false) : false;
    if (puede !== true) return json(403, { ok: false, mensaje: 'No tienes acceso al módulo de compras.' });

    const b: Json = await req.json().catch(() => ({}));
    const cuentas: { slug: string; api_key: string }[] = await rpc('effi_get_api_keys', {});
    const cuenta = cuentas.find((c) => c.slug === String(b.cuenta ?? '')) ?? cuentas[0];
    if (!cuenta) return json(200, { ok: false, mensaje: 'No hay ninguna cuenta de Effi conectada en el panel.' });
    const llaveEscritura: string | null = await rpc('nomina_get_api_key', { p_slug: cuenta.slug });

    if (b.accion === 'consultar') {
      const recurso = String(b.recurso ?? '');
      if (!RECURSOS.has(recurso)) return json(400, { ok: false, mensaje: 'Recurso no permitido.' });
      const params = new URLSearchParams();
      if (b.agrupar_por) {
        params.set('agrupar_por', String(b.agrupar_por));
        if (b.limite) params.set('limite', String(Math.min(1000, Math.max(1, Number(b.limite) || 500))));
      } else {
        params.set('pagina', String(Math.max(1, Number(b.pagina) || 1)));
        params.set('por_pagina', String(Math.min(100, Math.max(1, Number(b.por_pagina) || 100))));
      }
      for (const [k, v] of Object.entries(b.filtros ?? {})) if (v != null && v !== '') params.set(k, String(v));
      const { status, j } = await effiFetch(llaveEscritura || cuenta.api_key, `${EFFI_API}/${recurso}?${params}`);
      if (status >= 400) return json(200, { ok: false, status, mensaje: mensajeEffi(status, j, `consultar ${recurso}`) });
      return json(200, { ok: true, data: Array.isArray(j.data) ? j.data : [], paginacion: j.paginacion ?? null, resumen: j.resumen ?? null });
    }

    if (b.accion === 'crear_orden_c') {
      if (!llaveEscritura) return json(200, { ok: false, mensaje: 'Falta la llave de Effi con permiso de crear. La dueña la guarda en Nómina → Datos y llave de Effi.' });
      const d: Json = b.datos ?? {};
      if (!/^[\w.:-]{8,36}$/.test(String(d.idempotency_key ?? ''))) return json(400, { ok: false, mensaje: 'Falta el identificador de la orden.' });
      if (!Array.isArray(d.articulo) || !d.articulo.length || d.articulo.length > 1000) return json(400, { ok: false, mensaje: 'La orden no tiene productos.' });
      const { status, j } = await effiFetch(llaveEscritura, `${EFFI_API}/orden_c`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(d),
      });
      const data = j?.data && typeof j.data === 'object' && !Array.isArray(j.data) ? j.data : null;
      if (status === 409 && data?.id_transaccion) return json(200, { ok: true, data, repetida: true });
      if (status >= 400) return json(200, { ok: false, status, mensaje: mensajeEffi(status, j, 'crear la orden de compra') });
      return json(200, { ok: true, data: data ?? j });
    }

    return json(400, { ok: false, mensaje: 'Acción no válida.' });
  } catch (e) {
    console.error('compras-effi', e);
    return json(500, { ok: false, mensaje: String(e instanceof Error ? e.message : e).slice(0, 300) });
  }
});
