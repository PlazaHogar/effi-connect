"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, KeyRound, Pause, Pencil, Play, Plus, Radio } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { entero, haceCuanto } from "@/lib/formato";
import { infoCuenta } from "@/lib/paises";
import { DIAS_VIGENCIA_KEY, NEGOCIOS, NOMBRE_EVENTO, PAISES_CONFIG, armarSlug, eventosDe, type TipoCuenta } from "@/lib/configuracion";

// Configuración (solo el dueño). Todo lo que antes se hacía pegando SQL en Supabase:
// 1. Conectar una cuenta de Effi (país, tipo de negocio, nombre y API key). Se puede conectar más de una.
// 2. Activar los avisos en vivo: se copia la dirección, se crea un webhook por evento en Effi y se pega aquí su secreto.
// Las llaves solo viajan hacia la base de datos; ninguna consulta las devuelve. Las confirmaciones van en la misma
// pantalla (el navegador de la app bloquea las ventanas de confirmación).

type Cuenta = {
  slug: string; nombre: string; tipo: TipoCuenta; pais: string; activa: boolean;
  tiene_key: boolean; key_guardada_en: string | null; guias: number; ultimo_ok: string | null; error: string | null;
  carga: { recurso: string; estado: "pendiente" | "listo" | "error" }[];
  secretos: string[]; avisos: number; ultimos_avisos: Record<string, string>;
};
export type DatosConfig = { funciones_listas: boolean; cuentas: Cuenta[] };

const CAMPO = "w-full rounded-lg border border-line bg-panel px-3 py-2 text-sm outline-none focus:border-blue";
const BOTON = "inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-xs font-semibold text-muted hover:text-text disabled:opacity-50";
const bandera = (slug: string) => infoCuenta(slug)?.bandera ?? "🏳️";

export function Configuracion({ datos, supabaseUrl }: { datos: DatosConfig; supabaseUrl: string }) {
  const router = useRouter();
  const [agregando, setAgregando] = useState(datos.cuentas.length === 0);
  const refrescar = () => router.refresh();

  // La primera vez que el dueño entra se guarda la dirección de las funciones del proyecto; sin ella los trabajos
  // programados (sincronización cada minuto) no actúan.
  const intentado = useRef(false);
  const [errorInicio, setErrorInicio] = useState<string | null>(null);
  useEffect(() => {
    if (datos.funciones_listas || intentado.current || !supabaseUrl) return;
    intentado.current = true;
    createClient().rpc("app_config_guardar_funciones_url", { p_url: supabaseUrl }).then(({ error }) => {
      if (error) setErrorInicio(error.message); else router.refresh();
    });
  }, [datos.funciones_listas, supabaseUrl, router]);

  return (
    <div className="space-y-4">
      {errorInicio && (
        <div className="card border-l-4 border-l-red p-4 text-sm">
          No se pudo dejar lista la sincronización automática: {errorInicio}. Recarga la página; si sigue igual, pide ayuda a quien instaló el panel.
        </div>
      )}

      <section className="card p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold">Cuentas de Effi</h2>
            <p className="text-xs text-muted mt-0.5">Una por cada empresa de Effi (por ejemplo, una por país). Puedes conectar varias.</p>
          </div>
          {!agregando && (
            <button onClick={() => setAgregando(true)} className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-sm">
              <Plus size={16} /> Agregar cuenta
            </button>
          )}
        </div>

        {agregando && (
          <div className="mb-4 rounded-2xl border border-blue/40 bg-blue/[0.04] p-4">
            <FormularioCuenta
              existentes={datos.cuentas.map((c) => c.slug)}
              onCancelar={datos.cuentas.length ? () => setAgregando(false) : undefined}
              onListo={() => { setAgregando(false); refrescar(); }}
            />
          </div>
        )}

        {datos.cuentas.length ? (
          <div className="space-y-3">
            {datos.cuentas.map((c) => <TarjetaCuenta key={c.slug} c={c} supabaseUrl={supabaseUrl} onCambio={refrescar} />)}
          </div>
        ) : (
          !agregando && <p className="text-sm text-muted">Todavía no hay cuentas conectadas.</p>
        )}
      </section>
    </div>
  );
}

function ComoSacarKey() {
  return (
    <p className="text-xs text-muted">
      ¿Dónde está? En Effi: <b>Administración → Usuarios</b> → un usuario de <b>solo consulta</b> → <b>Ver más detalles</b> → <b>API key</b>.
      Es una por empresa de Effi y vence a los {DIAS_VIGENCIA_KEY} días.
    </p>
  );
}

function FormularioCuenta({ existentes, onListo, onCancelar }: { existentes: string[]; onListo: () => void; onCancelar?: () => void }) {
  const [pais, setPais] = useState("CO");
  const [negocio, setNegocio] = useState(NEGOCIOS[0].id);
  const [marca, setMarca] = useState("");
  const [key, setKey] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const slug = useMemo(() => armarSlug(marca, pais), [marca, pais]);
  const repetida = existentes.includes(slug);
  const nombrePais = PAISES_CONFIG.find((p) => p.codigo === pais)?.nombre ?? pais;

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!slug || repetida) return;
    setGuardando(true); setError(null);
    const tipo = NEGOCIOS.find((n) => n.id === negocio)!.tipo;
    const { error } = await createClient().rpc("app_config_guardar_cuenta", {
      p_slug: slug, p_nombre: `${marca.trim()} ${nombrePais}`, p_tipo: tipo, p_pais: pais, p_api_key: key,
    });
    setGuardando(false);
    if (error) { setError(error.message); return; }
    setKey("");
    onListo();
  }

  return (
    <form onSubmit={guardar} className="space-y-3" autoComplete="off">
      <div className="font-semibold">Conectar una cuenta</div>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block text-xs text-muted">País
          <select value={pais} onChange={(e) => setPais(e.target.value)} className={`${CAMPO} mt-1 text-text`}>
            {PAISES_CONFIG.map((p) => <option key={p.codigo} value={p.codigo}>{p.nombre}</option>)}
          </select>
        </label>
        <label className="block text-xs text-muted">Tipo de negocio
          <select value={negocio} onChange={(e) => setNegocio(e.target.value)} className={`${CAMPO} mt-1 text-text`}>
            {NEGOCIOS.map((n) => <option key={n.id} value={n.id}>{n.etiqueta}</option>)}
          </select>
        </label>
        <label className="block text-xs text-muted">Nombre de tu marca
          <input value={marca} onChange={(e) => setMarca(e.target.value)} maxLength={40} required placeholder="Mi marca" className={`${CAMPO} mt-1 text-text`} />
        </label>
      </div>
      {slug && (
        <p className="text-xs text-muted">
          Se guardará como <span className="font-mono text-text">{slug}</span>
          {repetida && <span className="text-red"> · Ya hay una cuenta con ese nombre: cambia la marca o el país.</span>}
        </p>
      )}
      <label className="block text-xs text-muted">API key de Effi
        <input type="password" value={key} onChange={(e) => setKey(e.target.value)} required minLength={20} autoComplete="new-password"
          placeholder="Pega aquí la API key" className={`${CAMPO} mt-1 font-mono text-text`} />
      </label>
      <ComoSacarKey />
      {pais === "DO" && <p className="text-xs text-amber">República Dominicana funciona con valores por defecto: el panel todavía no trae su bandera ni sus umbrales propios.</p>}
      {error && <p className="text-sm text-red">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={guardando || !slug || repetida} className="btn-primary px-4 py-2 text-sm disabled:opacity-50">
          {guardando ? "Conectando…" : "Conectar cuenta"}
        </button>
        {onCancelar && <button type="button" onClick={onCancelar} className={BOTON}>Cancelar</button>}
      </div>
    </form>
  );
}

function estadoDe(c: Cuenta): { texto: string; color: string } {
  if (!c.activa) return { texto: "Pausada: no se actualiza", color: "var(--muted)" };
  if (!c.tiene_key) return { texto: "Falta la API key", color: "var(--red)" };
  if (c.error) return { texto: `Con error: ${c.error}`, color: "var(--red)" };
  if (!c.ultimo_ok) return { texto: "Recién conectada: los primeros datos llegan en unos minutos", color: "var(--amber)" };
  return { texto: `Conectada: se actualiza sola (última vez ${haceCuanto(c.ultimo_ok)})`, color: "var(--green)" };
}

function TarjetaCuenta({ c, supabaseUrl, onCambio }: { c: Cuenta; supabaseUrl: string; onCambio: () => void }) {
  const [panel, setPanel] = useState<"nada" | "key" | "avisos">("nada");
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const estado = estadoDe(c);
  const eventos = eventosDe(c.tipo);
  const conSecreto = eventos.filter((e) => c.secretos.includes(e)).length;
  const cargando = c.carga.filter((j) => j.estado === "pendiente").length;
  const diasKey = c.key_guardada_en ? Math.floor((Date.now() - new Date(c.key_guardada_en).getTime()) / 86400000) : null;
  const porVencer = diasKey !== null && diasKey >= DIAS_VIGENCIA_KEY - 30;

  async function activar(activa: boolean) {
    setOcupado(true); setError(null);
    const { error } = await createClient().rpc("app_config_activar_cuenta", { p_slug: c.slug, p_activa: activa });
    setOcupado(false);
    if (error) setError(error.message); else onCambio();
  }

  return (
    <div className="rounded-2xl border border-line p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xl">{bandera(c.slug)}</span>
            <span className="font-semibold">{c.nombre}</span>
            <span className="font-mono text-xs text-muted">{c.slug}</span>
            <span className="rounded-full bg-tint/5 px-2 py-0.5 text-[11px] text-muted">{c.tipo === "proveeduria" ? "Proveeduría" : "Tienda"}</span>
          </div>
          <div className="mt-1 text-sm" style={{ color: estado.color }}>● {estado.texto}</div>
          <div className="mt-0.5 text-xs text-muted">
            {entero(c.guias)} guías cargadas
            {cargando > 0 && ` · trayendo la historia (${c.carga.length - cargando} de ${c.carga.length} partes listas)`}
            {` · avisos en vivo: ${conSecreto} de ${eventos.length} con secreto, ${entero(c.avisos)} recibidos`}
          </div>
          {porVencer && <div className="mt-1 text-xs text-amber">La API key se guardó hace {diasKey} días y vence a los {DIAS_VIGENCIA_KEY}: renuévala en Effi y pégala de nuevo.</div>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => setPanel(panel === "avisos" ? "nada" : "avisos")} className={BOTON}><Radio size={14} /> Avisos en vivo</button>
          <button onClick={() => setPanel(panel === "key" ? "nada" : "key")} className={BOTON}><KeyRound size={14} /> Cambiar API key</button>
          <button onClick={() => activar(!c.activa)} disabled={ocupado} className={BOTON}>
            {c.activa ? <><Pause size={14} /> Pausar</> : <><Play size={14} /> Reactivar</>}
          </button>
        </div>
      </div>
      {error && <p className="mt-2 text-sm text-red">{error}</p>}
      {panel === "key" && <CambiarKey c={c} onListo={() => { setPanel("nada"); onCambio(); }} />}
      {panel === "avisos" && <Avisos c={c} supabaseUrl={supabaseUrl} onCambio={onCambio} />}
    </div>
  );
}

function CambiarKey({ c, onListo }: { c: Cuenta; onListo: () => void }) {
  const [key, setKey] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    setGuardando(true); setError(null);
    const { error } = await createClient().rpc("app_config_guardar_cuenta", {
      p_slug: c.slug, p_nombre: c.nombre, p_tipo: c.tipo, p_pais: c.pais, p_api_key: key,
    });
    setGuardando(false);
    if (error) { setError(error.message); return; }
    setKey("");
    onListo();
  }

  return (
    <form onSubmit={guardar} className="mt-4 space-y-2 border-t border-line pt-4" autoComplete="off">
      <div className="flex items-center gap-2 text-sm font-semibold"><Pencil size={14} /> Cambiar la API key de {c.slug}</div>
      <input type="password" value={key} onChange={(e) => setKey(e.target.value)} required minLength={20} autoComplete="new-password"
        placeholder="Pega aquí la API key nueva" className={`${CAMPO} font-mono`} />
      <ComoSacarKey />
      {error && <p className="text-sm text-red">{error}</p>}
      <button type="submit" disabled={guardando} className="btn-primary px-4 py-2 text-sm disabled:opacity-50">{guardando ? "Guardando…" : "Guardar API key"}</button>
    </form>
  );
}

function Avisos({ c, supabaseUrl, onCambio }: { c: Cuenta; supabaseUrl: string; onCambio: () => void }) {
  const url = `${supabaseUrl.replace(/\/+$/, "")}/functions/v1/effi-webhook?cuenta=${c.slug}`;
  const [copiado, setCopiado] = useState(false);
  const [confirmarBorrado, setConfirmarBorrado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const eventos = eventosDe(c.tipo);
  const faltan = eventos.filter((e) => !c.secretos.includes(e)).length;

  const copiar = async () => {
    try { await navigator.clipboard.writeText(url); setCopiado(true); setTimeout(() => setCopiado(false), 1500); } catch { /* sin portapapeles */ }
  };
  async function borrar() {
    setError(null);
    const { error } = await createClient().rpc("app_config_borrar_secretos", { p_cuenta: c.slug });
    setConfirmarBorrado(false);
    if (error) setError(error.message); else onCambio();
  }

  return (
    <div className="mt-4 space-y-3 border-t border-line pt-4 text-sm">
      <div>
        <div className="font-semibold">Avisos en vivo (webhooks)</div>
        <p className="text-xs text-muted mt-0.5">
          Es opcional: sin esto el panel se actualiza solo cada minuto. Con esto, Effi avisa al instante cuando una guía cambia de estado, se anula o tiene una novedad.
        </p>
      </div>
      <ol className="list-decimal space-y-2 pl-5">
        <li>En Effi entra a <b>Integraciones → Webhooks → Crear</b>.</li>
        <li>
          En <b>URL</b> pega esta dirección (plataforma destino: <b>Otra</b>, sin cabeceras adicionales):
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-blue-2 break-all">{url}</span>
            <button onClick={copiar} className={BOTON}>{copiado ? <Check size={14} /> : <Copy size={14} />} {copiado ? "Copiada" : "Copiar"}</button>
          </div>
        </li>
        <li>Crea un webhook por cada evento de la lista, todos con la misma dirección.</li>
        <li>Al guardar cada uno, Effi muestra un <b>secreto</b> una sola vez: pégalo aquí, en la fila de ese evento.</li>
      </ol>
      {c.secretos.length > 0 && faltan > 0 && (
        <p className="rounded-lg border border-amber/40 bg-amber/[0.06] px-3 py-2 text-xs">
          Faltan {faltan} secretos. Mientras falten, los avisos de esos eventos se rechazan: guarda el de cada webhook que hayas creado en Effi.
        </p>
      )}
      <div className="divide-y divide-line rounded-xl border border-line">
        {eventos.map((e) => (
          <FilaEvento key={e} cuenta={c.slug} evento={e} guardado={c.secretos.includes(e)} ultimo={c.ultimos_avisos[e]} onListo={onCambio} />
        ))}
      </div>
      {error && <p className="text-sm text-red">{error}</p>}
      {c.secretos.length > 0 && (
        confirmarBorrado ? (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span>¿Borrar los {c.secretos.length} secretos de esta cuenta? Los avisos seguirán llegando, pero sin comprobar la firma de Effi.</span>
            <button onClick={borrar} className="rounded-full border border-red/50 px-3 py-1.5 font-semibold text-red">Sí, borrar</button>
            <button onClick={() => setConfirmarBorrado(false)} className={BOTON}>No</button>
          </div>
        ) : (
          <button onClick={() => setConfirmarBorrado(true)} className="text-xs text-muted underline hover:text-text">Borrar secretos</button>
        )
      )}
    </div>
  );
}

function FilaEvento({ cuenta, evento, guardado, ultimo, onListo }: { cuenta: string; evento: string; guardado: boolean; ultimo?: string; onListo: () => void }) {
  const [abierto, setAbierto] = useState(false);
  const [secreto, setSecreto] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    setGuardando(true); setError(null);
    const { error } = await createClient().rpc("app_config_guardar_secreto", { p_cuenta: cuenta, p_evento: evento, p_secreto: secreto });
    setGuardando(false);
    if (error) { setError(error.message); return; }
    setSecreto(""); setAbierto(false);
    onListo();
  }

  return (
    <div className="px-3 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div>{NOMBRE_EVENTO[evento] ?? evento}</div>
          <div className="text-xs text-muted">
            <span className="font-mono">{evento}</span>
            {ultimo ? ` · último aviso ${haceCuanto(ultimo)}` : " · aún no ha llegado ningún aviso"}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {guardado && <span className="inline-flex items-center gap-1 text-xs text-green"><Check size={14} /> Secreto guardado</span>}
          <button onClick={() => setAbierto(!abierto)} className={BOTON}>{abierto ? "Cerrar" : guardado ? "Cambiar secreto" : "Pegar secreto"}</button>
        </div>
      </div>
      {abierto && (
        <form onSubmit={guardar} className="mt-2 flex flex-wrap items-center gap-2" autoComplete="off">
          <input type="password" value={secreto} onChange={(e) => setSecreto(e.target.value)} required minLength={32} autoComplete="new-password"
            placeholder="Secreto del webhook (64 caracteres)" className={`${CAMPO} flex-1 min-w-52 font-mono`} />
          <button type="submit" disabled={guardando} className="btn-primary px-4 py-2 text-sm disabled:opacity-50">{guardando ? "Guardando…" : "Guardar secreto"}</button>
          {error && <p className="w-full text-sm text-red">{error}</p>}
        </form>
      )}
    </div>
  );
}
