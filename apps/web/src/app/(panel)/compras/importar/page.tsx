import { redirect } from "next/navigation";
import { createClient, exigirModulo } from "@/lib/supabase/server";
import { fechaHora } from "@/lib/formato";
import { ImportarCompras } from "./importar";

type Resumen = { coleccion: string; documentos: number; actualizado: string };

// Solo el dueño: sube el respaldo del tablero de órdenes de compra anterior para arrancar con toda la historia.
export default async function ImportarComprasPage() {
  const u = await exigirModulo("compras");
  if (u.rol !== "owner") redirect("/compras");
  const supabase = await createClient();
  const { data } = await supabase.rpc("compras_resumen");
  const filas = (data ?? []) as Resumen[];

  return (
    <div className="pt-8 max-w-3xl">
      <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight">🛒 Datos de compras</h1>
      <p className="text-sm text-muted mt-1.5">
        Sube aquí el respaldo del tablero «Órdenes de compra» anterior (archivo .json): órdenes, listas de precios,
        traslados, alertas, proveedores y pedidos mínimos. Puedes subirlo otra vez: reemplaza lo anterior sin duplicar.
        Para crear órdenes en Effi el módulo usa la llave que está en Nómina → Datos y llave de Effi.
      </p>
      <div className="mt-6"><ImportarCompras /></div>
      <div className="card mt-3 p-5">
        <h2 className="font-display text-base font-semibold">Lo que ya está en el panel</h2>
        {filas.length === 0 ? (
          <p className="mt-2 text-sm text-muted">Todavía no se ha subido ningún respaldo.</p>
        ) : (
          <table className="tabla mt-2 w-full">
            <thead><tr><th>Parte</th><th className="text-right">Documentos</th><th className="text-right">Actualizado</th></tr></thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.coleccion}>
                  <td>{f.coleccion}</td>
                  <td className="text-right num">{f.documentos}</td>
                  <td className="text-right text-muted">{fechaHora(f.actualizado)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
