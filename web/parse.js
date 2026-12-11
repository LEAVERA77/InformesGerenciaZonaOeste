/* ==========================================================================
   parse.js · Extractor del listado de obras (versión navegador)
   --------------------------------------------------------------------------
   Réplica en JavaScript de extractor/parse_pdf.py.

   El PDF es una tabla ancha donde una CELDA COMBINADA (N° de Expte, Concurso,
   RQM, OC, Fecha de carga) abarca varias sub-obras. Por eso cada fila se ancla
   en la columna "Código" (25P16M04 / MMTO / …) y las celdas combinadas se
   propagan hacia las filas del grupo.

   Se ejecuta 100 % en el navegador con pdf.js: el PDF no sale del equipo.
   ========================================================================== */

/* Límites de columna del PDF (en puntos), medidos sobre el archivo original. */
export const COLS = [
  ["expte",           0.0,   61.5],
  ["concurso",       61.5,   73.0],
  ["rqm",            73.0,   83.0],
  ["compras",        83.0,  105.0],
  ["oc",            105.0,  128.5],
  ["fecha_carga",   128.5,  141.8],
  ["distrito",      141.8,  154.0],
  ["codigo",        154.0,  164.0],
  ["estado",        164.0,  176.5],
  ["solicitado",    176.5,  208.3],
  ["direccion",     208.3,  366.5],
  ["nproy",         360.0,  381.2],
  ["descripcion",   381.2,  626.0],
  ["apertura",      626.0,  640.8],
  ["monto_oficial", 640.8,  653.0],
  ["contratista",   653.0,  697.8],
  ["monto_adjudicado", 697.8, 713.2],
  ["fecha_inicio",  713.2,  724.5],
  ["fecha_fin",     724.5,  736.7],
  ["fecha_recep",   736.7,  746.3],
  ["factura",       746.3,  900.0],
];

const SPAN_COLS = ["expte", "concurso", "rqm", "compras", "oc", "fecha_carga"];

const RE_EXPTE = /^\d{3}-\d{2}$/;
const RE_CODIGO = /^(?:\d{2}[A-Z]\d{2}[A-Z]\d{2}|\d{2}[A-Z]\d{5}|MMTO)$/i;
const RE_DATE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;
const RE_MONEY = /^\d{1,3}(?:\.\d{3})*,\d{2}$/;
const RE_JUNK = /[\uE000-\uF8FF\u200b-\u200f\u0000-\u0008\u000B\u000C\u000E-\u001F]/g;
const RE_OBS = /^(SE |NO SE |SE ADJUDICA POR|SE DEVUELVE|SE CIERRA|SE SOLICITA|NO SE PUEDE)/i;

const CANON_CONTRATISTAS = {
  "NORVIAL S.A.": "NORVIAL ARG S.A.",
  "NORVIAL ARG SA": "NORVIAL ARG S.A.",
  "ELECTRO RAM SA": "ELECTRO RAM",
  "ALEJANDRO MONTAÑEZ": "MONTAÑEZ ALEJANDRO",
};

/* ------------------------------------------------------------------ utils */
export const stripJunk = (s) => String(s || "").replace(RE_JUNK, "").trim();

const colForX = (x0) => {
  for (const [name, a, b] of COLS) if (x0 >= a && x0 < b) return name;
  return "otro";
};

export const money = (v) => {
  const s = stripJunk(v).replace(/\$/g, "").replace(/\s/g, "");
  if (!RE_MONEY.test(s)) return null;
  return parseFloat(s.replace(/\./g, "").replace(",", "."));
};

const toDateISO = (v) => {
  const m = RE_DATE.exec(String(v || "").trim());
  if (!m) return null;
  const [d, mo, y] = [parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10)];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
};

export const normKey = (s) =>
  String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim();

const R1 = (v) => Math.round(v * 10) / 10;

const joinWords = (ws) => {
  if (!ws || !ws.length) return "";
  const ord = [...ws].sort((a, b) => (R1(a.y0) - R1(b.y0)) || (a.x0 - b.x0));
  return stripJunk(ord.map((w) => w.text).join(" ")).replace(/\s+/g, " ").trim();
};

const joinLines = (ws) => {
  if (!ws || !ws.length) return "";
  const lines = new Map();
  for (const w of ws) {
    const k = R1(w.y0).toFixed(1);
    if (!lines.has(k)) lines.set(k, []);
    lines.get(k).push(w);
  }
  return [...lines.keys()].sort((a, b) => a - b)
    .map((k) => joinWords(lines.get(k))).join(" ")
    .replace(/\s+/g, " ").trim();
};

/* ------------------------------------------------------- 1) PDF → palabras */
/**
 * Extrae las palabras con sus coordenadas de cada página usando pdf.js.
 * @param {Uint8Array} data  bytes del PDF
 * @param {object} pdfjsLib  módulo pdf.js
 * @param {function} onPage  callback opcional (pagina, total)
 */
const PREFIJOS = new Set(["EXPTE", "CONCURSO", "RQM", "COMPRAS", "OC", "ADJ", "DIRECTA",
  "FECHA", "DE", "CARGA", "DISTRITO", "CODIGO", "ESTADO", "SOLICITADO", "POR", "DIRECCION",
  "N", "PROY", "DESCRIPCION", "APERTURA", "MONTO", "OFICIAL", "CONTRATISTA", "ADJUDICADO",
  "INICIO", "FIN", "RECEP", "FACTURA", "NRO"]);

/** Une tokens que en realidad son un solo dato (p. ej. "25P16M04" + "CODIGO"). */
function mergeGlued(txt) {
  const t = String(txt || "").trim();
  const m = /^(\S+)\s+([A-ZÁÉÍÓÚÑ]{4,})$/.exec(t);
  if (m) {
    const primero = m[1], segundo = m[2].toUpperCase();
    const datos = /\d/.test(primero) || primero === "MMTO";
    if (datos && PREFIJOS.has(segundo)) return [primero];
  }
  return t.split(/\s+/).filter(Boolean);
}

export async function readWords(data, pdfjsLib, onPage) {
  const doc = await pdfjsLib.getDocument({ data, isEvalSupported: false }).promise;
  const words = [];
  for (let pno = 0; pno < doc.numPages; pno++) {
    const page = await doc.getPage(pno + 1);
    const tc = await page.getTextContent();

    for (const item of tc.items) {
      const txt = stripJunk(item.str);
      if (!txt) continue;
      const [a, b, c, d, e, f] = item.transform;
      const x0 = e;
      const y1 = f;                       // línea base (coordenada Y del texto)
      const alto = Math.abs(d) || Math.abs(b) || 6;
      const ancho = item.width || txt.length * 2.2;
      // Se usa la separación por espacios que trae cada ítem y se descartan
      // los rótulos de columna que pdf.js a veces anexa al dato ("25P16M04 CODIGO").
      const partes = mergeGlued(txt);
      // Posición estimada de cada palabra: se reparte el ancho del ítem en
      // proporción a la cantidad de caracteres (así «normalizar» no cae en la
      // columna de al lado como pasaría con un reparto uniforme).
      const totalChars = partes.reduce((a, p) => a + p.length, 0) || 1;
      const porChar = ancho / totalChars;
      let cursor = x0;
      const esTexto = ancho > 55 && !RE_MONEY.test(partes.join("").replace(/\./g, ""))
        && !partes.some((p) => RE_MONEY.test(p) || RE_DATE.test(p));
      for (const p of partes) {
        const w = porChar * p.length;
        words.push({
          page: pno,
          x0: cursor,
          // Los ítems anchos de texto (descripción que desborda a las columnas
          // vecinas) se anclan a la columna Descripción.
          x1: cursor + w,
          y0: y1,
          y1: y1 + alto,
          text: p,
          forzar: esTexto && x0 > 200 && x0 < 700 && cursor < 700 ? "descripcion" : null,
        });
        cursor += w;
      }
    }
    if (onPage) onPage(pno + 1, doc.numPages);
  }
  // La franja con los títulos de columna (página 1) está por encima de la
  // primera fila real (el ancla con mayor Y de esa página). Se descarta sin
  // suponer la orientación del eje Y.
  const anclasP0 = words.filter((w) => w.page === 0
    && colForX(w.x0) === "codigo" && RE_CODIGO.test(w.text));
  const yTope = anclasP0.reduce((max, w) => Math.max(max, w.y0), -Infinity);
  const limpias = Number.isFinite(yTope)
    ? words.filter((w) => !(w.page === 0 && w.y0 > yTope + 2.5))
    : words;

  return { words: limpias, pages: doc.numPages };
}

/* ------------------------------------------------- 2) palabras → filas */
function splitRows(words) {
  // Mismo criterio que extractor/parse_pdf.py: las palabras se ordenan por Y
  // REAL (en pdf.js la Y crece hacia arriba, así que el orden de lectura es
  // descendente y las anclas van de arriba hacia abajo).
  const ord = [...words].sort((a, b) => (a.page - b.page) || (b.y0 - a.y0) || (a.x0 - b.x0));
  ord.forEach((w) => { w.c = w.forzar || colForX(w.x0); });

  const anchors = ord.filter((w) => w.c === "codigo" && RE_CODIGO.test(w.text));
  const rows = anchors.map((a) => ({ page: a.page, y0: a.y0, words: [], anchor: a }));

  // Cada palabra va a la última ancla que está por encima suyo (Y mayor o igual)
  // en su misma página. Así las celdas combinadas quedan en la primera sub-fila
  // del grupo, igual que en la versión Python.
  const byPage = new Map();
  for (const r of rows) {
    if (!byPage.has(r.page)) byPage.set(r.page, []);
    byPage.get(r.page).push(r);
  }
  for (const [pno, prow] of byPage) {
    for (const w of ord) {
      if (w.page !== pno) continue;
      let target = null;
      for (const r of prow) {
        if (w.y0 <= r.y0 + 1.0) target = r;
        else break;                       // las anclas ya están ordenadas
      }
      if (!target) target = pno === 0 ? prow[0] : null;
      if (target) target.words.push(w);
    }
  }

  // Palabras que quedan al tope de una página: son la continuación de la
  // última fila de la página anterior.
  const paginas = [...byPage.keys()].sort((a, b) => a - b);
  for (let i = 1; i < paginas.length; i++) {
    const act = byPage.get(paginas[i]), prev = byPage.get(paginas[i - 1]);
    const primera = act[0];
    const sobrantes = primera.words.filter((w) => w.y0 > primera.y0 + 1.0);
    if (sobrantes.length && prev.length) {
      primera.words = primera.words.filter((w) => !sobrantes.includes(w));
      prev[prev.length - 1].words.push(...sobrantes);
    }
  }

  // Orden del documento: de arriba hacia abajo (Y descendente).
  rows.sort((a, b) => (a.page - b.page) || (b.y0 - a.y0));
  return rows;
}

/* ----------------------------------------------------- 3) fila → campos */
function groupCells(r) {
  const span = {}, own = {};
  for (const c of SPAN_COLS) span[c] = [];
  for (const w of r.words) {
    if (SPAN_COLS.includes(w.c)) span[w.c].push(w);
    else (own[w.c] = own[w.c] || []).push(w);
  }
  return { span, own };
}

const isEmpty = (v) => v === null || v === undefined || v === "" || v === 0 || v === "-";

function propagate(rows) {
  // 1) Las celdas combinadas a veces escriben su texto entre dos sub-filas:
  //    si una fila quedó sin expte, se toma el de la fila más cercana que lo tenga.
  for (let i = 0; i < rows.length; i++) {
    if (rows[i]._span.expte) continue;
    for (const d of [1, 2, 3]) {
      const antes = rows[i - d], despues = rows[i + d];
      const cand = (antes && antes._span.expte && Math.abs(antes.y0 - rows[i].y0) <= 3.2 * d) ? antes
        : (despues && despues._span.expte && Math.abs(despues.y0 - rows[i].y0) <= 3.2 * d) ? despues : null;
      if (cand) { rows[i]._span.expte = cand._span.expte; break; }
    }
  }

  let last = {};
  for (const r of rows) {
    const span = r._span;
    r._spanOut = {};
    if (span.expte) {
      if (span.expte !== last.expte) last = {};     // grupo nuevo
    } else if (last.expte) {
      span.expte = last.expte;                       // fila de continuación
    }
    // Distrito: se hereda hacia abajo, salvo cuando la fila tiene estado
    // DEVUELTO y la celda quedó en blanco: ese blanco es el dato del listado.
    const estadoFila = String(r._span?.estado || "").trim() ||
      (r._own?.estado ? joinWords(r._own.estado) : "");
    const propio = r._own?.distrito ? joinWords(r._own.distrito).trim() : "";
    if (/^devuelt/i.test(estadoFila) && !propio) {
      span._distrito = "";
      r._distritoVacio = true;
    } else if (span._distrito) last.distrito = span._distrito;
    else if (last.distrito) span._distrito = last.distrito;

    for (const c of SPAN_COLS) {
      if (!isEmpty(span[c])) last[c] = span[c];
      r._spanOut[c] = last[c];
    }
    r._spanOut.expte = span.expte || last.expte;
    r._spanOut._distrito = r._distritoVacio ? "" : (span._distrito || last.distrito);
  }
}

const firstMoney = (ws) => {
  if (!ws) return null;
  for (const w of [...ws].sort((a, b) => a.y0 - b.y0)) {
    const m = money(w.text);
    if (m !== null) return m;
  }
  return null;
};

const firstDate = (ws) => {
  if (!ws) return null;
  for (const w of [...ws].sort((a, b) => a.y0 - b.y0)) {
    const d = toDateISO(w.text);
    if (d) return d;
  }
  return null;
};

function buildRecord(r) {
  const own = r._own, span = r._spanOut;
  const txt = (c) => joinWords(own[c] || []);

  let nproy = txt("nproy");
  let desc = joinLines(own.descripcion || []);
  if (desc && nproy && desc.startsWith(nproy)) {
    desc = desc.slice(nproy.length).trim();
  } else if (desc) {
    const m = /^(\d{4,6}[A-Z]?)\b/.exec(desc);
    desc = desc.replace(/^\d{4,6}[A-Z]?\s+/, "");
    if (!nproy && m) nproy = m[1];
  }

  const codigo = txt("codigo").toUpperCase();
  const rec = {
    expte: span.expte || "",
    distrito_vacio: !!r._distritoVacio,
    concurso: span.concurso || "",
    rqm: span.rqm || "",
    concurso_compras: span.compras || "",
    oc: span.oc || "",
    fecha_carga: span.fecha_carga || null,
    distrito: (r._distritoVacio ? "" : (txt("distrito") || span._distrito || "")).replace(/\s+/g, " ").replace(/^[-\s]+|[-\s]+$/g, ""),
    codigo,
    tipo: codigo.startsWith("MM") ? "Mantenimiento" : "Obra mandatoria",
    estado: txt("estado").replace(/\s+/g, " ").replace(/^[-\s]+|[-\s]+$/g, ""),
    solicitado_por: txt("solicitado"),
    direccion: txt("direccion"),
    nproy,
    descripcion: desc.replace(/\s+/g, " ").trim(),
    apertura: firstDate(own.apertura),
    monto_oficial: firstMoney(own.monto_oficial),
    contratista: txt("contratista"),
    monto_adjudicado: firstMoney(own.monto_adjudicado),
    fecha_inicio: firstDate(own.fecha_inicio),
    fecha_fin: firstDate(own.fecha_fin),
    fecha_recepcion: firstDate(own.fecha_recep),
    factura: txt("factura"),
    observacion: "",
  };
  return Object.assign(rec, derived(rec));
}

function derived(r) {
  const of = r.monto_oficial, adj = r.monto_adjudicado;
  let dif = null, pct = null;
  if (of && adj !== null && adj !== undefined) {
    dif = Math.round((of - adj) * 100) / 100;
    pct = of ? Math.round(((of - adj) / of) * 10000) / 100 : null;
  }
  let plazo = null;
  if (r.fecha_inicio && r.fecha_fin) {
    const a = Date.parse(r.fecha_inicio), b = Date.parse(r.fecha_fin);
    if (!isNaN(a) && !isNaN(b)) plazo = Math.round((b - a) / 86400000);
  }
  return {
    diferencia: dif,
    ahorro_pct: pct,
    plazo_dias: plazo,
    mes_carga: r.fecha_carga ? r.fecha_carga.slice(0, 7) : null,
    anio_carga: r.fecha_carga ? r.fecha_carga.slice(0, 4) : null,
  };
}

/* ------------------------------------------------- 4) normalizaciones */
function normalize(recs) {
  for (const r of recs) {
    const e = normKey(r.estado);
    if (e.startsWith("FINALIZ")) r.estado = "FINALIZADA";
    else if (e.startsWith("DEVUELT") || e.startsWith("SE DEVUELVE")) r.estado = "DEVUELTO";
    else if (e.startsWith("SIN ADJUD")) r.estado = "SIN ADJUDICAR";
    else if (e.startsWith("EN EJEC")) r.estado = "EN EJECUCION";
    else if (e.startsWith("ADJUDIC")) r.estado = "ADJUDICADA";
    else if (e) r.estado = e;

    const d = normKey(r.distrito);
    if (d.startsWith("MARIA GRANDE")) r.distrito = "María Grande";
    else if (d.startsWith("PARANA")) r.distrito = "Paraná";
    else if (d.startsWith("NOGOYA")) r.distrito = "Nogoyá";
    else if (d.startsWith("VICTORIA")) r.distrito = "Victoria";

    let c = r.contratista.replace(/\s+/g, " ").trim();
    if (RE_OBS.test(c) && r.monto_adjudicado === null) {
      r.observacion = c;
      c = "";
    }
    r.contratista = CANON_CONTRATISTAS[c.toUpperCase()] || c;
  }
  return recs;
}

/* ----------------------------------------------------------- 5) API */
/**
 * Procesa el PDF completo y devuelve { obras, meta }.
 */
export async function parsePdf(data, pdfjsLib, onProgress, nombreArchivo = "") {
  const { words, pages } = await readWords(data, pdfjsLib, (p, t) => {
    if (onProgress) onProgress("lectura", p, t);
  });
  const rows = splitRows(words);

  for (const r of rows) {
    const { span, own } = groupCells(r);
    r._own = own;
    r._span = {};
    for (const c of SPAN_COLS) r._span[c] = joinWords(span[c] || []);
    r._span._distrito = joinWords((own.distrito || []));
  }

  // limpieza de ruido en celdas combinadas
  for (const r of rows) {
    const s = r._span;
    if (!RE_EXPTE.test(s.expte)) s.expte = "";
    for (const c of ["concurso", "rqm", "compras", "oc"]) {
      if (!/^[\w\d/-]+$/.test(s[c] || "")) s[c] = "";
    }
    s.fecha_carga = toDateISO(s.fecha_carga) || "";
  }

  propagate(rows);
  const obras = normalize(rows.map(buildRecord));
  obras.sort((a, b) => (a.expte || "").localeCompare(b.expte || "")
    || (a.nproy || "").localeCompare(b.nproy || ""));

  const meta = {
    archivo: nombreArchivo,
    paginas: pages,
    filas_pdf: rows.length,
    cantidad_subobras: obras.length,
    cantidad_expedientes: new Set(obras.map((o) => o.expte).filter(Boolean)).size,
  };
  return { obras, meta };
}
