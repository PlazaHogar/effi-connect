import Link from "next/link";
import { exigirModulo } from "@/lib/supabase/server";

// 🧾 Nómina: acceso directo al módulo de nómina y a la hoja de la prima de Plaza Hogar.
// Las dos herramientas viven en Claude (fuera del panel); esta página solo las abre en una pestaña nueva.
const ENLACES = [
  {
    emoji: "🗓️",
    titulo: "Módulo de nómina",
    href: "https://claude.ai/artifact/4D1QFTJd74MTdiP4g4RhRX",
    detalle: "Liquidación quincenal: huellero, novedades, revisión, aprobación y cargue a Effi. También prestaciones: prima, cesantías, intereses, vacaciones y liquidación final.",
  },
  {
    emoji: "📊",
    titulo: "Prima de servicios 2º semestre 2026",
    href: "https://claude.ai/artifact/V6oCQ1bPnzKcAMUjbz3CxU",
    detalle: "Hoja con la liquidación de la prima persona por persona, alertas y cómo se calculó.",
  },
];

const FECHAS = [
  { que: "Prima de servicios (2º semestre)", cuando: "a más tardar el 20 de diciembre" },
  { que: "Intereses a las cesantías (al empleado)", cuando: "a más tardar el 31 de enero" },
  { que: "Cesantías (al fondo de cada empleado)", cuando: "a más tardar el 14 de febrero" },
];

export default async function NominaPage() {
  const u = await exigirModulo("nomina");
  return (
    <div className="pt-8">
      <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight">🧾 Nómina</h1>
      <p className="text-sm text-muted mt-1.5">
        Acceso directo a las herramientas de nómina de Plaza Hogar. Se abren en Claude, en una pestaña nueva: entra con tu
        cuenta de Claude. Si no te abre, pide a la dueña que te la comparta.
      </p>
      {u.rol === "owner" && (
        <Link href="/nomina/importar" className="card mt-6 block p-4 text-sm hover:-translate-y-0.5 transition-transform">
          <b>📥 Traer la nómina anterior</b>
          <span className="text-muted"> · sube el respaldo del módulo anterior para que el panel arranque con toda la historia.</span>
        </Link>
      )}
      <div className="grid gap-3 sm:grid-cols-2 mt-3">
        {ENLACES.map((e) => (
          <a key={e.href} href={e.href} target="_blank" rel="noopener noreferrer"
            className="card card-glow block p-5 transition-transform hover:-translate-y-0.5">
            <div className="text-2xl" aria-hidden>{e.emoji}</div>
            <div className="mt-2 font-display text-lg font-semibold">{e.titulo}</div>
            <p className="mt-1 text-sm text-muted">{e.detalle}</p>
            <span className="btn-primary mt-4 inline-block px-3 py-1.5 text-sm">Abrir ↗</span>
          </a>
        ))}
      </div>
      <div className="card mt-3 p-5">
        <h2 className="font-display text-base font-semibold">📅 Fechas límite legales</h2>
        <ul className="mt-2 space-y-1.5 text-sm">
          {FECHAS.map((f) => (
            <li key={f.que} className="flex flex-wrap justify-between gap-2 border-b border-line pb-1.5 last:border-0">
              <span>{f.que}</span>
              <span className="text-muted">{f.cuando}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
