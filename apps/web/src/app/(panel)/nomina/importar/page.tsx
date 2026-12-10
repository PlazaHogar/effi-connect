import { redirect } from "next/navigation";
import { createClient, exigirModulo } from "@/lib/supabase/server";
import { fechaHora } from "@/lib/formato";
import { ImportarRespaldo } from "./importar";

type Resumen = { coleccion: string; documentos: number; ultimo: string };

// Solo el dueño: sube el respaldo del módulo de nómina anterior para que el panel arranque con toda la historia.
export default async function ImportarNominaPage() {
  const u = await exigirModulo("nomina");
  if (u.rol !== "owner") redirect("/nomina");
  const supabase = await createClient();
  const { data } = await supabase.rpc("nomina_legado_resumen");
  const filas = (data ?? []) as Resumen[];

  return (
    <div className="pt-8 max-w-3xl">
      <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight">🧾 Traer la nómina anterior</h1>
      <p className="text-sm text-muted mt-1.5">
        En el módulo de nómina anterior pulsa «Descargar respaldo para Effi Connect» y sube aquí ese archivo. Se guarda
        todo lo ya trabajado: nóminas del año traídas de Effi, marcaciones del huellero, quincenas y decisiones. Puedes
        subirlo otra vez cuando quieras: reemplaza lo anterior sin duplicar.
      </p>
      <div className="mt-6"><ImportarRespaldo /></div>
      <div className="card mt-3 p-5">
        <h2 className="font-display text-base font-semibold">Lo que ya está en el panel</h2>
        {filas.length === 0 ? (
          <p className="mt-2 text-sm text-muted">Todavía no se ha subido ningún respaldo.</p>
        ) : (
          <table className="tabla mt-2 w-full">
            <thead><tr><th>Parte</th><th className="text-right">Documentos</th><th className="text-right">Subido</th></tr></thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.coleccion}>
                  <td>{f.coleccion}</td>
                  <td className="text-right num">{f.documentos}</td>
                  <td className="text-right text-muted">{fechaHora(f.ultimo)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
