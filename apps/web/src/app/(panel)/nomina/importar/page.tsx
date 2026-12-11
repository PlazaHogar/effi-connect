import { redirect } from "next/navigation";
import { createClient, exigirModulo } from "@/lib/supabase/server";
import { fechaHora } from "@/lib/formato";
import { ImportarRespaldo, LlaveIa, LlaveNomina } from "./importar";

type Resumen = { coleccion: string; documentos: number; ultimo: string };

// Solo el dueño: sube el respaldo del módulo de nómina anterior para que el panel arranque con toda la historia.
export default async function ImportarNominaPage() {
  const u = await exigirModulo("nomina");
  if (u.rol !== "owner") redirect("/nomina");
  const supabase = await createClient();
  const [{ data }, { data: llaves }, { data: ia }] = await Promise.all([
    supabase.rpc("nomina_legado_resumen"), supabase.rpc("nomina_llaves"), supabase.rpc("nomina_ia_activa"),
  ]);
  const filas = (data ?? []) as Resumen[];

  return (
    <div className="pt-8 max-w-3xl">
      <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight">🧾 Datos de la nómina</h1>
      <p className="text-sm text-muted mt-1.5">
        En el módulo de nómina anterior pulsa «Descargar respaldo para Effi Connect» y sube aquí ese archivo. Se guarda
        todo lo ya trabajado: nóminas del año traídas de Effi, marcaciones del huellero, quincenas y decisiones. Puedes
        subirlo otra vez cuando quieras: reemplaza lo anterior sin duplicar.
      </p>
      <div className="card mt-6 p-5">
        <h2 className="font-display text-base font-semibold">🔑 Llave de Effi de nómina</h2>
        <p className="mt-1 text-sm text-muted">
          Es la API key de un usuario de Effi que puede consultar nóminas y empleados y <b>crear conceptos de nómina</b> (la
          llave de la cuenta suele ser de solo consulta). Con ella el módulo trae las nóminas para prestaciones y carga el
          lote de cada quincena en Effi. Se guarda cifrada y no se vuelve a mostrar.
        </p>
        <div className="mt-3"><LlaveNomina cuentas={(llaves ?? []) as { slug: string; nombre: string | null; con_llave: boolean }[]} /></div>
      </div>
      <div className="card mt-3 p-5">
        <h2 className="font-display text-base font-semibold">🤖 Lectura automática de novedades</h2>
        <p className="mt-1 text-sm text-muted">
          Para que el módulo lea solo las novedades en Word, imágenes o pantallazos (además de Excel), igual que en Claude.
          Usa una API key de Anthropic (console.anthropic.com). Se guarda cifrada y no se vuelve a mostrar.
        </p>
        <div className="mt-3"><LlaveIa activa={ia === true} /></div>
      </div>
      <h2 className="mt-8 font-display text-lg font-semibold">Traer la nómina anterior</h2>
      <div className="mt-2"><ImportarRespaldo /></div>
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
