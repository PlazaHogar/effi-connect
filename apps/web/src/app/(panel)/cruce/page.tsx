import { exigirModulo } from "@/lib/supabase/server";
import { ModuloCruce } from "./modulo";

// 🤝 Cruce de cliente: liquidación periódica con un cliente que lleva mercancía a crédito y entrega dinero.
// Solo el dueño y los empleados con el módulo "cruce" (ver tieneModulo y app_puede_cruce).
export default async function CrucePage() {
  const u = await exigirModulo("cruce");
  return (
    <div className="pt-4">
      <ModuloCruce userId={u.id} esDueno={u.rol === "owner"} />
    </div>
  );
}
