"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type Doc = { coleccion: string; id: string; data: Record<string, unknown> };

// Lee el respaldo del tablero de compras anterior (JSON) y lo sube por partes para no pasar el límite de cada petición.
function leerDocs(texto: string): Doc[] {
  const j = JSON.parse(texto) as unknown;
  const lista = Array.isArray(j) ? j : (j as { docs?: unknown }).docs;
  if (!Array.isArray(lista)) throw new Error("El archivo no es un respaldo del tablero de compras.");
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

export function ImportarCompras() {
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
        const { data, error } = await supabase.rpc("compras_importar", { p_docs: ps[i] });
        if (error) throw new Error(error.message);
        n += Number(data ?? 0);
      }
      setEstado({ tipo: "ok", texto: `Listo: se guardaron ${n} documentos del tablero anterior.` });
      router.refresh();
    } catch (e) {
      setEstado({ tipo: "error", texto: e instanceof Error ? e.message : "No se pudo leer el respaldo." });
    }
  }

  return (
    <div className="card p-5">
      <label className="block text-sm font-medium">Respaldo del tablero de compras (archivo .json)</label>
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
