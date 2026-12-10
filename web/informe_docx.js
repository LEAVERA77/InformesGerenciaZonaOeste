/* ==========================================================================
   informe_docx.js · Informe Word A4 en el navegador
   --------------------------------------------------------------------------
   Réplica de exportar_docx.py usando la librería `docx` (vendor/docx.iife.js)
   y Chart.js para los gráficos.

   · Hoja A4, márgenes 2 cm; anexo en A4 horizontal
   · Encabezado: «ENERSA - Gerencia Zona Oeste (año)»
   · Pie de página: «Página X de Y» (campos PAGE / NUMPAGES)
   ========================================================================== */

import {
  money, mm, pct, num, fechaAR, corta, metrics, detectarAnio,
  ETIQUETA_ESTADO, COLOR_ESTADO, COLOR_TIPO, PALETA, MESES,
  CATEGORIAS, CATEGORIAS_DISTRIBUCION, GRUPOS, GRUPO_COLOR, CATEGORIA_COLOR, CAT_LABEL,
  categoria, grupo, motivoCorto,
  distOrdenado, estadoOrdenado,
} from "./metrics.js";

const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType,
  AlignmentType, BorderStyle, ShadingType, HeadingLevel, PageOrientation,
  ImageRun, Header, Footer, VerticalAlign, TabStopType, SimpleField,
} = window.docx;

const AZUL = "0B2A5B";
const AZUL_CLARO = "DCE8FA";
const GRIS_TXT = "4B5563";
const GRIS_FILA = "F5F7FB";
const BORDE = "D6DEEA";
const FUENTE = "Calibri";

/* Anchos útiles en cm */
const ANCHO_V = 17.0;    // A4 vertical: 21 - 2 - 2
const ANCHO_H = 25.7;    // A4 horizontal: 29.7 - 2 - 2

const media = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const cmTw = (cm) => Math.round(cm * 567);   // twips

/* --------------------------------------------------------------- gráficos */
/** Dibuja un gráfico con Chart.js fuera de pantalla y devuelve el PNG (Uint8Array). */
function chartPNG(cfg, anchoPx, altoPx, dibujarDespues = null) {
  const canvas = document.createElement("canvas");
  canvas.width = anchoPx;
  canvas.height = altoPx;
  const chart = new window.Chart(canvas, {
    ...cfg,
    plugins: dibujarDespues ? [{
      id: "etiquetasPropias",
      afterDatasetsDraw(c) { dibujarDespues(c, canvas); },
    }] : (cfg.plugins || []),
    options: {
      ...cfg.options,
      responsive: false,
      animation: false,
      devicePixelRatio: 2,
      plugins: {
        ...(cfg.options?.plugins || {}),
        legend: { ...(cfg.options?.plugins?.legend || {}), display: cfg.options?.plugins?.legend?.display ?? false },
      },
    },
  });
  const url = chart.toBase64Image("image/png", 1);
  chart.destroy();
  const b64 = url.split(",")[1];
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const grafBarrasH = (items, formador = null, anchoCm = ANCHO_V) => {
  const conEtiquetas = items.some((i) => i.texto);
  const mayor = Math.max(...items.map((i) => Math.abs(i.value) || 0), 1);
  const px = Math.round(anchoCm / 2.54 * 96);
  const alto = Math.max(120, items.length * 34 + 46);
  const dibujar = (chart) => {
    const ctx = chart.ctx;
    const escala = chart.scales.x;
    ctx.save();
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.font = "700 11.5px system-ui, sans-serif";
    ctx.fillStyle = "#1c2333";
    const barras = chart.getDatasetMeta(0).data;
    items.forEach((item, k) => {
      if (!item.texto || !barras[k]) return;
      ctx.fillText(item.texto, escala.getPixelForValue(item.value) + 8, barras[k].y);
    });
    ctx.restore();
  };
  return chartPNG({
    type: "bar",
    data: {
      labels: items.map((i) => corta(i.label, 30)),
      datasets: [{ data: items.map((i) => i.value), backgroundColor: items.map((i) => i.color), borderRadius: 5 }],
    },
    options: {
      indexAxis: "y",
      layout: { padding: { right: 8 } },
      scales: {
        x: {
          display: !!formador,
          beginAtZero: true,
          suggestedMax: conEtiquetas ? mayor * 1.35 : undefined,
          ticks: { font: { size: 9 }, color: "#6B7280", maxTicksLimit: 5, callback: formador || undefined },
          grid: { color: "#EEF1F6" },
        },
        y: { ticks: { font: { size: 11 }, color: "#374151" }, grid: { display: false } },
      },
      plugins: { tooltip: { enabled: false } },
    },
  }, px, alto, conEtiquetas ? dibujar : null);
};

/**
 * Dona con el valor y el porcentaje dentro-o-junto a cada porción.
 * Se dibuja en un lienzo cuadrado (estable en Word) y con la leyenda a la
 * derecha; así queda siempre encuadrada sin importar cuántas categorías haya.
 */
const grafDona = (items, opciones = {}) => {
  const {
    leyenda = true, anchoCm = 12.0, formador = (i, total) => num(i.value),
    detalle = null, total = items.reduce((a, i) => a + i.value, 0),
  } = opciones;
  const alto = Math.round((anchoCm / 2.54 * 96) * 0.78);
  return chartPNG({
    type: "doughnut",
    data: {
      labels: items.map((i) => i.label),
      datasets: [{
        data: items.map((i) => i.value),
        backgroundColor: items.map((i) => i.color),
        borderWidth: 2, borderColor: "#fff",
      }],
    },
    options: {
      cutout: "55%",
      radius: "82%",
      layout: { padding: { top: 6, bottom: 6, left: 4, right: 4 } },
      plugins: {
        legend: {
          display: leyenda, position: "right",
          labels: { boxWidth: 11, boxHeight: 11, padding: 9, font: { size: 10.5 }, color: "#374151" },
        },
        tooltip: { enabled: false },
      },
    },
  }, Math.round(anchoCm / 2.54 * 96), alto, (chart) => {
    // Valor y porcentaje en cada porción (dibujo propio, sin plugins externos).
    const { ctx } = chart;
    const meta = chart.getDatasetMeta(0);
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    meta.data.forEach((arco, i) => {
      const valor = chart.data.datasets[0].data[i];
      if (!valor) return;
      const p = valor / total * 100;
      const ang = (arco.startAngle + arco.endAngle) / 2;
      if (p >= 8) {
        const r = (arco.innerRadius + arco.outerRadius) / 2;
        const x = arco.x + Math.cos(ang) * r;
        const y = arco.y + Math.sin(ang) * r;
        ctx.fillStyle = "#fff";
        ctx.font = "700 13px system-ui, sans-serif";
        ctx.fillText(num(valor), x, y - 8);
        ctx.font = "600 10.5px system-ui, sans-serif";
        ctx.fillText(pct(p, p >= 10 ? 0 : 1), x, y + 8);
      } else {
        const r = arco.outerRadius + 22;
        const x = arco.x + Math.cos(ang) * r;
        const y = arco.y + Math.sin(ang) * r;
        ctx.fillStyle = "#475569";
        ctx.font = "700 10px system-ui, sans-serif";
        ctx.fillText(`${num(valor)} · ${pct(p, 1)}`, x, y);
      }
    });
    ctx.restore();
  });
};

/** Tramos de ahorro: barras verticales con la cantidad sobre cada barra. */
const grafTramos = (tramos, anchoCm = ANCHO_V) => {
  const px = Math.round(anchoCm / 2.54 * 96);
  return chartPNG({
    type: "bar",
    data: {
      labels: tramos.map((t) => t.etiqueta),
      datasets: [{ data: tramos.map((t) => t.n), backgroundColor: tramos.map((t) => t.color), borderRadius: 5 }],
    },
    options: {
      layout: { padding: { top: 16 } },
      scales: {
        x: { ticks: { font: { size: 9.5 }, color: "#374151" }, grid: { display: false } },
        y: { beginAtZero: true, ticks: { precision: 0, font: { size: 9 }, color: "#6B7280" }, grid: { color: "#EEF1F6" } },
      },
      plugins: { tooltip: { enabled: false } },
    },
  }, px, Math.round(px * 0.40), (chart) => {
    // Cantidad sobre cada barra (sin depender de plugins externos).
    const { ctx } = chart;
    const meta = chart.getDatasetMeta(0);
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.font = "700 13px system-ui, sans-serif";
    ctx.fillStyle = "#1c2333";
    meta.data.forEach((barra, i) => {
      const v = chart.data.datasets[0].data[i];
      if (!v) return;
      ctx.fillText(num(v), barra.x, barra.y - 8);
    });
    ctx.restore();
  });
};

const grafBarrasV = (items, anchoCm = ANCHO_V) => {
  const px = Math.round(anchoCm / 2.54 * 96);
  return chartPNG({
    type: "bar",
    data: {
      labels: items.map((i) => i.label),
      datasets: [{ data: items.map((i) => i.value), backgroundColor: items.map((i) => i.color), borderRadius: 4 }],
    },
    options: {
      scales: {
        x: { ticks: { font: { size: 10 }, color: "#374151" }, grid: { display: false } },
        y: { beginAtZero: true, ticks: { precision: 0, font: { size: 10 } }, grid: { color: "#EEF1F6" } },
      },
    },
  }, px, Math.round(px * 0.42));
};

const grafComparacion = (oficial, adjudicado) => {
  const px = Math.round(ANCHO_V / 2.54 * 96);
  const valores = [oficial, adjudicado, oficial - adjudicado];
  const textos = valores.map((v) => "$ " + mm(v));
  const dibujar = (chart) => {
    const ctx = chart.ctx;
    const escala = chart.scales.x;
    const barras = chart.getDatasetMeta(0).data;
    ctx.save();
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.font = "700 12px system-ui, sans-serif";
    ctx.fillStyle = "#1c2333";
    barras.forEach((barra, k) => {
      ctx.fillText(textos[k], escala.getPixelForValue(valores[k]) + 8, barra.y);
    });
    ctx.restore();
  };
  return chartPNG({
    type: "bar",
    data: {
      labels: ["Monto oficial", "Monto adjudicado", "Ahorro"],
      datasets: [{ data: valores, backgroundColor: ["#6F42C1", "#198754", "#FD7E14"], borderRadius: 5 }],
    },
    options: {
      indexAxis: "y",
      scales: {
        x: {
          display: true, beginAtZero: true,
          suggestedMax: Math.max(...valores) * 1.25,
          ticks: { font: { size: 9 }, color: "#6B7280", maxTicksLimit: 4, callback: (v) => "$ " + mm(v) },
          grid: { color: "#EEF1F6" },
        },
        y: { ticks: { font: { size: 11 }, color: "#374151" }, grid: { display: false } },
      },
      plugins: { tooltip: { enabled: false } },
    },
  }, px, 150, dibujar);
};

/* ------------------------------------------------------------- Word utils */
const borde = { style: BorderStyle.SINGLE, size: 4, color: BORDE };
const bordesTodas = { top: borde, bottom: borde, left: borde, right: borde, insideHorizontal: borde, insideVertical: borde };
const sinBorde = {
  top: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
  bottom: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
  left: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
  right: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
  insideHorizontal: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
  insideVertical: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
};

function parrafo(texto, opts = {}) {
  return new Paragraph({
    alignment: opts.align || AlignmentType.LEFT,
    spacing: { before: opts.before ?? 0, after: opts.after ?? 60 },
    children: [new TextRun({
      text: String(texto ?? ""),
      bold: !!opts.bold,
      italics: !!opts.italic,
      size: Math.round((opts.size || 10) * 2),
      color: opts.color || "1C2333",
      font: FUENTE,
    })],
  });
}

function seccion(numero, texto) {
  return new Paragraph({
    spacing: { before: 240, after: 90 },
    keepNext: true,
    border: { bottom: { style: BorderStyle.SINGLE, size: 8, color: "0D6EFD", space: 2 } },
    children: [new TextRun({
      text: `${numero} · ${texto}`.toUpperCase(),
      bold: true, size: 22, color: AZUL, font: FUENTE,
    })],
  });
}

function subtitulo(texto) {
  return new Paragraph({
    spacing: { before: 140, after: 60 },
    keepNext: true,
    children: [new TextRun({ text: texto, bold: true, size: 20, font: FUENTE })],
  });
}

function notaFigura(texto) {
  return new Paragraph({
    spacing: { before: 40, after: 160 },
    children: [new TextRun({ text: texto, italics: true, size: 16, color: GRIS_TXT, font: FUENTE })],
  });
}

function imagen(png, anchoCm, altoCm) {
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 80, after: 40 },
    children: [new ImageRun({
      type: "png",
      data: png,
      transformation: { width: Math.round(anchoCm * 37.795), height: Math.round(altoCm * 37.795) },
    })],
  });
}

function celda(texto, { bold = false, size = 8.5, color, align = AlignmentType.LEFT, fill } = {}) {
  return new TableCell({
    shading: fill ? { type: ShadingType.CLEAR, color: "auto", fill } : undefined,
    margins: { top: 30, bottom: 30, left: 60, right: 60 },
    verticalAlign: VerticalAlign.CENTER,
    children: [new Paragraph({
      alignment: align,
      spacing: { before: 0, after: 0 },
      children: [new TextRun({
        text: String(texto ?? ""), bold, size: Math.round(size * 2),
        color: color || "1C2333", font: FUENTE,
      })],
    })],
  });
}

function tabla(headers, filas, anchos, alinear = [], size = 8.5, limite = 40) {
  const totalCm = anchos.reduce((a, b) => a + b, 0);
  const escala = totalCm > 0 ? 1 : 1;
  const anchosTw = anchos.map((w) => cmTw(w * escala));

  const filaHeader = new TableRow({
    tableHeader: true,
    cantSplit: true,
    children: headers.map((h, i) => celda(h, {
      bold: true, size: size - 0.5, color: AZUL, fill: AZUL_CLARO,
      align: alinear[i] === "r" ? AlignmentType.RIGHT : AlignmentType.LEFT,
    })),
  });

  const filasDoc = filas.map((f, n) => new TableRow({
    cantSplit: true,
    children: f.map((v, i) => {
      let texto = v;
      const lim = Array.isArray(limite) ? limite[i] : limite;
      if (typeof v === "string" && alinear[i] !== "r" && lim) texto = corta(v, lim);
      return celda(texto, {
        size,
        align: alinear[i] === "r" ? AlignmentType.RIGHT : AlignmentType.LEFT,
        fill: n % 2 === 1 ? GRIS_FILA : undefined,
      });
    }),
  }));

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    columnWidths: anchosTw,
    borders: bordesTodas,
    rows: [filaHeader, ...filasDoc],
  });
}

/** Encabezado: membrete de la gerencia con el año del informe. */
function encabezado(anio) {
  return new Header({
    children: [new Paragraph({
      border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: "0D6EFD", space: 3 } },
      children: [new TextRun({
        text: `ENERSA - Gerencia Zona Oeste (${anio})`,
        bold: true, size: 18, color: AZUL, font: FUENTE,
      })],
    })],
  });
}

/** Pie: fecha a la izquierda y «Página X de Y» alineado a la derecha. */
function pie(anchoUtilCm) {
  return new Footer({
    children: [new Paragraph({
      tabStops: [{ type: TabStopType.RIGHT, position: cmTw(anchoUtilCm) }],
      children: [
        new TextRun({
          text: `Informe de obras · ${new Date().toLocaleDateString("es-AR")}`,
          size: 16, color: GRIS_TXT, font: FUENTE,
        }),
        new TextRun({ text: "\t", size: 16 }),
        new TextRun({ text: "Página ", size: 16, color: GRIS_TXT, font: FUENTE }),
        campo("PAGE"),
        new TextRun({ text: " de ", size: 16, color: GRIS_TXT, font: FUENTE }),
        campo("NUMPAGES"),
      ],
    })],
  });
}

/** Campo de Word (PAGE / NUMPAGES) para la numeración del pie. */
function campo(instr) {
  // SimpleField va como hijo del párrafo; envolverlo en un TextRun genera un
  // XML inválido (w:r dentro de w:r) y Word muestra el pie vacío.
  return new SimpleField(instr, "1");
}

/* ------------------------------------------------------------------ API */
export async function buildDocx(rows, meta, opciones = {}) {
  const m = metrics(rows);
  const anio = detectarAnio(rows, meta);
  const dist = distOrdenado(m);
  const est = estadoOrdenado(m);
  const titulo = `Informe de obras · Gerencia Zona Oeste (${anio})`;
  const conAnexo = opciones.anexo !== false;   // el anexo es opcional

  const secciones = [];

  /* ----------------------------------------------------- portada */
  const fichas = [
    ["OBRAS / SUB-OBRAS", `${m.n}`, `${m.nExpedientes} expedientes · ${m.nLocalidades} distritos`],
    ["MONTO OFICIAL", money(m.totOf), "valor de referencia licitado"],
    ["MONTO ADJUDICADO", money(m.totAdj), `${m.nConAdj} obras con adjudicación`],
    ["AHORRO TOTAL", money(m.difTotal), `${pct(m.difPct)} del monto oficial`],
    ["AHORRO MEDIO", pct(m.ahorroMedio), `mediana ${pct(m.ahorroMediano)} por obra`],
    ["PLAZO MEDIO", m.plazoMedio ? `${Math.round(m.plazoMedio)} días` : "—",
      m.plazoMediano ? `mediana ${Math.round(m.plazoMediano)} días` : "sin datos"],
  ];

  const tablaFichas = new Table({
    width: { size: 90, type: WidthType.PERCENTAGE },
    alignment: AlignmentType.CENTER,
    borders: sinBorde,
    rows: [0, 2, 4].map((i) => new TableRow({
      children: [0, 1].map((j) => {
        const [lab, val, det] = fichas[i + j];
        return new TableCell({
          shading: { type: ShadingType.CLEAR, color: "auto", fill: "F7FAFF" },
          margins: { top: 80, bottom: 80, left: 120, right: 120 },
          children: [
            new Paragraph({ children: [new TextRun({ text: lab, bold: true, size: 15, color: GRIS_TXT, font: FUENTE })] }),
            new Paragraph({
              spacing: { before: 20 },
              children: [new TextRun({ text: val, bold: true, size: 26, font: FUENTE })],
            }),
            new Paragraph({
              spacing: { after: 40 },
              children: [new TextRun({ text: det, size: 15, color: GRIS_TXT, font: FUENTE })],
            }),
          ],
        });
      }),
    })),
  });

  const pngPortada = grafDona(
    dist.map(([k, v], i) => ({ label: k, value: v.n, color: PALETA[i % PALETA.length] })),
    { leyenda: false, anchoCm: 10.5 });

  const PROP_A4 = {
    page: {
      size: { width: cmTw(21.0), height: cmTw(29.7) },
      margin: { top: cmTw(2.0), bottom: cmTw(1.8), left: cmTw(2.0), right: cmTw(2.0),
        header: cmTw(1.0), footer: cmTw(0.9) },
    },
  };

  /* ------------------------------------------- carátula (1.ª página) */
  // Cuando el informe abarca un solo distrito se indica en el título/portada.
  const distritos = Array.isArray(opciones.distritos) ? opciones.distritos : null;
  const unDistrito = distritos && distritos.length === 1 ? distritos[0] : null;
  const tituloInforme = unDistrito
    ? `Informe de obras · Distrito ${unDistrito}`
    : (opciones.titulo || "Informe de obras");
  // Los párrafos vacíos no sirven para separar: se usa espaciado real.
  const lineaCaratula = (texto, opts = {}) => new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: {
      before: Math.round((opts.antes || 0) * 20),
      after: Math.round((opts.despues || 0) * 20),
      line: Math.round((opts.interlineado || 26) * 20),
      lineRule: "atLeast",
    },
    children: [new TextRun({
      text: texto,
      bold: !!opts.bold,
      size: Math.round((opts.size || 12) * 2),
      color: opts.color || "1C2333",
      font: FUENTE,
    })],
  });

  secciones.push({
    properties: PROP_A4,
    children: [
      lineaCaratula("ENERSA", { size: 34, bold: true, color: AZUL, antes: 120 }),
      lineaCaratula("Gerencia Zona Oeste", { size: 22, bold: true, color: "0D6EFD", despues: 14 }),
      lineaCaratula(tituloInforme.toUpperCase(), { size: 24, bold: true, antes: 22 }),
      lineaCaratula(`Ejercicio ${anio}`, { size: 14, color: GRIS_TXT, antes: 6 }),
      ...(distritos && distritos.length && !unDistrito
        ? [lineaCaratula(`Distritos: ${distritos.join(" · ")}`, { size: 12, color: GRIS_TXT, antes: 6 })]
        : []),
      lineaCaratula("Distritos, estados, montos oficiales y adjudicados, contratistas y plazos",
        { size: 10.5, color: GRIS_TXT, antes: 110 }),
      lineaCaratula(`${m.n} sub-obras · ${m.nExpedientes} expedientes`,
        { size: 11, bold: true, color: AZUL, antes: 8 }),
      lineaCaratula(`Fuente: ${meta.archivo || "listado de obras"}`,
        { size: 8.5, color: GRIS_TXT, antes: 100 }),
      lineaCaratula(`Generado el ${new Date().toLocaleDateString("es-AR", { dateStyle: "long" })}`,
        { size: 8.5, color: GRIS_TXT, antes: 4 }),
    ],
  });

  /* --------------------------------------- portada de indicadores */
  secciones.push({
    properties: { ...PROP_A4, type: "nextPage" },
    children: [
      parrafo("ENERSA", { align: AlignmentType.CENTER, bold: true, size: 30, color: AZUL, before: 700, after: 60 }),
      parrafo(`Gerencia Zona Oeste (${anio})`, { align: AlignmentType.CENTER, bold: true, size: 22, color: "0D6EFD", after: 40 }),
      parrafo(tituloInforme, { align: AlignmentType.CENTER, size: 16, color: GRIS_TXT, after: 180 }),
      imagen(pngPortada, 10.5, 6.1),
      new Paragraph({ spacing: { before: 180 }, children: [] }),
      tablaFichas,
      parrafo(`Fuente: ${meta.archivo || "listado de obras"} · generado el ${new Date().toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" })}`,
        { align: AlignmentType.CENTER, size: 16, color: GRIS_TXT, before: 200 }),
    ],
  });

  /* ----------------------------------------------------- cuerpo */
  const cuerpo = [];

  // 1 · Resumen
  const topDist = dist[0] || ["—", { n: 0 }];
  const resumen =
    `El listado reúne ${m.n} sub-obras correspondientes a ${m.nExpedientes} expedientes, distribuidas en ` +
    `${m.nLocalidades} distritos de la Gerencia Zona Oeste. El monto oficial total asciende a ${money(m.totOf)} y el ` +
    `monto adjudicado a ${money(m.totAdj)}, con un ahorro global de ${money(m.difTotal)} (${pct(m.difPct)} del presupuesto ` +
    `oficial). El distrito con mayor cantidad de obras es ${topDist[0]} con ${topDist[1].n} sub-obras ` +
    `(${pct(topDist[1].n / m.n * 100)}). ` +
    (m.ahorroMedio !== null
      ? `Sobre las ${m.nConAdj} obras con adjudicación, el ahorro promedio por obra es de ${pct(m.ahorroMedio)} ` +
        `(mediana ${pct(m.ahorroMediano)}): ${m.nBajo} se adjudicaron por debajo del oficial y ${m.nSobre} por encima. `
      : "") +
    `En cuanto al avance, ${m.nFinalizadas} obras están finalizadas (${pct(m.nFinalizadas / m.n * 100)}), ` +
    `${m.nEjecucion} en ejecución, ${m.nDevueltas} devueltas por ofertas elevadas y ${m.nSinAdj} sin adjudicar.`;

  cuerpo.push(seccion("1", "Resumen ejecutivo"));
  cuerpo.push(parrafo(resumen, { size: 10, after: 160 }));
  cuerpo.push(tabla(["Indicador", "Valor", "Detalle"], [
    ["Obras / sub-obras", num(m.n), `${m.nExpedientes} expedientes · ${m.nLocalidades} distritos`],
    ["Monto oficial", money(m.totOf), "presupuesto de referencia"],
    ["Monto adjudicado", money(m.totAdj), `${m.nConAdj} obras con adjudicación`],
    ["Ahorro total", money(m.difTotal), `${pct(m.difPct)} del monto oficial`],
    ["Ahorro medio por obra", pct(m.ahorroMedio), `mediana ${pct(m.ahorroMediano)} · ${m.nConAdj} obras`],
    ["Obras finalizadas", num(m.nFinalizadas), pct(m.nFinalizadas / m.n * 100)],
    ["Plazo medio de ejecución", m.plazoMedio ? `${Math.round(m.plazoMedio)} días` : "—",
      m.plazoMediano ? `mediana ${Math.round(m.plazoMediano)} días · ${m.plazos.length} obras` : "sin datos"],
  ], [4.8, 3.7, 8.5], ["l", "r", "l"], 8.5, 52));

  // 2 · Distritos
  cuerpo.push(seccion("2", "Obras por distrito"));
  cuerpo.push(imagen(grafDona(
    dist.map(([k, v], i) => ({ label: k, value: v.n, color: PALETA[i % PALETA.length] })),
    { anchoCm: 13.0 }), 13.0, 10.0));
  cuerpo.push(notaFigura("Figura 1. Participación de cada distrito sobre el total de sub-obras."));
  cuerpo.push(subtitulo("Detalle por distrito"));
  cuerpo.push(tabla(
    ["Distrito", "Obras", "% obras", "Monto oficial", "% monto", "Monto adjudicado", "Ahorro", "% final."],
    dist.map(([k, v]) => [
      k, num(v.n), pct(v.n / m.n * 100), money(v.of), pct(v.of / m.totOf * 100),
      v.adj ? money(v.adj) : "—", pct(media(v.ahorros)), pct(v.nFin / v.n * 100),
    ]), [3.0, 1.4, 1.6, 2.9, 1.5, 2.9, 2.0, 1.7], ["l", "r", "r", "r", "r", "r", "r", "r"], 8, 24));
  cuerpo.push(notaFigura("Los porcentajes de ahorro se calculan sólo sobre obras con monto adjudicado."));

  const porOf = [...dist].sort((a, b) => b[1].of - a[1].of);
  cuerpo.push(imagen(grafBarrasH(porOf.map(([k, v], i) => ({ label: k, value: v.of, color: PALETA[i % PALETA.length], texto: "$ " + mm(v.of) })), (v) => "$ " + mm(v)), 16, Math.max(2.0, 0.62 * porOf.length + 1.0)));
  cuerpo.push(notaFigura("Figura 2. Importe licitado acumulado en cada distrito."));

  // 3 · Estados
  cuerpo.push(seccion("3", "Estado de las obras"));
  cuerpo.push(imagen(grafDona(est.map(([k, v], i) => ({
    label: ETIQUETA_ESTADO[k] || k, value: v.n, color: COLOR_ESTADO[k] || PALETA[i % PALETA.length],
  })), { anchoCm: 13.0 }), 13.0, 10.0));
  cuerpo.push(notaFigura("Figura 3. Distribución de las sub-obras según el estado informado."));
  cuerpo.push(tabla(["Estado", "Obras", "% obras", "Monto oficial", "Monto adjudicado", "Ahorro"],
    est.map(([k, v]) => [ETIQUETA_ESTADO[k] || k, num(v.n), pct(v.n / m.n * 100), money(v.of),
      v.adj ? money(v.adj) : "—", v.adj ? money(v.of - v.adj) : "—"]),
    [3.6, 1.7, 1.9, 3.4, 3.4, 3.0], ["l", "r", "r", "r", "r", "r"], 8.5, 24));

  const obs = {};
  rows.forEach((r) => { const mo = motivoCorto(r.observacion); if (mo) obs[mo] = (obs[mo] || 0) + 1; });
  if (Object.keys(obs).length) {
    cuerpo.push(subtitulo("Motivos de devolución / cierre de concurso"));
    Object.entries(obs).sort((a, b) => b[1] - a[1]).forEach(([k, v]) => {
      cuerpo.push(new Paragraph({
        bullet: { level: 0 },
        spacing: { after: 20 },
        children: [
          new TextRun({ text: `${k}: `, size: 18, font: FUENTE }),
          new TextRun({ text: `${v} ${v === 1 ? "obra" : "obras"}`, bold: true, size: 18, font: FUENTE }),
        ],
      }));
    });
  }

  const cols = est.map(([k]) => ETIQUETA_ESTADO[k] || k);
  const filasHeat = dist.map(([k, v]) => [k, ...cols.map((c) => {
    const ek = Object.keys(v.estados).find((e) => (ETIQUETA_ESTADO[e] || e) === c);
    return num(ek ? v.estados[ek] : 0);
  })]);
  cuerpo.push(subtitulo("Matriz distrito × estado (cantidad de obras)"));
  cuerpo.push(tabla(["Distrito", ...cols], filasHeat,
    [3.4, ...cols.map(() => 13.6 / Math.max(1, cols.length))],
    ["l", ...cols.map(() => "r")], 8.5, 24));

  // 4 · Oficial vs adjudicado
  cuerpo.push(seccion("4", "Monto oficial vs. monto adjudicado"));
  cuerpo.push(parrafo(
    `La diferencia entre el monto oficial y el adjudicado alcanza ${money(m.difTotal)}, equivalente al ${pct(m.difPct)} ` +
    `del monto oficial total. De las ${m.nConAdj} obras comparables, ${m.nBajo} se adjudicaron por debajo del presupuesto ` +
    `oficial, ${m.nSobre} por encima y ${m.nIgual} sin diferencia.`, { size: 10, after: 140 }));
  const ahorroDist = Object.entries(m.porDistrito)
    .map(([k, v]) => ({ label: k, value: Math.abs(media(v.ahorros) || 0), color: "#198754", txt: pct(media(v.ahorros)) }))
    .sort((a, b) => b.value - a.value);
  cuerpo.push(imagen(grafBarrasH(ahorroDist.map((d) => ({ ...d, texto: d.txt || pct(d.value) })), (v) => pct(v, 0)), 16, Math.max(2.0, 0.62 * ahorroDist.length + 1.0)));
  cuerpo.push(notaFigura("Figura 4. Promedio de (oficial − adjudicado) / oficial por distrito."));

  cuerpo.push(subtitulo("Mayores desvíos (negativo = adjudicado por encima del oficial)"));
  const desv = rows.filter((r) => r.ahorro_pct !== null).sort((a, b) => a.ahorro_pct - b.ahorro_pct).slice(0, 10);
  cuerpo.push(tabla(["Expte", "Distrito", "Contratista", "Monto oficial", "Monto adjudicado", "Desvío"],
    desv.map((r) => [r.expte, r.distrito, corta(r.contratista || "—", 26), money(r.monto_oficial),
      money(r.monto_adjudicado), pct(r.ahorro_pct)]),
    [1.6, 2.3, 4.6, 2.9, 2.9, 1.7], ["l", "l", "l", "r", "r", "r"], 7.8, 24));

  cuerpo.push(subtitulo("Cómo se reparte el ahorro entre las obras"));
  cuerpo.push(parrafo(
    `De las ${m.nConAdj} obras comparables, ${m.nBajo} se adjudicaron por debajo del presupuesto oficial, ` +
    `${m.nSobre} por encima y ${m.nIgual} sin diferencia. El siguiente gráfico agrupa las obras según el ` +
    `porcentaje de ahorro obtenido, para ver de un vistazo cuántas lograron cada nivel de mejora.`,
    { size: 10, after: 100 }));
  cuerpo.push(imagen(grafTramos(m.tramosAhorro), 16, 6.4));
  cuerpo.push(notaFigura("Figura 5. Cantidad de obras según el porcentaje de ahorro sobre el monto oficial."));

  // Ranking de empresas con mejor ahorro
  cuerpo.push(subtitulo("Ranking de empresas con mejor ahorro"));
  cuerpo.push(parrafo(
    `Empresas con ${m.minObrasRanking} o más obras comparables, ordenadas por el ahorro promedio ` +
    `respecto del precio oficial (${m.rankingAhorro.length} empresas calificadas).`,
    { size: 10, after: 100 }));
  if (m.rankingAhorro.length) {
    cuerpo.push(tabla(["#", "Empresa", "Obras", "Ahorro medio", "Ahorro acumulado", "Monto adjudicado"],
      m.rankingAhorro.slice(0, 10).map((r, i) => [
        String(i + 1), corta(r.contratista, 30), num(r.n), pct(r.ahorro),
        money(r.ahorroTotal), money(r.adj),
      ]),
      [0.9, 6.2, 1.7, 2.8, 3.4, 3.4], ["r", "l", "r", "r", "r", "r"], 8.5, 40));
    cuerpo.push(notaFigura("El ahorro acumulado es la suma de (oficial − adjudicado) de las obras de la empresa."));
    cuerpo.push(imagen(grafBarrasH(m.rankingAhorro.slice(0, 10).map((r, i) => ({
      label: `${r.contratista}`, value: Math.abs(r.ahorro), color: PALETA[i % PALETA.length],
      texto: pct(r.ahorro),
    })), (v) => pct(v, 0)), 16, Math.max(2.6, 0.62 * Math.min(10, m.rankingAhorro.length) + 0.9)));
    cuerpo.push(notaFigura("Figura 5b. Ahorro promedio por empresa respecto del precio oficial."));
  } else {
    cuerpo.push(parrafo("No hay empresas con suficientes obras comparables para armar el ranking.",
      { size: 10, italic: true, color: GRIS_TXT }));
  }

  // 5 · Contratistas
  cuerpo.push(seccion("5", "Contratistas"));
  const porMonto = Object.entries(m.porContratista).sort((a, b) => b[1].adj - a[1].adj).slice(0, 10);
  cuerpo.push(imagen(grafBarrasH(porMonto.map(([k, v], i) => ({ label: k, value: v.adj, color: PALETA[i % PALETA.length], texto: "$ " + mm(v.adj) })), (v) => "$ " + mm(v)),
    16, Math.max(2.6, 0.62 * porMonto.length + 0.9)));
  cuerpo.push(notaFigura(`Figura 6. ${m.nContratistas} contratistas identificados en el listado.`));
  cuerpo.push(tabla(["Contratista", "Obras", "Monto adjudicado", "% del total", "Ahorro medio"],
    porMonto.map(([k, v]) => [corta(k, 30), num(v.n), money(v.adj), pct(v.adj / m.totAdj * 100), pct(media(v.ahorros))]),
    [6.4, 1.6, 3.5, 2.3, 2.2], ["l", "r", "r", "r", "r"], 8.5, 32));

  // 6 · Evolución
  cuerpo.push(seccion("6", "Evolución y composición"));
  cuerpo.push(subtitulo("Obras cargadas por mes"));
  const meses = Object.keys(m.porMes).sort();
  cuerpo.push(imagen(grafBarrasV(meses.map((k) => {
    const [y, mo] = k.split("-");
    return { label: `${MESES[+mo - 1]}${y.slice(2)}`, value: m.porMes[k].n, color: "#0D6EFD" };
  })), 16, 6.2));
  cuerpo.push(notaFigura("Figura 7. Cantidad de sub-obras según la fecha de carga del expediente."));

  // Categorías de obra: inversión (obra nueva que se activa) y mantenimiento
  // (refuerzo o remodelación de lo existente, podas y limpiezas de traza),
  // además de las mandatorias y las de la Secretaría de Energía.
  const cats = CATEGORIAS.filter((c) => m.porCategoria[c])
    .map((c) => [c, m.porCategoria[c]]);
  cuerpo.push(subtitulo("Categoría de las obras"));
  cuerpo.push(parrafo(
    "Las obras pedidas por Distribución / Dist. / ENERSA se separan en dos grupos que no se " +
    "mezclan: inversión (montaje, tendido o construcción de instalaciones nuevas que se activan y " +
    "entran al activo) y mantenimiento (refuerzo o remodelación de una instalación que ya está en " +
    "el activo). Las podas y las limpiezas de traza son mantenimiento. Las pedidas por un cliente " +
    "son mandatorias y las de la Secretaría de Energía se informan aparte.", { size: 10, after: 100 }));
  cuerpo.push(imagen(grafDona(cats.map(([k, v]) => ({ label: CAT_LABEL[k] || k, value: v.n, color: CATEGORIA_COLOR[k] || "#ADB5BD" })),
    { anchoCm: 12.0 }), 12.0, 9.2));
  cuerpo.push(notaFigura("Figura 8. Composición de las obras por categoría."));
  cuerpo.push(imagen(grafBarrasH(cats.map(([k, v]) => ({
    label: CAT_LABEL[k] || k, value: v.of, color: "#6F42C1", texto: "$ " + mm(v.of),
  })), (v) => "$ " + mm(v)), 16, Math.max(2.2, 0.55 * cats.length + 1.0)));
  cuerpo.push(notaFigura("Figura 8b. Monto oficial por categoría de obra."));

  // Inversión vs. mandatorias y Secretaría de Energía
  const grupos = GRUPOS.filter((g) => m.porGrupo && m.porGrupo[g]).map((g) => [g, m.porGrupo[g]]);
  if (grupos.length) {
    cuerpo.push(imagen(grafDona(grupos.map(([k, v]) => ({ label: k, value: v.n, color: GRUPO_COLOR[k] || "#ADB5BD" })),
      { anchoCm: 11.0 }), 11.0, 8.4));
    cuerpo.push(notaFigura("Figura 8c. Mantenimiento, inversión, mandatorias y Secretaría de Energía (grupos que no se mezclan)."));
    cuerpo.push(tabla(["Grupo", "Obras", "% obras", "Monto oficial", "% monto", "Monto adjudicado", "Ahorro medio"],
      grupos.map(([k, v]) => [k, num(v.n), pct(v.n / m.n * 100), money(v.of), pct(v.of / m.totOf * 100),
        v.adj ? money(v.adj) : "—", pct(media(v.ahorros))]),
      [3.2, 1.5, 1.5, 3.2, 1.5, 3.1, 1.9], ["l", "r", "r", "r", "r", "r", "r"], 8.5, [24]));
  }
  cuerpo.push(subtitulo("Detalle por categoría"));
  cuerpo.push(tabla(["Categoría", "Obras", "% obras", "Monto oficial", "% monto", "Monto adjudicado", "Ahorro medio"],
    cats.map(([k, v]) => [CAT_LABEL[k] || k, num(v.n), pct(v.n / m.n * 100), money(v.of), pct(v.of / m.totOf * 100),
      v.adj ? money(v.adj) : "—", pct(media(v.ahorros))]),
    [3.2, 1.5, 1.5, 3.2, 1.5, 3.1, 1.9], ["l", "r", "r", "r", "r", "r", "r"], 8.5, [26]));
  // Matriz inversión / mantenimiento × distrito (sin mezclarlos).
  const distNombres = dist.map(([k]) => k);
  const matCat = {};
  rows.forEach((r) => {
    const c = categoria(r);
    if (!CATEGORIAS_DISTRIBUCION.includes(c)) return;
    const k = `${c}|${r.distrito}`;
    matCat[k] = (matCat[k] || 0) + 1;
  });
  const totalCat = {};
  rows.forEach((r) => {
    const c = categoria(r);
    totalCat[c] = (totalCat[c] || 0) + 1;
  });
  cuerpo.push(subtitulo("Inversión y mantenimiento por distrito"));
  cuerpo.push(tabla(["Categoría", ...distNombres, "Total"],
    CATEGORIAS_DISTRIBUCION.map((c) => [CAT_LABEL[c] || c,
      ...distNombres.map((d) => num(matCat[`${c}|${d}`] || 0)), num(totalCat[c] || 0)]),
    [3.0, ...distNombres.map(() => 4.6), 2.2], ["l", ...distNombres.map(() => "r"), "r"], 8.5, 24));

  if (m.plazos.length) {
    cuerpo.push(subtitulo("Plazos de ejecución"));
    cuerpo.push(parrafo(`Plazo medio: ${Math.round(m.plazoMedio)} días · mediana ${Math.round(m.plazoMediano)} días · ` +
      `${m.plazos.length} obras con ambas fechas informadas (inicio y fin).`, { size: 10, after: 100 }));
    const tramos = [["≤ 30 d", 0, 30, "#20C997"], ["31-60 d", 30, 60, "#0D6EFD"], ["61-90 d", 60, 90, "#FD7E14"],
      ["91-180 d", 90, 180, "#6F42C1"], [">180 d", 180, Infinity, "#DC3545"]];
    cuerpo.push(imagen(grafBarrasV(tramos.map(([l, a, b, c]) => ({
      label: l, value: m.plazos.filter((d) => d > a && d <= b).length, color: c,
    }))), 15, 5.2));
    cuerpo.push(notaFigura("Figura 9. Cantidad de obras por rango de duración (días corridos)."));
  }

  // 7 · Top obras
  cuerpo.push(seccion("7", "Obras más relevantes por monto"));
  const top = rows.filter((r) => r.monto_oficial).sort((a, b) => b.monto_oficial - a.monto_oficial).slice(0, 12);
  cuerpo.push(tabla(["Expte", "Distrito", "Obra", "Oficial", "Adjudicado", "Ahorro", "Estado"],
    top.map((r) => [r.expte, r.distrito, corta(r.descripcion || r.direccion || "", 70), money(r.monto_oficial),
      r.monto_adjudicado !== null ? money(r.monto_adjudicado) : "—", pct(r.ahorro_pct),
      ETIQUETA_ESTADO[r.estado] || r.estado]),
    [1.5, 1.9, 6.2, 2.6, 2.6, 1.3, 1.9], ["l", "l", "l", "r", "r", "r", "l"], 7.5, 62));

  // 8 · Notas
  cuerpo.push(seccion("8", "Notas metodológicas"));
  [
    `Fuente: ${meta.archivo || "listado de obras"} (${meta.paginas || "?"} páginas). Extracción automática por coordenadas del PDF.`,
    `Unidad de análisis: sub-obra (una fila del listado). Un expediente puede contener varias sub-obras (${m.nExpedientes} expedientes → ${m.n} sub-obras).`,
    "Monto oficial y adjudicado: suma de los importes declarados. El ahorro se calcula como monto oficial − monto adjudicado; un valor negativo indica adjudicación por encima del presupuesto oficial.",
    `Cobertura de la comparación: ${m.nConAdj} de ${m.n} sub-obras tienen ambos montos; las restantes (${m.n - m.nConAdj}) no tienen adjudicación y quedan fuera de los porcentajes de ahorro.`,
    `Distrito: columna «Distrito» del listado (${dist.map(([k]) => k).join(", ")}).`,
    "Obras mandatorias: las obras de concurso del listado, pedidas y pagadas por un cliente. MMTO: las filas con código MMTO se cuentan como mantenimiento (refuerzo o remodelación de lo existente), no como obra de concurso; y la inversión (obra nueva que se activa) nunca se suma al mantenimiento.",
    conAnexo
      ? "Anexo: incluye el detalle completo de las sub-obras en hoja horizontal. Se puede omitir al generar el informe."
      : "Anexo: este informe se generó sin el anexo de detalle completo.",
  ].forEach((t) => cuerpo.push(new Paragraph({
    bullet: { level: 0 },
    spacing: { after: 40 },
    children: [new TextRun({ text: t, size: 18, font: FUENTE })],
  })));

  secciones.push({
    properties: {
      page: {
        size: { width: cmTw(21.0), height: cmTw(29.7) },
        margin: { top: cmTw(2.0), bottom: cmTw(1.8), left: cmTw(2.0), right: cmTw(2.0),
          header: cmTw(1.0), footer: cmTw(0.9) },
      },
    },
    children: cuerpo,
  });

  /* ----------------------------------------------------- anexo horizontal */
  if (conAnexo) secciones.push({
    properties: {
      type: "nextPage",
      page: {
        // docx intercambia width/height cuando la orientación es horizontal:
        // se pasan las medidas verticales y la librería las rota.
        size: { width: cmTw(21.0), height: cmTw(29.7), orientation: PageOrientation.LANDSCAPE },
        margin: { top: cmTw(2.0), bottom: cmTw(1.8), left: cmTw(2.0), right: cmTw(2.0),
          header: cmTw(1.0), footer: cmTw(0.9) },
      },
    },
    children: [
      seccion("A", "Anexo · detalle completo de obras"),
      parrafo(`${m.n} sub-obras ordenadas por expediente. Los importes se expresan en pesos.`,
        { size: 9, italic: true, color: GRIS_TXT, after: 140 }),
      tabla(["Expte", "Concurso", "Carga", "Distrito", "Categoría", "Estado", "Descripción", "Oficial", "Adjudicado", "Ahorro", "Contratista"],
        rows.map((r) => [r.expte, r.concurso_compras || "—", fechaAR(r.fecha_carga), r.distrito, categoria(r),
          ETIQUETA_ESTADO[r.estado] || r.estado, corta(r.descripcion || "", 100), money(r.monto_oficial),
          r.monto_adjudicado !== null ? money(r.monto_adjudicado) : "—", pct(r.ahorro_pct),
          corta(r.contratista || "—", 26)]),
        [1.3, 2.3, 1.9, 2.1, 2.7, 1.9, 6.6, 2.2, 2.2, 1.3, 2.2],
        ["l", "l", "l", "l", "l", "l", "l", "r", "r", "r", "l"], 6.4, 100),
    ],
  });

  // Encabezado y pie en todas las secciones (portada incluida).
  const conMembrete = secciones.map((s) => {
    const landscape = s.properties?.page?.size?.orientation === PageOrientation.LANDSCAPE;
    return {
      ...s,
      headers: { default: encabezado(anio) },
      footers: { default: pie(landscape ? ANCHO_H : ANCHO_V) },
    };
  });

  const doc = new Document({
    creator: "Informes Gerencia Zona Oeste",
    title: titulo,
    description: `Informe de obras ${anio} · distribución por distrito, estados y montos`,
    styles: { default: { document: { run: { font: FUENTE, size: 19 } } } },
    sections: conMembrete,
  });

  const blob = await Packer.toBlob(doc);
  return { blob, anio, metrics: m, conAnexo };
}
