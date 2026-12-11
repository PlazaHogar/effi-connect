import { exigirModulo } from "@/lib/supabase/server";
import { ModuloVentas } from "./modulo";

// 📈 Ventas: venta en línea con Effi por sede, asesora y producto, con presupuesto, proyección del mes y cotizaciones.
// Solo el dueño y los empleados con el módulo "ventas" (ver tieneModulo y app_puede_ventas).
export default async function VentasPage() {
  const u = await exigirModulo("ventas");
  return (
    <div className="pt-4">
      <ModuloVentas userId={u.id} esDueno={u.rol === "owner"} />
    </div>
  );
}
