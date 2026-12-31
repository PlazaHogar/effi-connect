// nomina-effi: el módulo de nómina del panel habla con Effi por aquí. La API key nunca sale de esta función.
//
// POST /functions/v1/nomina-effi   (Authorization: Bearer <sesión de quien tiene el módulo Nómina>)
//   { accion: "consultar", recurso: "nomina" | "empleado" | "t_concepto_nomina", filtros?, pagina?, por_pagina? }
//       → la respuesta de Effi tal cual ({ data, paginacion }).
//   { accion: "crear_conceptos", conceptos: [{ empleado, t_concepto, t_calculo?, detalle?, fecha_inicio?, fecha_fin?, cantidad, valor_unitario? }] }
//       → programa los conceptos en Effi (quedan en estado Pendiente). Solo con la llave de nómina.
//
// Llave: la de nómina de la cuenta (nomina_set_api_key) y, para consultar, si no hay, la llave de la cuenta.
// Cuenta: la indicada en "cuenta" o la primera cuenta activa.

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON_ENV = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const EFFI_API = 'https://effi.com.co/api';
const RECURSOS = new Set(['nomina', 'empleado', 't_concepto_nomina', 'concepto_nomina']);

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
  if (status === 401) return 'Effi no aceptó la llave. Revísala en Nómina → Traer la nómina anterior → Llave de Effi para nómina.';
  if (status === 403) return `La llave de Effi no tiene permiso para ${que}. Usa la llave de un usuario de Effi con ese permiso.`;
  return m || `Effi respondió con error ${status} al ${que}.`;
}

async function effiGet(key: string, recurso: string, params: Record<string, string>) {
  for (let intento = 0; ; intento++) {
    const qs = new URLSearchParams(params);
    const res = await fetch(`${EFFI_API}/${recurso}?${qs}`, { headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' } });
    if (res.status === 429 && intento < 3) { await sleep(Math.min(Number(res.headers.get('retry-after') || 5), 20) * 1000); continue; }
    if (res.status >= 500 && intento < 2) { await sleep(2000); continue; }
    const j = await res.json().catch(() => ({}));
    return { status: res.status, j };
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json(405, { ok: false, mensaje: 'Solo POST' });
  try {
    const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
    const ANON_KEY = req.headers.get('apikey') || ANON_ENV;
    const puede = token ? await rpc('app_puede_nomina', {}, token, ANON_KEY).catch(() => false) : false;
    if (puede !== true) return json(403, { ok: false, mensaje: 'No tienes acceso al módulo de nómina.' });

    const b: Json = await req.json().catch(() => ({}));
    const cuentas: { slug: string; api_key: string }[] = await rpc('effi_get_api_keys', {});
    const cuenta = cuentas.find((c) => c.slug === String(b.cuenta ?? '')) ?? cuentas[0];
    if (!cuenta) return json(400, { ok: false, mensaje: 'No hay ninguna cuenta de Effi conectada en el panel.' });
    const llaveNomina: string | null = await rpc('nomina_get_api_key', { p_slug: cuenta.slug });

    if (b.accion === 'consultar') {
      const recurso = String(b.recurso ?? '');
      if (!RECURSOS.has(recurso)) return json(400, { ok: false, mensaje: 'Recurso no permitido.' });
      const params: Record<string, string> = {
        pagina: String(Math.max(1, Number(b.pagina) || 1)),
        por_pagina: String(Math.min(100, Math.max(1, Number(b.por_pagina) || 100))),
      };
      for (const [k, v] of Object.entries(b.filtros ?? {})) if (v != null && v !== '') params[k] = String(v);
      const llave = llaveNomina || cuenta.api_key;
      const { status, j } = await effiGet(llave, recurso, params);
      if (status >= 400) return json(200, { ok: false, mensaje: mensajeEffi(status, j, `consultar ${recurso}`) + (llaveNomina ? '' : ' (se usó la llave de solo consulta de la cuenta; guarda la llave de nómina)') });
      return json(200, { ok: true, data: Array.isArray(j.data) ? j.data : [], paginacion: j.paginacion ?? null });
    }

    if (b.accion === 'crear_conceptos') {
      if (!llaveNomina) return json(200, { ok: false, mensaje: 'Falta la llave de Effi de nómina. La dueña la guarda en Nómina → Traer la nómina anterior.' });
      const conceptos = Array.isArray(b.conceptos) ? b.conceptos : [];
      if (!conceptos.length || conceptos.length > 1000) return json(400, { ok: false, mensaje: 'El lote debe tener entre 1 y 1.000 conceptos.' });
      const limpio = conceptos.map((c: Json) => {
        const o: Json = { empleado: Number(c.empleado), t_concepto: Number(c.t_concepto), cantidad: Number(c.cantidad) || 1 };
        if (c.t_calculo != null) o.t_calculo = Number(c.t_calculo);
        if (c.valor_unitario != null) o.valor_unitario = Number(c.valor_unitario);
        if (c.detalle) o.detalle = String(c.detalle).slice(0, 255);
        if (/^\d{4}-\d{2}-\d{2}$/.test(String(c.fecha_inicio ?? ''))) o.fecha_inicio = c.fecha_inicio;
        if (/^\d{4}-\d{2}-\d{2}$/.test(String(c.fecha_fin ?? ''))) o.fecha_fin = c.fecha_fin;
        return o;
      });
      if (limpio.some((c: Json) => !c.empleado || !c.t_concepto)) return json(400, { ok: false, mensaje: 'Hay conceptos sin empleado o sin tipo de concepto.' });
      const res = await fetch(`${EFFI_API}/concepto_nomina`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${llaveNomina}`, Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ divisa: 'COP', trm: 1, conceptos: limpio }),
      });
      const t = await res.text();
      let j: Json;
      try { j = JSON.parse(t); } catch { j = { mensaje: t.slice(0, 300) }; }
      if (!res.ok) return json(200, { ok: false, mensaje: mensajeEffi(res.status, j, 'crear conceptos de nómina') });
      return json(200, { ok: true, cantidad: j.cantidad ?? limpio.length, conceptos: Array.isArray(j.conceptos) ? j.conceptos : [] });
    }

    return json(400, { ok: false, mensaje: 'Acción no válida.' });
  } catch (e) {
    console.error('nomina-effi', e);
    return json(500, { ok: false, mensaje: String(e instanceof Error ? e.message : e).slice(0, 300) });
  }
});
