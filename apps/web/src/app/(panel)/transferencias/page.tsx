import { exigirModulo } from "@/lib/supabase/server";
import { ModuloTransferencias } from "./modulo";

// 💸 Transferencias: las sedes suben la foto del comprobante, el panel la lee y la cruza con los movimientos del banco.
// Enviar: módulo "transferencias". Revisar y cargar el banco: módulo "transferencias_revisar" (o el dueño).
export default async function TransferenciasPage() {
  const u = await exigirModulo("transferencias");
  return (
    <div className="pt-4">
      <ModuloTransferencias userId={u.id} />
    </div>
  );
}
