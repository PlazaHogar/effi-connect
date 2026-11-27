// Datos de la pantalla Configuración: países, tipos de negocio y avisos en vivo (webhooks) de Effi por tipo de cuenta.
// La lista de eventos es la misma de perfiles/perfiles.json (marca propia y distribuidor comparten la de "tienda").

export type TipoCuenta = "tienda" | "proveeduria";

export const PAISES_CONFIG: { codigo: string; nombre: string }[] = [
  { codigo: "CO", nombre: "Colombia" },
  { codigo: "EC", nombre: "Ecuador" },
  { codigo: "GT", nombre: "Guatemala" },
  { codigo: "CR", nombre: "Costa Rica" },
  { codigo: "DO", nombre: "República Dominicana" },
];

export const NEGOCIOS: { id: string; etiqueta: string; tipo: TipoCuenta }[] = [
  { id: "marca-propia", etiqueta: "Marca propia con e-commerce", tipo: "tienda" },
  { id: "distribuidor", etiqueta: "Distribuidor dropshipping", tipo: "tienda" },
  { id: "proveedor", etiqueta: "Proveedor dropshipping", tipo: "proveeduria" },
];

export const NOMBRE_EVENTO: Record<string, string> = {
  "guia_transporte.tracking": "Cambio de estado de guía de transporte",
  "guia_transporte.crear": "Creación de guía de transporte",
  "guia_transporte.anular": "Anulación de guía de transporte",
  "orden_v.crear": "Creación de orden de venta",
  "orden_v.estado": "Cambio de estado de orden de venta",
  "remision_v.crear": "Creación de remisión de venta",
  "novedad_guia_transporte.crear": "Creación de novedad de guía de transporte",
  "gestion_novedad_guia_transporte.crear": "Solución de novedad de guía de transporte",
  "movimiento_dinero_effi.crear": "Creación de movimiento de wallet",
};

const EVENTOS_PROVEEDURIA = [
  "guia_transporte.tracking",
  "guia_transporte.crear",
  "guia_transporte.anular",
  "remision_v.crear",
  "novedad_guia_transporte.crear",
  "gestion_novedad_guia_transporte.crear",
  "movimiento_dinero_effi.crear",
];
const EVENTOS_TIENDA = [
  "guia_transporte.tracking",
  "guia_transporte.crear",
  "guia_transporte.anular",
  "orden_v.crear",
  "orden_v.estado",
  "remision_v.crear",
  "novedad_guia_transporte.crear",
  "gestion_novedad_guia_transporte.crear",
  "movimiento_dinero_effi.crear",
];
export const eventosDe = (tipo: TipoCuenta) => (tipo === "proveeduria" ? EVENTOS_PROVEEDURIA : EVENTOS_TIENDA);

// Nombre corto de la cuenta a partir de la marca y el país: "Mi Marca" + CO -> MI_MARCA_CO.
export function armarSlug(marca: string, pais: string): string {
  const base = marca
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 28);
  return base ? `${base}_${pais}` : "";
}

// La API key de Effi vence a los 360 días de creada. Aquí se cuenta desde que se guardó en el panel (aproximado).
export const DIAS_VIGENCIA_KEY = 360;
