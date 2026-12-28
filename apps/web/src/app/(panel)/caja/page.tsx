import { exigirModulo } from "@/lib/supabase/server";
import { ModuloCaja } from "./modulo";

// 💵 Cuadre de cajas: cuadre diario de cada caja de las sedes contra Effi y la caja general del día.
// Solo el dueño y los empleados con el módulo "caja" (ver tieneModulo y app_puede_caja).
export default async function CajaPage() {
  const u = await exigirModulo("caja");
  return (
    <div className="pt-4">
      <ModuloCaja userId={u.id} esDueno={u.rol === "owner"} />
    </div>
  );
}
