import Link from "next/link";
import { exigirModulo } from "@/lib/supabase/server";
import { ModuloNomina } from "./modulo";

// 🧾 Nómina: el módulo completo (quincena, huellero, novedades, cargue a Effi y prestaciones) dentro del panel.
// Solo el dueño y los empleados con el módulo "nomina" (ver tieneModulo y app_puede_nomina).
export default async function NominaPage() {
  const u = await exigirModulo("nomina");
  return (
    <div className="pt-4">
      {u.rol === "owner" && (
        <div className="mb-3 flex flex-wrap items-center justify-end gap-2 text-sm">
          <Link href="/nomina/importar" className="rounded-lg border border-line px-3 py-1.5 hover:bg-tint/[0.06]">
            ⚙️ Datos y llave de Effi de nómina
          </Link>
        </div>
      )}
      <ModuloNomina userId={u.id} />
    </div>
  );
}
