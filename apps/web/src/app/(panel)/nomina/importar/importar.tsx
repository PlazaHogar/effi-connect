"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type Doc = { coleccion: string; id: string; data: Record<string, unknown> };

// Lee el respaldo del módulo de nómina anterior (JSON) y lo sube por partes para no pasar el límite de cada petición.
function leerDocs(texto: string): Doc[] {
  const j = JSON.parse(texto) as unknown;
  const lista = Array.isArray(j) ? j : (j as { docs?: unknown }).docs;
  if (!Array.isArray(lista)) throw new Error("El archivo no es un respaldo de nómina.");
  return lista.filter((d): d is Doc =>
    !!d && typeof d === "object" && typeof (d as Doc).coleccion === "string" && typeof (d as Doc).id === "string" &&
    !!(d as Doc).data && typeof (d as Doc).data === "object");
}

function partes(docs: Doc[], maxBytes = 900_000): Doc[][] {
  const out: Doc[][] = [];
  let actual: Doc[] = [];
  let bytes = 0;
  for (const d of docs) {
    const b = JSON.stringify(d).length;
    if (actual.length && bytes + b > maxBytes) { out.push(actual); actual = []; bytes = 0; }
    actual.push(d); bytes += b;
  }
  if (actual.length) out.push(actual);
  return out;
}

export function ImportarRespaldo() {
  const router = useRouter();
  const [estado, setEstado] = useState<{ tipo: "ok" | "error" | "trabajando"; texto: string } | null>(null);

  async function subir(f: File) {
    setEstado({ tipo: "trabajando", texto: "Leyendo el respaldo…" });
    try {
      const docs = leerDocs(await f.text());
      if (!docs.length) throw new Error("El respaldo no trae documentos.");
      const supabase = createClient();
      let n = 0;
      const ps = partes(docs);
      for (let i = 0; i < ps.length; i++) {
        setEstado({ tipo: "trabajando", texto: `Guardando parte ${i + 1} de ${ps.length}…` });
        const { data, error } = await supabase.rpc("nomina_importar_legado", { p_docs: ps[i] });
        if (error) throw new Error(error.message);
        n += Number(data ?? 0);
      }
      setEstado({ tipo: "ok", texto: `Listo: se guardaron ${n} documentos del módulo anterior.` });
      router.refresh();
    } catch (e) {
      setEstado({ tipo: "error", texto: e instanceof Error ? e.message : "No se pudo leer el respaldo." });
    }
  }

  return (
    <div className="card p-5">
      <label className="block text-sm font-medium">Respaldo del módulo de nómina (archivo .json)</label>
      <input
        type="file" accept="application/json,.json" disabled={estado?.tipo === "trabajando"}
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void subir(f); }}
        className="mt-2 block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-blue file:px-3 file:py-1.5 file:font-semibold file:text-white"
      />
      {estado && (
        <p role="status" className={`mt-3 text-sm ${estado.tipo === "error" ? "text-red" : estado.tipo === "ok" ? "text-green" : "text-muted"}`}>
          {estado.texto}
        </p>
      )}
    </div>
  );
}

type Llave = { slug: string; nombre: string | null; con_llave: boolean };

// La llave de Effi de nómina (usuario que consulta nóminas y crea conceptos). Se pega aquí y se guarda cifrada; no se
// vuelve a mostrar.
export function LlaveNomina({ cuentas }: { cuentas: Llave[] }) {
  const router = useRouter();
  const [slug, setSlug] = useState(cuentas[0]?.slug ?? "");
  const [llave, setLlave] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [trabajando, setTrabajando] = useState(false);

  async function guardar() {
    setTrabajando(true); setMsg(null);
    const { error } = await createClient().rpc("nomina_set_api_key", { p_slug: slug, p_key: llave });
    setTrabajando(false);
    if (error) { setMsg({ ok: false, texto: error.message }); return; }
    setLlave(""); setMsg({ ok: true, texto: "Llave guardada y cifrada." }); router.refresh();
  }
  async function borrar(s: string) {
    setTrabajando(true); setMsg(null);
    const { error } = await createClient().rpc("nomina_borrar_api_key", { p_slug: s });
    setTrabajando(false);
    if (error) { setMsg({ ok: false, texto: error.message }); return; }
    setMsg({ ok: true, texto: "Llave borrada." }); router.refresh();
  }

  if (!cuentas.length) return <p className="text-sm text-muted">Primero conecta una cuenta de Effi en Configuración.</p>;
  return (
    <div>
      <ul className="space-y-1 text-sm">
        {cuentas.map((c) => (
          <li key={c.slug} className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{c.nombre || c.slug}</span>
            <span className={c.con_llave ? "text-green" : "text-muted"}>{c.con_llave ? "● Llave de nómina guardada" : "○ Sin llave de nómina"}</span>
            {c.con_llave && <button type="button" disabled={trabajando} onClick={() => borrar(c.slug)} className="text-xs text-muted underline">Borrar</button>}
          </li>
        ))}
      </ul>
      <div className="mt-3 grid gap-2 sm:grid-cols-[auto_1fr_auto]">
        {cuentas.length > 1 && (
          <select value={slug} onChange={(e) => setSlug(e.target.value)} className="rounded-lg border border-line bg-panel px-2 py-1.5 text-sm">
            {cuentas.map((c) => <option key={c.slug} value={c.slug}>{c.nombre || c.slug}</option>)}
          </select>
        )}
        <input type="password" autoComplete="off" value={llave} onChange={(e) => setLlave(e.target.value)} placeholder="Pega aquí la API key de Effi"
          className="rounded-lg border border-line bg-panel px-3 py-1.5 text-sm" />
        <button type="button" disabled={trabajando || llave.trim().length < 20} onClick={guardar} className="btn-primary px-3 py-1.5 text-sm disabled:opacity-50">Guardar llave</button>
      </div>
      {msg && <p role="status" className={`mt-2 text-sm ${msg.ok ? "text-green" : "text-red"}`}>{msg.texto}</p>}
    </div>
  );
}

// Lectura automática de novedades (Word, imágenes, pantallazos) con Claude: la llave de Anthropic se pega aquí y se
// guarda cifrada.
export function LlaveIa({ activa }: { activa: boolean }) {
  const router = useRouter();
  const [llave, setLlave] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [trabajando, setTrabajando] = useState(false);

  async function correr(fn: "nomina_set_ia_key" | "nomina_borrar_ia_key") {
    setTrabajando(true); setMsg(null);
    const { error } = fn === "nomina_set_ia_key" ? await createClient().rpc(fn, { p_key: llave }) : await createClient().rpc(fn);
    setTrabajando(false);
    if (error) { setMsg({ ok: false, texto: error.message }); return; }
    setLlave(""); setMsg({ ok: true, texto: fn === "nomina_set_ia_key" ? "Lectura automática activada." : "Llave borrada." }); router.refresh();
  }

  return (
    <div>
      <p className={`text-sm ${activa ? "text-green" : "text-muted"}`}>
        {activa ? "● Activa: el módulo lee Word, imágenes y pantallazos de novedades." : "○ Sin activar: por ahora solo se leen las novedades en Excel."}
        {activa && <button type="button" disabled={trabajando} onClick={() => correr("nomina_borrar_ia_key")} className="ml-2 text-xs text-muted underline">Borrar llave</button>}
      </p>
      <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto]">
        <input type="password" autoComplete="off" value={llave} onChange={(e) => setLlave(e.target.value)} placeholder="Pega aquí la API key de Anthropic (empieza por sk-ant-)"
          className="rounded-lg border border-line bg-panel px-3 py-1.5 text-sm" />
        <button type="button" disabled={trabajando || !llave.trim().startsWith("sk-ant-")} onClick={() => correr("nomina_set_ia_key")} className="btn-primary px-3 py-1.5 text-sm disabled:opacity-50">
          {activa ? "Cambiar llave" : "Activar"}
        </button>
      </div>
      {msg && <p role="status" className={`mt-2 text-sm ${msg.ok ? "text-green" : "text-red"}`}>{msg.texto}</p>}
    </div>
  );
}
