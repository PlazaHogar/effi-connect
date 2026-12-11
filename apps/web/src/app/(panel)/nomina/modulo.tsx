"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type ErrorPuente = { code: string; message: string };

declare global {
  interface Window {
    __nominaBridge?: {
      userId: string;
      rpc: (fn: string, args: Record<string, unknown>) => Promise<unknown>;
      effi: (body: Record<string, unknown>) => Promise<Record<string, unknown>>;
      leer: (body: Record<string, unknown>) => Promise<unknown>;
    };
  }
}

// El módulo de nómina (public/nomina/modulo.html) corre en un iframe del mismo sitio y usa este puente para leer y
// guardar en la base de datos del panel (con la sesión de quien lo abre) y para hablar con Effi (función nomina-effi).
export function ModuloNomina({ userId }: { userId: string }) {
  const [listo, setListo] = useState(false);

  useEffect(() => {
    const supabase = createClient();
    window.__nominaBridge = {
      userId,
      async rpc(fn, args) {
        const { data, error } = await supabase.rpc(fn, args);
        if (error) {
          const permiso = /permiso|dueño|42501/i.test(`${error.message} ${error.code}`);
          throw { code: permiso ? "invalid_argument" : "unavailable", message: error.message } satisfies ErrorPuente;
        }
        return data;
      },
      async effi(body) {
        const { data, error } = await supabase.functions.invoke("nomina-effi", { body });
        if (error) {
          let message = error.message;
          try { const j = await (error as { context?: Response }).context?.json(); if (j?.mensaje) message = j.mensaje; } catch {}
          throw { code: "tool_error", message } satisfies ErrorPuente;
        }
        if (!data || data.ok === false) throw { code: "tool_error", message: data?.mensaje ?? "Effi no respondió." } satisfies ErrorPuente;
        return data;
      },
      async leer(body) {
        const { data, error } = await supabase.functions.invoke("nomina-leer", { body });
        if (error) {
          let message = error.message;
          try { const j = await (error as { context?: Response }).context?.json(); if (j?.mensaje) message = j.mensaje; } catch {}
          throw { code: "tool_error", message } satisfies ErrorPuente;
        }
        if (!data || data.ok === false) throw { code: "tool_error", message: data?.mensaje ?? "No se pudo leer el archivo." } satisfies ErrorPuente;
        return data.json;
      },
    };
    setListo(true);
    return () => { delete window.__nominaBridge; };
  }, [userId]);

  if (!listo) return <p className="text-sm text-muted p-6">Cargando el módulo de nómina…</p>;
  return (
    <iframe
      src="/nomina/modulo.html"
      title="Módulo de nómina"
      className="block w-full rounded-xl border border-line bg-white"
      style={{ height: "calc(100dvh - 7rem)" }}
    />
  );
}
