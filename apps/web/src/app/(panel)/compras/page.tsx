import Link from "next/link";
import { exigirModulo } from "@/lib/supabase/server";
import { ModuloCompras } from "./modulo";

// 🛒 Compras: el tablero de órdenes de compra (crear, aprobar, cargar en Effi, PDF al proveedor, orden sugerida,
// listas de precios, traslados, alertas de agotados e indicadores) dentro del panel.
// Solo el dueño y los empleados con el módulo "compras" (ver tieneModulo y app_puede_compras).
export default async function ComprasPage() {
  const u = await exigirModulo("compras");
  return (
    <div className="pt-4">
      {u.rol === "owner" && (
        <div className="mb-3 flex flex-wrap items-center justify-end gap-2 text-sm">
          <Link href="/compras/importar" className="rounded-lg border border-line px-3 py-1.5 hover:bg-tint/[0.06]">
            ⚙️ Datos del tablero anterior
          </Link>
        </div>
      )}
      <ModuloCompras userId={u.id} esDueno={u.rol === "owner"} />
    </div>
  );
}
