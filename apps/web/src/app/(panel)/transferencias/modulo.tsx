"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type ErrorPuente = { code: string; message: string };

declare global {
  interface Window {
    __trfBridge?: {
      userId: string;
      rpc: (fn: string, args: Record<string, unknown>) => Promise<unknown>;
      leer: (imagen: { media_type: string; data: string }) => Promise<Record<string, unknown>>;
    };
  }
}

// El módulo (public/transferencias/modulo.html) corre en un iframe del mismo sitio y usa este puente para guardar y
// leer en la base de datos del panel (con la sesión de quien lo abre) y para leer la foto (función transferencias-leer).
export function ModuloTransferencias({ userId }: { userId: string }) {
  const [listo, setListo] = useState(false);

  useEffect(() => {
    const supabase = createClient();
    window.__trfBridge = {
      userId,
      async rpc(fn, args) {
        const { data, error } = await supabase.rpc(fn, args);
        if (error) throw { code: error.code ?? "error", message: error.message } satisfies ErrorPuente;
        return data;
      },
      async leer(imagen) {
        const { data, error } = await supabase.functions.invoke("transferencias-leer", { body: { imagen } });
        if (error) {
          let message = error.message;
          try { const j = await (error as { context?: Response }).context?.json(); if (j?.mensaje) message = j.mensaje; } catch {}
          throw { code: "leer", message } satisfies ErrorPuente;
        }
        if (!data || data.ok === false) throw { code: "leer", message: data?.mensaje ?? "No se pudo leer la foto." } satisfies ErrorPuente;
        return data.json;
      },
    };
    setListo(true);
    return () => { delete window.__trfBridge; };
  }, [userId]);

  if (!listo) return <p className="text-sm text-muted p-6">Cargando transferencias…</p>;
  return (
    <iframe
      src="/transferencias/modulo.html"
      title="Transferencias"
      allow="camera"
      className="block w-full rounded-xl border border-line bg-white"
      style={{ height: "calc(100dvh - 7rem)" }}
    />
  );
}
