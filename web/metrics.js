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

/** Color de cada distrito (el mismo en todos los gráficos del informe). */
export const DISTRITO_COLOR = {
  "Paraná": "#1d4ed8",
  "Nogoyá": "#c2410c",
  "María Grande": "#059669",
  // filas con la celda «Distrito» vacía: proyectos devueltos
  "Devueltos sin distrito": "#94a3b8",
};

/* Categorías de obra, tal como están cargadas en la planilla.
   El código manda: MMTO / MMxx = obra de mantenimiento; si empieza con dos
   dígitos (el año, 25 / 26 …) es obra de concurso y se divide en inversión
   (pedida por la Distribución / ENERSA) o mandatoria (la pide un cliente). */
export const CATEGORIAS = [
  "Mantenimiento",
  "Mantenimiento · podas",
  "Mantenimiento · limpieza de traza",
  "Inversión",
  "Obra mandatoria",
  "Secretaría de Energía",
];

/** Sub-categorías del mantenimiento (podas y limpieza de traza incluidas). */
export const CATEGORIAS_MANTENIMIENTO = [
  "Mantenimiento", "Mantenimiento · podas", "Mantenimiento · limpieza de traza",
];

/** Categorías de las obras de la Distribución (inversión + mantenimiento). */
export const CATEGORIAS_DISTRIBUCION = ["Inversión", ...CATEGORIAS_MANTENIMIENTO];

export const GRUPOS = ["Mantenimiento", "Inversión", "Obra mandatoria", "Secretaría de Energía"];

export const GRUPO_COLOR = {
  "Mantenimiento": "#65a30d",
  "Inversión": "#1d4ed8",
  "Obra mandatoria": "#6d28d9",
  "Secretaría de Energía": "#c2410c",
};

export const CATEGORIA_COLOR = {
  "Mantenimiento": "#65a30d",
  "Mantenimiento · podas": "#059669",
  "Mantenimiento · limpieza de traza": "#0f766e",
  "Inversión": "#1d4ed8",
  "Obra mandatoria": "#6d28d9",
  "Secretaría de Energía": "#c2410c",
};

/** Etiqueta corta de cada categoría, para gráficos y tablas. */
export const CAT_LABEL = {
  "Mantenimiento": "Mantenimiento",
  "Mantenimiento · podas": "Podas",
  "Mantenimiento · limpieza de traza": "Limpieza de traza",
  "Inversión": "Inversión",
  "Obra mandatoria": "Mandatoria",
  "Secretaría de Energía": "Sec. Energía",
};

export const CATEGORIA_DETALLE = {
  "Mantenimiento": "Código MMTO: refuerzo, remodelación, reemplazo, postes, columnas, bases, fundaciones… sobre lo existente",
  "Mantenimiento · podas": "Código MMTO y en la descripción sólo poda / árboles: mantenimiento",
  "Mantenimiento · limpieza de traza": "Código MMTO y en la descripción sólo limpieza, traza o «liberar espacio»: mantenimiento",
  "Inversión": "Código de año (25…, 26…) pedido por la Distribución / ENERSA: obra nueva que se activa",
  "Obra mandatoria": "Código de año (25…, 26…) pedido por un cliente: obra mandatoria",
  "Secretaría de Energía": "Pedidas por la Secretaría de Energía (Secretaría / SE)",
};

/* Palabras de obra (las mismas para mantenimiento, inversión y mandatorias).
   Se buscan en la descripción; también alcanzan para que una poda o una
   limpieza deje de ser «pura» y pase a ser una obra con poda/limpieza anexa. */
const KW_OBRA = [
  "zanjeo", "identificacion", "reemplaz", "repintado", "remodelac", "remodelar",
  "bases", "base", "fundaciones", "fundacion", "aplomar", "mano de obra",
  "postes", "poste", "columnas", "columna", "gabinetes", "gabinete",
  "instalacion", "instalar", "cambio", "compactacion", "tendido", "construccion",
  "construir", "montaje", "refuerzo", "reforzar", "reparacion", "reparar",
  "potenciacion", "repotenciacion", "vereda", "contrapiso", "tuneleo", "tunel",
  "normalizacion", "normalizar", "acometidas", "acometida",
];
export const TAREA_OBRA = new RegExp(KW_OBRA.map((k) => k.replace(/ /g, "\\s+")).join("|"));

/* Podas: poda / podas / árbol / árboles. */
export const TAREA_PODA = /\bpoda|arbol/;
/* Limpieza de traza: limpieza, traza o «liberar espacio». */
export const TAREA_LIMPIEZA = /limpieza|traza|liberar\s+(el\s+)?espacio/;

/* Solicitado por: la Distribución (ENERSA, Dist., Distribución <distrito>,
   Victoria, Crespo, Paraná, Nogoyá, María Grande…). */
export const SOL_DISTRIBUCION =
  /enersa|dist\.|distribucion|parana|nogoya|maria\s*grande|ma\.?\s*grande|crespo|victoria/;

/* Solicitado por: la Secretaría de Energía. */
export const SOL_SECRETARIA = /secretaria|sec\.?\s*de\s*energia|^se\b|^se-|^se\s/;

/** Color de un distrito (con respaldo por si el listado trae otro nombre). */
export const colorDistrito = (nombre, i = 0) =>
  DISTRITO_COLOR[nombre] || PALETA_EXTRA[i % PALETA_EXTRA.length];
const PALETA_EXTRA = ["#1d4ed8", "#c2410c", "#059669", "#6d28d9", "#b45309"];

/** Normaliza para comparar: minúsculas y sin acentos. */
export const norm = (s) => String(s || "")
  .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** ¿El código dice MMTO / MMxx (mantenimiento cargado así en la planilla)? */
export const esMantenimiento = (r) => /^mm/.test(norm(r.codigo));

/** ¿El código empieza con dos dígitos (el año de la obra de concurso)? */
export const esCodigoAnio = (r) => /^\d{2}/.test(norm(r.codigo));

/**
 * Categoría de una obra según la planilla:
 *  1. Secretaría de Energía → «Solicitado por» pide la Secretaría.
 *  2. Código MMTO / MMxx     → mantenimiento; dentro de él, si la descripción
 *     no tiene ninguna palabra de obra y sólo habla de poda/árboles es
 *     «Mantenimiento · podas»; si sólo habla de limpieza / traza / «liberar
 *     espacio» es «Mantenimiento · limpieza de traza».
 *  3. Código de año (25…, 26…) → obra de concurso: inversión si la pidió la
 *     Distribución / ENERSA, mandatoria si la pidió un cliente.
 */
export function categoria(r, override) {
  if (override || r._cat) return override || r._cat;
  const cod = norm(r.codigo);
  const sp = norm(r.solicitado_por);
  if (!cod.startsWith("mm") && SOL_SECRETARIA.test(sp)) return "Secretaría de Energía";
  const de = norm(r.descripcion);
  const obra = TAREA_OBRA.test(de);
  if (cod.startsWith("mm")) {
    if (obra) return "Mantenimiento";
    if (TAREA_PODA.test(de)) return "Mantenimiento · podas";
    if (TAREA_LIMPIEZA.test(de)) return "Mantenimiento · limpieza de traza";
    return "Mantenimiento";
  }
  return SOL_DISTRIBUCION.test(sp) ? "Inversión" : "Obra mandatoria";
}

/** Grupo de la dona: mantenimiento, inversión, mandatoria o Secretaría. */
export function grupo(r, override) {
  const c = categoria(r, override);
  if (c === "Obra mandatoria" || c === "Secretaría de Energía") return c;
  return c === "Inversión" ? "Inversión" : "Mantenimiento";
}

/**
 * Clasificación con revisión: devuelve la categoría de cada obra y la lista de
 * filas en las que la planilla no alcanza para decidir con seguridad, para que
 * el usuario las revise antes de generar el informe.
 */
export function clasificar(rows, overrides = {}) {
  const dudas = [];
  rows.forEach((r, i) => {
    const cod = norm(r.codigo);
    const sp = norm(r.solicitado_por);
    const de = norm(r.descripcion);
    const obra = TAREA_OBRA.test(de);
    const poda = TAREA_PODA.test(de);
    const limp = TAREA_LIMPIEZA.test(de);
    const cats = [];
    let motivo = "";
    if (cod.startsWith("mm")) {
      cats.push("Mantenimiento");
      if (!obra && poda) cats.push("Mantenimiento · podas");
      if (!obra && limp) cats.push("Mantenimiento · limpieza de traza");
      if (obra && (poda || limp)) {
        cats.push("Mantenimiento · podas", "Mantenimiento · limpieza de traza");
        motivo = "código MMTO con palabras de obra y además poda o limpieza";
      } else if (!obra && !poda && !limp) {
        motivo = de ? "código MMTO sin ninguna palabra de la lista"
                    : "código MMTO sin descripción";
      }
    } else {
      cats.push("Inversión", "Obra mandatoria");
      if (!de) motivo = "sin descripción";
      else if (!obra && !poda && !limp) motivo = "la descripción no tiene ninguna palabra de la lista";
    }
    if (!motivo && !overrides[r._id]) return;
    dudas.push({
      id: r._id,
      indice: i,
      letra: String(i + 1),
      expte: r.expte,
      codigo: r.codigo,
      distrito: r.distrito,
      solicitado_por: r.solicitado_por,
      descripcion: String(r.descripcion || "").slice(0, 160),
      opciones: cats,
      motivo: motivo || "elegido por el usuario",
    });
  });
  return dudas;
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

/* ---------------------------------------------------------------- distritos */
export const SIN_DISTRITO = "Obras devueltas";

/** Nombre para mostrar de cada distrito (el bloque devuelto ya se llama así). */
export const distritoLabel = (d) =>
  (d === "Devueltos sin distrito" || d === SIN_DISTRITO ? SIN_DISTRITO : d);

/**
 * Etiqueta de las filas con la celda «Distrito» vacía en el listado: son obras
 * devueltas y no se asignan a ningún distrito. En los gráficos se muestran como
 * «Obras devueltas», nunca como un distrito más.
 */
/** Distrito efectivo de una fila (las celdas vacías NO se heredan). */
export const distritoEfectivo = (r) =>
  (r.distrito_vacio || !String(r.distrito || "").trim()) ? SIN_DISTRITO : r.distrito;

/** Filas de un distrito (o del bloque de obras devueltas). */
export const filasDeDistrito = (rows, distrito) =>
  rows.filter((r) => distritoEfectivo(r) === distrito);

/** Distritos presentes en el listado, del propio bloque de devueltos al final. */
export const distritosPresentes = (rows) => {
  const set = new Set(rows.map((r) => distritoEfectivo(r)));
  const orden = ["Paraná", "Nogoyá", "María Grande"].filter((d) => set.has(d));
  for (const d of [...set].sort()) if (!orden.includes(d) && d !== SIN_DISTRITO) orden.push(d);
  if (set.has(SIN_DISTRITO)) orden.push(SIN_DISTRITO);
  return orden;
};

/* ---------------------------------------------------------------- métricas */
export function metrics(rows) {
  const n = rows.length;
  const totOf = sum(rows, (r) => r.monto_oficial);
  const totAdj = sum(rows, (r) => r.monto_adjudicado);

  const conAmbos = rows.filter((r) => r.monto_oficial && r.monto_adjudicado !== null);
  const ahorros = conAmbos.map((r) => (r.monto_oficial - r.monto_adjudicado) / r.monto_oficial * 100);

  // Los gráficos por distrito sólo cuentan distritos reales: las obras con la
  // celda «Distrito» vacía son devueltas y se informan en su propio bloque.
  const porDistrito = {};
  for (const r of rows) {
    const k = distritoEfectivo(r);
    if (k === SIN_DISTRITO) continue;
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

  // Los estados se grafican por distrito: las obras devueltas (sin distrito) van
  // en su propio bloque y no entran acá.
  const porEstado = {};
  for (const r of rows) {
    if (distritoEfectivo(r) === SIN_DISTRITO) continue;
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
    const k = categoria(r);   // respeta r._cat si el usuario la reclasificó
    const c = porCategoria[k] || (porCategoria[k] = { n: 0, of: 0, adj: 0, nAdj: 0, ahorros: [] });
    c.n++;
    c.of += r.monto_oficial || 0;
    if (r.monto_adjudicado !== null && r.monto_adjudicado !== undefined) {
      c.adj += r.monto_adjudicado;
      c.nAdj++;
      if (r.monto_oficial) c.ahorros.push((r.monto_oficial - r.monto_adjudicado) / r.monto_oficial * 100);
    }
  }

  // Grupos: Inversión (incluido mantenimiento) / mandatorias / Secretaría.
  const porGrupo = {};
  for (const r of rows) {
    const k = grupo(r);
    const g = porGrupo[k] || (porGrupo[k] = { n: 0, of: 0, adj: 0, nAdj: 0, ahorros: [] });
    g.n++;
    g.of += r.monto_oficial || 0;
    if (r.monto_adjudicado !== null && r.monto_adjudicado !== undefined) {
      g.adj += r.monto_adjudicado;
      g.nAdj++;
      if (r.monto_oficial) g.ahorros.push((r.monto_oficial - r.monto_adjudicado) / r.monto_oficial * 100);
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
    porDistrito, porEstado, porContratista, porMes, porTipo, porCategoria, porGrupo,
    rankingAhorro, tramosAhorro, minObrasRanking: MIN_OBRAS_RANKING,
    plazos,
    plazoMedio: mean(plazos),
    plazoMediano: median(plazos),
    nFinalizadas: rows.filter((r) => r.estado === "FINALIZADA").length,
    nDevueltas: rows.filter((r) => r.estado === "DEVUELTO").length,
    nEjecucion: rows.filter((r) => r.estado === "EN EJECUCION").length,
    nSinAdj: rows.filter((r) => r.estado === "SIN ADJUDICAR").length,
    nContratistas: Object.keys(porContratista).length,
    // sólo los distritos reales: las filas sin distrito son obras devueltas
    nLocalidades: new Set(rows.map((r) => distritoEfectivo(r))
      .filter((d) => d !== SIN_DISTRITO)).size,
    // base de los porcentajes por distrito y del bloque devuelto
    nDistritos: rows.filter((r) => distritoEfectivo(r) !== SIN_DISTRITO).length,
    devueltas: rows.filter((r) => distritoEfectivo(r) === SIN_DISTRITO),
    devueltasSinDistrito: rows.filter((r) => distritoEfectivo(r) === SIN_DISTRITO).length,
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
  Object.entries(m.porEstado).filter(([, v]) => v.n).sort((a, b) => b[1].n - a[1].n);
