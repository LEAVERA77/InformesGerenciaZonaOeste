/* ==========================================================================
   metrics.js · Indicadores del informe (espejo de generar_informe.py)
   ========================================================================== */

export const ETIQUETA_ESTADO = {
  "FINALIZADA": "Finalizada",
  "EN EJECUCION": "En ejecución",
  "DEVUELTO": "Devuelto",
  "SIN ADJUDICAR": "Sin adjudicar",
  "ADJUDICADA": "Adjudicada",
};

export const COLOR_ESTADO = {
  "FINALIZADA": "#059669",
  "EN EJECUCION": "#1d4ed8",
  "DEVUELTO": "#c2410c",
  "SIN ADJUDICAR": "#b91c1c",
  "ADJUDICADA": "#6d28d9",
};

/* Categorías de obra (se calculan a partir de «Solicitado por» y «Descripción») */
export const CATEGORIAS = [
  "Inversión", "Limpieza de traza", "Podas", "Mantenimiento",
  "Obra mandatoria", "Secretaría de Energía",
];

/** Sub-categorías de la inversión (para los gráficos por distrito). */
export const CATEGORIAS_INVERSION = ["Inversión", "Limpieza de traza", "Podas", "Mantenimiento"];

export const CATEGORIA_COLOR = {
  "Inversión": "#1d4ed8",
  "Limpieza de traza": "#0f766e",
  "Podas": "#059669",
  "Mantenimiento": "#65a30d",
  "Obra mandatoria": "#6d28d9",
  "Secretaría de Energía": "#c2410c",
};

export const CATEGORIA_DETALLE = {
  "Inversión": "Obras de distribución pedidas por Energía (Distribución / ENERSA / Dist.)",
  "Limpieza de traza": "Inversión: limpieza bajo la traza de líneas",
  "Podas": "Inversión: poda de árboles sin obras anexas",
  "Mantenimiento": "Inversión: mantenimiento de redes (MMTO)",
  "Obra mandatoria": "Pedidas por un cliente y pagadas por el cliente",
  "Secretaría de Energía": "Pedidas por la Secretaría de Energía",
};

/* Palabras que indican que la obra tiene otros trabajos además de poda/limpieza
   (así no se mezclan las podas con obras anexas). */
const OTRAS_TAREAS = /montaje|construccion|instalacion|columna|poste|reemplazo|remodelacion|normalizacion|setd|setr|acometida|reconect|extension|refuerzo|cambio|l\.?a\.?p/;

/** Normaliza para comparar: minúsculas y sin acentos. */
export const norm = (s) => String(s || "")
  .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/**
 * Categoría de una obra según «Solicitado por» y «Descripción»:
 *  · Secretaría de Energía → pide la Secretaría (Sec. de Energía / SE-…)
 *  · Mandatoria            → nombre propio (cliente), no la Distribución
 *  · Inversión             → Solicitado por contiene Distribución, ENERSA o Dist.
 *    dentro de la inversión: Limpieza de traza (Descripción con «limpieza» y
 *    nada más), Podas (poda/podas sin obras anexas) y Mantenimiento (MMTO).
 */
export function categoria(r) {
  const sp = norm(r.solicitado_por);
  const de = norm(r.descripcion);
  if (/secretaria|sec\.?\s*de\s*energia|^se[-\s–]/.test(sp)) return "Secretaría de Energía";
  const inversion = /distribucion|enersa|\bdist\./.test(sp);
  if (!inversion) return "Obra mandatoria";
  if (/limpieza/.test(de) && !OTRAS_TAREAS.test(de)) return "Limpieza de traza";
  if (/\bpoda/.test(de) && !OTRAS_TAREAS.test(de)) return "Podas";
  if (r.codigo === "MMTO" || r.tipo === "Mantenimiento") return "Mantenimiento";
  return "Inversión";
}

/** Motivo de devolución / cierre en forma breve («Ofertas elevadas»). */
export function motivoCorto(obs) {
  const t = String(obs || "").trim();
  if (!t) return "";
  if (/ofertas?\s+elevad/i.test(t)) return "Ofertas elevadas";
  if (/excepci/i.test(t)) return "Se adjudica por excepción";
  return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase();
}

export const COLOR_TIPO = { "Obra mandatoria": "#1d4ed8", "Mantenimiento": "#059669" };

export const PALETA = ["#1d4ed8", "#059669", "#c2410c", "#6d28d9", "#b91c1c",
  "#a16207", "#0e7490", "#be185d", "#4338ca", "#166534", "#6b7280", "#111827"];

export const MESES = ["ene", "feb", "mar", "abr", "may", "jun",
  "jul", "ago", "sep", "oct", "nov", "dic"];

/* ---------------------------------------------------------------- formato */
export const money = (v, dec = 0) => {
  if (v === null || v === undefined) return "—";
  const s = Math.abs(v).toLocaleString("es-AR", { minimumFractionDigits: dec, maximumFractionDigits: dec });
  return (v < 0 ? "-$ " : "$ ") + s;
};

/** Millones con formato argentino (1.234,5 M). */
export const mm = (v) => {
  if (v === null || v === undefined) return "—";
  const abs = Math.abs(v);
  const val = abs >= 1e6 ? (v / 1e6) : v;
  const txt = val.toLocaleString("es-AR", {
    minimumFractionDigits: abs >= 1e6 ? 1 : 0,
    maximumFractionDigits: abs >= 1e6 ? 1 : 0,
  });
  return txt + (abs >= 1e6 ? " M" : "");
};

export const pct = (v, dec = 1) =>
  (v === null || v === undefined) ? "—"
    : v.toLocaleString("es-AR", { minimumFractionDigits: dec, maximumFractionDigits: dec }) + " %";

export const num = (v) => (v === null || v === undefined) ? "—" : v.toLocaleString("es-AR");

export const fechaAR = (iso) => {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
};

export const corta = (s, n) => {
  s = String(s || "").trim();
  if (s.length <= n) return s;
  return s.slice(0, n).split(" ").slice(0, -1).join(" ").replace(/[ ,.;:-]+$/, "") + "…";
};

const sum = (arr, f) => arr.reduce((a, o) => a + (f(o) || 0), 0);
const mean = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const median = (a) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/* ---------------------------------------------------------------- métricas */
export function metrics(rows) {
  const n = rows.length;
  const totOf = sum(rows, (r) => r.monto_oficial);
  const totAdj = sum(rows, (r) => r.monto_adjudicado);

  const conAmbos = rows.filter((r) => r.monto_oficial && r.monto_adjudicado !== null);
  const ahorros = conAmbos.map((r) => (r.monto_oficial - r.monto_adjudicado) / r.monto_oficial * 100);

  const porDistrito = {};
  for (const r of rows) {
    const k = r.distrito || "Sin distrito";
    const d = porDistrito[k] || (porDistrito[k] = {
      n: 0, of: 0, adj: 0, nAdj: 0, ahorros: [], nFin: 0, estados: {},
    });
    d.n++;
    d.of += r.monto_oficial || 0;
    if (r.monto_adjudicado !== null) {
      d.adj += r.monto_adjudicado;
      d.nAdj++;
      if (r.monto_oficial) d.ahorros.push((r.monto_oficial - r.monto_adjudicado) / r.monto_oficial * 100);
    }
    d.estados[r.estado] = (d.estados[r.estado] || 0) + 1;
    if (r.estado === "FINALIZADA") d.nFin++;
  }

  const porEstado = {};
  for (const r of rows) {
    const e = porEstado[r.estado] || (porEstado[r.estado] = { n: 0, of: 0, adj: 0 });
    e.n++;
    e.of += r.monto_oficial || 0;
    e.adj += r.monto_adjudicado || 0;
  }

  const porContratista = {};
  for (const r of rows) {
    const c = r.contratista || "";
    if (!c) continue;
    const k = porContratista[c] || (porContratista[c] = { n: 0, of: 0, adj: 0, ahorros: [] });
    k.n++;
    k.of += r.monto_oficial || 0;
    k.adj += r.monto_adjudicado || 0;
    if (r.monto_oficial && r.monto_adjudicado !== null) {
      k.ahorros.push((r.monto_oficial - r.monto_adjudicado) / r.monto_oficial * 100);
    }
  }

  const porMes = {};
  for (const r of rows) {
    if (!r.mes_carga) continue;
    const m = porMes[r.mes_carga] || (porMes[r.mes_carga] = { n: 0, of: 0, adj: 0 });
    m.n++;
    m.of += r.monto_oficial || 0;
    m.adj += r.monto_adjudicado || 0;
  }

  // Categorías de obra (inversión / podas / limpieza / mantenimiento /
  // mandatorias / Secretaría de Energía), siempre en el orden de CATEGORIAS.
  const porCategoria = {};
  for (const r of rows) {
    const k = categoria(r);
    const c = porCategoria[k] || (porCategoria[k] = { n: 0, of: 0, adj: 0, nAdj: 0, ahorros: [] });
    c.n++;
    c.of += r.monto_oficial || 0;
    if (r.monto_adjudicado !== null && r.monto_adjudicado !== undefined) {
      c.adj += r.monto_adjudicado;
      c.nAdj++;
      if (r.monto_oficial) c.ahorros.push((r.monto_oficial - r.monto_adjudicado) / r.monto_oficial * 100);
    }
  }

  const porTipo = {};
  for (const r of rows) {
    const t = porTipo[r.tipo || "Sin clasificar"] || (porTipo[r.tipo || "Sin clasificar"] = { n: 0, of: 0, adj: 0 });
    t.n++;
    t.of += r.monto_oficial || 0;
    t.adj += r.monto_adjudicado || 0;
  }

  // Ranking de empresas por ahorro: se consideran sólo las que tienen al menos
  // MIN_OBRAS_RANKING obras comparables, para no premiar un caso aislado.
  const MIN_OBRAS_RANKING = 3;
  const rankingAhorro = Object.entries(porContratista)
    .filter(([, v]) => v.n >= MIN_OBRAS_RANKING && v.ahorros.length >= MIN_OBRAS_RANKING)
    .map(([k, v]) => ({
      contratista: k,
      n: v.n,
      of: v.of,
      adj: v.adj,
      ahorro: mean(v.ahorros),
      ahorroMediano: median(v.ahorros),
      ahorroTotal: v.of - v.adj,
    }))
    .sort((a, b) => b.ahorro - a.ahorro);

  // Distribución del ahorro en tramos (reemplaza al gráfico de dispersión).
  const TRAMOS_AHORRO = [
    ["Sin diferencia", null, 0, 0, "#94a3b8"],
    ["Hasta 10 %", 0, 10, "#10b981"],
    ["10 % a 25 %", 10, 25, "#059669"],
    ["25 % a 50 %", 25, 50, "#0f766e"],
    ["Más de 50 %", 50, Infinity, "#0e7490"],
    ["Sobre el oficial", -Infinity, 0, "#dc2626"],
  ];
  const tramosAhorro = TRAMOS_AHORRO.map(([etiqueta, desde, hasta, color]) => {
    const n = conAmbos.filter((r) => {
      const a = (r.monto_oficial - r.monto_adjudicado) / r.monto_oficial * 100;
      if (desde === null) return a === 0;
      if (desde === -Infinity) return a < 0;
      return a > desde && a <= hasta;
    }).length;
    return { etiqueta, n, color, desde, hasta };
  });

  const plazos = rows.filter((r) => r.plazo_dias && r.plazo_dias > 0).map((r) => r.plazo_dias);
  const mmto = rows.filter((r) => r.tipo === "Mantenimiento");

  return {
    n,
    nExpedientes: new Set(rows.map((r) => r.expte).filter(Boolean)).size,
    totOf, totAdj,
    nConAdj: conAmbos.length,
    difTotal: totOf - totAdj,
    difPct: totOf ? (totOf - totAdj) / totOf * 100 : 0,
    ahorroMedio: mean(ahorros),
    ahorroMediano: median(ahorros),
    nBajo: ahorros.filter((a) => a > 0).length,
    nSobre: ahorros.filter((a) => a < 0).length,
    nIgual: ahorros.filter((a) => a === 0).length,
    porDistrito, porEstado, porContratista, porMes, porTipo, porCategoria,
    rankingAhorro, tramosAhorro, minObrasRanking: MIN_OBRAS_RANKING,
    plazos,
    plazoMedio: mean(plazos),
    plazoMediano: median(plazos),
    nFinalizadas: rows.filter((r) => r.estado === "FINALIZADA").length,
    nDevueltas: rows.filter((r) => r.estado === "DEVUELTO").length,
    nEjecucion: rows.filter((r) => r.estado === "EN EJECUCION").length,
    nSinAdj: rows.filter((r) => r.estado === "SIN ADJUDICAR").length,
    nContratistas: Object.keys(porContratista).length,
    nLocalidades: new Set(rows.map((r) => r.distrito).filter(Boolean)).size,
    nMmto: mmto.length,
    ofMmto: sum(mmto, (r) => r.monto_oficial),
  };
}

/** Año del informe: el más frecuente en la fecha de carga. */
export function detectarAnio(rows, meta = {}) {
  const c = {};
  for (const r of rows) if (r.anio_carga) c[r.anio_carga] = (c[r.anio_carga] || 0) + 1;
  const top = Object.entries(c).sort((a, b) => b[1] - a[1])[0];
  if (top) return top[0];
  const m = /(20\d{2})/.exec(meta.archivo || "");
  return m ? m[1] : String(new Date().getFullYear());
}

export const distOrdenado = (m) =>
  Object.entries(m.porDistrito).sort((a, b) => b[1].n - a[1].n);

export const estadoOrdenado = (m) =>
  Object.entries(m.porEstado).sort((a, b) => b[1].n - a[1].n);
