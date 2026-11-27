"use client";

import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";

// Botón para cambiar entre modo claro y oscuro, como el de Effi ERP. La elección queda guardada en este navegador.
export function CambiarTema({ className = "" }: { className?: string }) {
  const [oscuro, setOscuro] = useState<boolean | null>(null);
  useEffect(() => setOscuro(document.documentElement.classList.contains("dark")), []);

  function cambiar() {
    const nuevo = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", nuevo);
    try { localStorage.setItem("tema", nuevo ? "oscuro" : "claro"); } catch {}
    setOscuro(nuevo);
  }

  const texto = oscuro ? "Cambiar a modo claro" : "Cambiar a modo oscuro";
  return (
    <button type="button" onClick={cambiar} title={texto} aria-label={texto}
      className={`inline-flex size-8 shrink-0 items-center justify-center rounded-full border border-line text-muted transition-colors hover:text-text hover:bg-tint/[0.06] ${className}`}>
      {oscuro === null ? <span className="size-4" /> : oscuro ? <Sun size={16} /> : <Moon size={16} />}
    </button>
  );
}
