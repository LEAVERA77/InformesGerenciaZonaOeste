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
  SIN_DISTRITO, categoria, grupo, motivoCorto, colorDistrito, distritoLabel,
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

/** PNG (Uint8Array) a partir de un canvas ya dibujado. */
function imagenDesdeLienzo(lienzo) {
  const url = lienzo.toDataURL("image/png");
  const bin = atob(url.split(",")[1]);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const grafBarrasH = (items, formador = null, anchoCm = ANCHO_V) => {
  const conEtiquetas = items.some((i) => i.texto);
  const mayor = Math.max(...items.map((i) => Math.abs(i.value) || 0), 1);
  const px = Math.round(anchoCm / 2.54 * 96);
  // cada barra necesita altura: si no, en Word las etiquetas quedan chicas
  const alto = Math.max(190, items.length * 56 + 76);
  const dibujar = (chart) => {
    const ctx = chart.ctx;
    const escala = chart.scales.x;
    ctx.save();
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.font = "700 15px system-ui, sans-serif";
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
      layout: { padding: { right: 4 } },
      scales: {
        x: {
          display: false,
          beginAtZero: true,
          suggestedMax: conEtiquetas ? mayor * 1.22 : mayor * 1.05,
          grid: { display: false },
        },
        y: { ticks: { font: { size: 14, weight: "600" }, color: "#374151" }, grid: { display: false } },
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
/**
 * Dona con las referencias de cada porción alrededor del anillo: se dibuja un
 * PNG con Chart.js y encima un SVG con las líneas guía y los nombres, así en
 * Word queda igual que en la web y no se corta nada.
 */
function donaSVGReferencias(items, total, anchoPx = 960, altoPx = 520) {
  const N = (v) => num(v);
  const P = (v) => pct(total ? (v / total) * 100 : 0);
  const cx = anchoPx / 2, cy = altoPx / 2 + 6;
  const rExt = Math.min(altoPx * 0.30, 150), rInt = rExt * 0.55;
  const suma = items.reduce((a, i) => a + i.value, 0) || 1;
  let ang = -Math.PI / 2;
  const arcos = items.map((it) => {
    const a0 = ang;
    const a1 = ang + (it.value / suma) * Math.PI * 2;
    ang = a1;
    return { ...it, a0, a1, am: (a0 + a1) / 2, porc: (it.value / total) * 100 };
  });
  const pt = (r, a) => [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  const path = (r1, r2, a0, a1) => {
    const grande = a1 - a0 > Math.PI ? 1 : 0;
    const [x1, y1] = pt(r1, a0), [x2, y2] = pt(r1, a1);
    const [x3, y3] = pt(r2, a1), [x4, y4] = pt(r2, a0);
    return `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r1} ${r1} 0 ${grande} 1 ${x2.toFixed(1)} ${y2.toFixed(1)} ` +
      `L ${x3.toFixed(1)} ${y3.toFixed(1)} A ${r2} ${r2} 0 ${grande} 0 ${x4.toFixed(1)} ${y4.toFixed(1)} Z`;
  };
  const fs = 21;
  const anchoTexto = (t) => Math.round(t.length * fs * 0.60) + 6;
  const filas = { d: [], i: [] };
  arcos.forEach((a) => {
    const texto = `${a.label} · ${N(a.value)} (${P(a.value)})`;
    a.texto = texto;
    a.w = anchoTexto(texto);
    const [sx, sy] = pt(rExt + 2, a.am);
    const lado = Math.cos(a.am) >= 0 ? 1 : -1;
    a.sx = sx; a.sy = sy; a.lado = lado;
    a.xFin = lado > 0 ? anchoPx - 10 - a.w : 10 + a.w;
    a.codo = cx + Math.cos(a.am) * (rExt + 26);
    a.y = sy;
    (lado > 0 ? filas.d : filas.i).push(a);
  });
  [filas.d, filas.i].forEach((lista) => {
    lista.sort((x, y) => x.y - y.y);
    let prev = 14;
    lista.forEach((a) => { a.y = Math.max(a.y, prev + fs * 0.9); prev = a.y; });
    // si se pasa del alto, se comprime
    const ult = lista.length ? lista[lista.length - 1].y : 0;
    const max = altoPx - 12;
    if (ult > max) {
      const factor = (max - 14) / (ult - 14 || 1);
      lista.forEach((a) => { a.y = 14 + (a.y - 14) * factor; });
    }
  });
  const trozos = [];
  arcos.forEach((a) => trozos.push(
    `<path d="${path(rExt, rInt, a.a0, a.a1)}" fill="${a.color}" stroke="#fff" stroke-width="2"/>`));
  const centro = `<text x="${cx}" y="${cy - 6}" text-anchor="middle" style="font:700 34px system-ui;fill:#1c2333">${N(total)}</text>` +
    `<text x="${cx}" y="${cy + 20}" text-anchor="middle" style="font:600 15px system-ui;fill:#6b7280">obras</text>`;
  const refs = arcos.map((a) => {
    const xTexto = a.lado > 0 ? a.xFin + 7 : a.xFin - 7;
    const anclaje = a.lado > 0 ? "start" : "end";
    return `<polyline points="${a.sx.toFixed(1)},${a.sy.toFixed(1)} ${a.codo.toFixed(1)},${a.y.toFixed(1)} ${a.xFin.toFixed(1)},${a.y.toFixed(1)}" ` +
      `fill="none" stroke="${a.color}" stroke-width="1.8"/>` +
      `<circle cx="${a.xFin.toFixed(1)}" cy="${a.y.toFixed(1)}" r="3.6" fill="${a.color}"/>` +
      `<text x="${xTexto.toFixed(1)}" y="${a.y.toFixed(1)}" text-anchor="${anclaje}" ` +
      `dominant-baseline="middle" style="font:600 ${fs}px system-ui;fill:#334155">${escaparSVG(a.texto)}</text>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${anchoPx}" height="${altoPx}" viewBox="0 0 ${anchoPx} ${altoPx}">` +
    `<rect width="100%" height="100%" fill="#ffffff"/>${trozos.join("")}${centro}${refs}</svg>`;
}

const escaparSVG = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;")
  .replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Compone un PNG (bytes) con un SVG encima y devuelve el PNG resultante. */
function compositarImagenes(pngBytes, { svg, ancho, alto }) {
  return new Promise((resolver) => {
    const blob = new Blob([pngBytes], { type: "image/png" });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = ancho * 2;
      canvas.height = alto * 2;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      const svgImg = new Image();
      svgImg.onload = () => {
        ctx.drawImage(svgImg, 0, 0, canvas.width, canvas.height);
        const b64 = canvas.toDataURL("image/png", 1).split(",")[1];
        const bin = atob(b64);
        const out = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        resolver(out);
      };
      svgImg.src = "data:image/svg+xml;base64," + svg;
    };
    img.src = url;
  });
}

/** Dona de distritos: PNG de Chart.js + referencias SVG encima. */
async function graficoDonaReferencias(items, total) {
  const anchoPx = 960, altoPx = 520;
  const base = chartPNG({
    type: "doughnut",
    data: {
      labels: items.map((i) => i.label),
      datasets: [{
        data: items.map((i) => i.value),
        backgroundColor: items.map((i) => i.color),
        borderWidth: 0,
      }],
    },
    options: {
      cutout: "55%",
      radius: "30%",
      layout: { padding: 0 },
      plugins: {
        legend: { display: false },
        tooltip: { enabled: false },
        // sin leyenda ni valores: los dibuja el SVG de arriba
        valores: false,
      },
    },
  }, anchoPx, altoPx);
  const svg = donaSVGReferencias(items, total, anchoPx, altoPx);
  const svgB64 = btoa(unescape(encodeURIComponent(svg)));
  return await compositarImagenes(base, { svg: svgB64, ancho: anchoPx, alto: altoPx });
}

const grafDona = (items, opciones = {}) => {
  const {
    leyenda = true, anchoCm = 12.0, formador = (i, total) => num(i.value),
    detalle = null, total = items.reduce((a, i) => a + i.value, 0),
    aspecto = 0.92,
  } = opciones;
  // `aspecto` = alto / ancho del lienzo tal como se inserta en Word, así la dona
  // no sale ovalada ni con franjas vacías.
  const alto = Math.round((anchoCm / 2.54 * 96) * aspecto);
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
      cutout: "52%",
      radius: "92%",
      layout: { padding: { top: 6, bottom: 6, left: 4, right: 4 } },
      plugins: {
        legend: {
          display: leyenda, position: "right",
          labels: {
            boxWidth: 14, boxHeight: 14, padding: 12,
            font: { size: 13, weight: "600" }, color: "#374151",
            // la referencia lleva siempre la cantidad y el porcentaje
            generateLabels(chart) {
              const ds = chart.data.datasets[0];
              return chart.data.labels.map((lab, i) => {
                const v = ds.data[i] || 0;
                const sh = total ? v / total * 100 : 0;
                return {
                  text: `${corta(lab, 22)} · ${num(v)} (${pct(sh, sh >= 10 ? 0 : 1)})`,
                  fillStyle: ds.backgroundColor[i],
                  strokeStyle: ds.backgroundColor[i],
                  fontColor: "#374151",
                  lineWidth: 0,
                  hidden: false,
                  index: i,
                };
              });
            },
          },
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
      // la cantidad y el porcentaje van SIEMPRE dentro del anillo; el tamaño de
      // la fuente se adapta a lo ancho de la porción para que no se salga
      const r = (arco.innerRadius + arco.outerRadius) / 2;
      const x = arco.x + Math.cos(ang) * r;
      const y = arco.y + Math.sin(ang) * r;
      const anchoPorcion = (arco.endAngle - arco.startAngle) * r;   // arco disponible
      const fs = Math.max(7.5, Math.min(14, anchoPorcion * 0.44));
      ctx.fillStyle = "#fff";
      ctx.font = `700 ${fs.toFixed(1)}px system-ui, sans-serif`;
      ctx.fillText(num(valor), x, y - fs * 0.62);
      ctx.font = `600 ${(fs * 0.85).toFixed(1)}px system-ui, sans-serif`;
      ctx.fillText(pct(p, p >= 99.5 ? 0 : 1), x, y + fs * 0.62);
    });
    ctx.restore();
  });
};

/**
 * Barras horizontales dibujadas a mano (sin ejes ni lienzos vacíos): la barra
 * más larga ocupa todo el ancho y el valor va al final de cada barra. Se usa en
 * las páginas con muchos gráficos, donde no conviene gastar alto en un eje.
 */
function barrasLienzo(items, { anchoCm = 16.8, px = null, altoItem = 46, pad = 10 } = {}) {
  const ancho = px || Math.round(anchoCm / 2.54 * 96);
  const alto = items.length * altoItem + pad * 2;
  const lienzo = document.createElement("canvas");
  lienzo.width = ancho; lienzo.height = alto;
  const ctx = lienzo.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, ancho, alto);
  const mayor = Math.max(...items.map((i) => i.value), 1);
  const x0 = Math.round(ancho * 0.27);            // columna de etiquetas
  const anchoBarra = ancho - x0 - Math.round(ancho * 0.18);
  const fsEt = Math.max(11, Math.min(15, altoItem * 0.30));
  const fsVal = fsEt * 0.95;
  items.forEach((it, k) => {
    const y = pad + k * altoItem + altoItem * 0.36;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#374151";
    ctx.font = `600 ${fsEt.toFixed(1)}px system-ui, sans-serif`;
    ctx.fillText(corta(it.label, 22), 6, y);
    const w = Math.max(3, (it.value / mayor) * anchoBarra);
    ctx.fillStyle = it.color;
    ctx.beginPath();
    const h = Math.max(10, altoItem * 0.30);
    ctx.roundRect ? ctx.roundRect(x0, y - h / 2, w, h, 3) : ctx.rect(x0, y - h / 2, w, h);
    ctx.fill();
    ctx.fillStyle = "#1c2333";
    ctx.font = `700 ${fsVal.toFixed(1)}px system-ui, sans-serif`;
    ctx.fillText(it.texto || num(it.value), x0 + w + 8, y);
  });
  return imagenDesdeLienzo(lienzo);
}

/**
 * Dona de categorías dibujada a mano (Canvas 2D, sin Chart.js): anillo a la
 * izquierda con el valor y el porcentaje dentro de cada porción, y la lista de
 * referencias a la derecha. Todo se calcula con el mismo sistema de coordenadas,
 * así el anillo y la leyenda quedan siempre alineados y legibles en A4.
 */
function donaLienzo(items, { anchoCm = 16.8, altoCm = 8.2, centro = "", rotulo = "obras",
  escala = 2 } = {}) {
  const W = Math.round(anchoCm / 2.54 * 96);
  const H = Math.round(altoCm / 2.54 * 96);
  const lienzo = document.createElement("canvas");
  lienzo.width = W * escala; lienzo.height = H * escala;
  const ctx = lienzo.getContext("2d");
  ctx.scale(escala, escala);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);

  const total = items.reduce((a, i) => a + i.value, 0) || 1;
  const rExt = Math.min(H * 0.46, W * 0.22);
  const rInt = rExt * 0.56;
  const cx = rExt + 12, cy = H / 2;
  const rm = (rInt + rExt) / 2;

  // porciones
  let a0 = -Math.PI / 2;
  items.forEach((it) => {
    const span = (Math.PI * 2 * it.value) / total;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, rExt, a0, a0 + span);
    ctx.closePath();
    ctx.fillStyle = it.color;
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    ctx.stroke();
    a0 += span;
  });
  // hueco central
  ctx.beginPath();
  ctx.arc(cx, cy, rInt, 0, Math.PI * 2);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  if (centro) {
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#1c2333";
    ctx.font = `700 ${Math.round(rInt * 0.62)}px system-ui, sans-serif`;
    ctx.fillText(centro, cx, cy - rInt * 0.16);
    ctx.fillStyle = "#6b7280";
    ctx.font = `600 ${Math.round(rInt * 0.26)}px system-ui, sans-serif`;
    ctx.fillText(rotulo, cx, cy + rInt * 0.38);
  }
  // valor y porcentaje dentro de cada porción; la fuente se achica hasta que el
  // texto entra en el ancho del arco. Los nombres van sólo en la lista de al lado.
  const ajusta = (texto, fs, maxW) => {
    let f = fs;
    for (let k = 0; k < 12; k++) {
      ctx.font = `700 ${f.toFixed(1)}px system-ui, sans-serif`;
      if (ctx.measureText(texto).width <= maxW || f <= 6.5) break;
      f *= 0.9;
    }
    return f;
  };
  a0 = -Math.PI / 2;
  items.forEach((it) => {
    const span = (Math.PI * 2 * it.value) / total;
    const ang = a0 + span / 2;
    const x = cx + Math.cos(ang) * rm, y = cy + Math.sin(ang) * rm;
    const maxW = 2 * rm * Math.sin(span / 2) * 0.86;   // ancho útil a esa altura
    const p = it.value / total * 100;
    const textoPct = pct(p, p >= 9.95 ? 0 : 1);
    const fs = Math.min(20, maxW * 0.55, rm * 0.42);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#ffffff";
    // dentro del anillo sólo el valor y el porcentaje; los nombres van en la lista
    const fsV = ajusta(num(it.value), fs, maxW);
    ctx.font = `700 ${fsV.toFixed(1)}px system-ui, sans-serif`;
    ctx.fillText(num(it.value), x, y - fsV * 0.32);
    const fsP = Math.min(fsV * 0.78, ajusta(textoPct, fsV * 0.78, maxW));
    ctx.font = `600 ${fsP.toFixed(1)}px system-ui, sans-serif`;
    ctx.fillText(textoPct, x, y + fsV * 0.62);
    a0 += span;
  });

  // lista de referencias
  const xTxt = Math.round(cx + rExt + 40);
  const altoItem = Math.min(52, (H * 0.92) / items.length);
  const fsNom = Math.max(12, Math.min(18, altoItem * 0.40));
  const fsVal = fsNom * 0.88;
  let y = cy - (items.length * altoItem) / 2 + altoItem / 2;
  ctx.textAlign = "left";
  items.forEach((it) => {
    const lado = Math.max(10, fsNom * 0.78);
    ctx.fillStyle = it.color;
    ctx.beginPath();
    ctx.roundRect
      ? ctx.roundRect(xTxt - 20 - lado, y - lado / 2, lado, lado, 3)
      : ctx.rect(xTxt - 20 - lado, y - lado / 2, lado, lado);
    ctx.fill();
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#1f2937";
    ctx.font = `700 ${fsNom.toFixed(1)}px system-ui, sans-serif`;
    ctx.fillText(corta(it.label, 24), xTxt, y - fsNom * 0.58);
    ctx.fillStyle = "#0f172a";
    ctx.font = `600 ${fsVal.toFixed(1)}px system-ui, sans-serif`;
    ctx.fillText(`${num(it.value)} obras · ${pct(it.value / total * 100, 1)}`, xTxt, y + fsVal * 0.66);
    y += altoItem;
  });

  return imagenDesdeLienzo(lienzo);
}

/**
 * Dona de categorías: anillo a la izquierda con el valor y el porcentaje dentro/** Tramos de ahorro: barras verticales con la cantidad sobre cada barra. */
const grafTramos = (tramos, anchoCm = ANCHO_V) => {
  const px = Math.round(anchoCm / 2.54 * 96);
  return chartPNG({
    type: "bar",
    data: {
      labels: tramos.map((t) => t.etiqueta),
      datasets: [{ data: tramos.map((t) => t.n), backgroundColor: tramos.map((t) => t.color), borderRadius: 5 }],
    },
    options: {
      layout: { padding: { top: 22 } },
      scales: {
        x: { ticks: { font: { size: 12, weight: "600" }, color: "#374151" }, grid: { display: false } },
        y: { beginAtZero: true, ticks: { precision: 0, font: { size: 11 }, color: "#6B7280" }, grid: { color: "#EEF1F6" } },
      },
      plugins: { tooltip: { enabled: false } },
    },
  }, px, Math.round(px * 0.46), (chart) => {
    // Cantidad sobre cada barra (sin depender de plugins externos).
    const { ctx } = chart;
    const meta = chart.getDatasetMeta(0);
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.font = "700 16px system-ui, sans-serif";
    ctx.fillStyle = "#1c2333";
    meta.data.forEach((barra, i) => {
      const v = chart.data.datasets[0].data[i];
      ctx.fillText(num(v), barra.x, barra.y - 9);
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
      layout: { padding: { top: 24 } },
      scales: {
        x: { ticks: { font: { size: 12.5, weight: "600" }, color: "#374151" }, grid: { display: false } },
        y: { beginAtZero: true, ticks: { precision: 0, font: { size: 11 }, color: "#6B7280" }, grid: { color: "#EEF1F6" } },
      },
      plugins: { tooltip: { enabled: false } },
    },
  }, px, Math.round(px * 0.50), (chart) => {
    // cantidad sobre cada barra, bien legible
    const { ctx } = chart;
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.font = "700 16px system-ui, sans-serif";
    ctx.fillStyle = "#1c2333";
    chart.getDatasetMeta(0).data.forEach((barra, i) => {
      const v = chart.data.datasets[0].data[i];
      if (v) ctx.fillText(num(v), barra.x, barra.y - 9);
    });
    ctx.restore();
  });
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
        y: { ticks: { font: { size: 13.5 }, color: "#374151" }, grid: { display: false } },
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
    ["OBRAS", `${m.n}`, `${m.nExpedientes} expedientes · ${m.nLocalidades} ${m.nLocalidades === 1 ? "distrito" : "distritos"}`],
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

  // Informe de un solo distrito: la portada muestra las categorías, no una
  // dona de una sola porción (que no aporta nada).
  const catsPortada = CATEGORIAS
    .filter((k) => m.porCategoria[k] && m.porCategoria[k].n)
    .map((k) => ({ label: CAT_LABEL[k] || k, value: m.porCategoria[k].n,
      color: CATEGORIA_COLOR[k] || "#ADB5BD" }));
  const pngPortada = (dist.length === 1 && catsPortada.length)
    ? donaLienzo(catsPortada, { anchoCm: 16.8, altoCm: 8.2, centro: String(m.n), rotulo: "obras" })
    : await graficoDonaReferencias(
      dist.map(([k, v]) => ({ label: distritoLabel(k), value: v.n, color: colorDistrito(k) })), m.nDistritos);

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
      lineaCaratula(unDistrito ? "INFORME DE OBRAS" : tituloInforme.toUpperCase(),
        { size: 24, bold: true, antes: 22 }),
      ...(unDistrito
        ? [lineaCaratula(`DISTRITO ${unDistrito.toUpperCase()}`, { size: 20, bold: true, color: "0D6EFD", despues: 6 })]
        : []),
      lineaCaratula(`Ejercicio ${anio}`, { size: 14, color: GRIS_TXT, antes: 6 }),
      ...(distritos && distritos.length && !unDistrito
        ? [lineaCaratula(`Distritos: ${distritos.join(" · ")}`, { size: 12, color: GRIS_TXT, antes: 6 })]
        : []),
      lineaCaratula("Distritos, estados, montos oficiales y adjudicados, contratistas y plazos",
        { size: 10.5, color: GRIS_TXT, antes: 110 }),
      lineaCaratula(`${m.n} obras · ${m.nExpedientes} expedientes`,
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
      parrafo(unDistrito ? `Informe de obras · Distrito ${unDistrito}` : tituloInforme,
        { align: AlignmentType.CENTER, size: 15, color: GRIS_TXT, after: 160 }),
      imagen(pngPortada, 16.8, 8.2),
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
    (unDistrito
      ? `El distrito ${unDistrito} reúne ${m.n} obras correspondientes a ${m.nExpedientes} expedientes de la ` +
        `Gerencia Zona Oeste. El monto oficial total asciende a ${money(m.totOf)} y el monto adjudicado a ` +
        `${money(m.totAdj)}, con un ahorro global de ${money(m.difTotal)} (${pct(m.difPct)} del presupuesto oficial). `
      : `El listado reúne ${m.n} obras correspondientes a ${m.nExpedientes} expedientes: ` +
        `${m.nDistritos} obras en ${m.nLocalidades} distritos de la Gerencia Zona Oeste` +
        `${m.devueltas.length ? ` y ${m.devueltas.length} obras devueltas sin distrito asignado` : ""}. ` +
        `El monto oficial total asciende a ${money(m.totOf)} y el ` +
        `monto adjudicado a ${money(m.totAdj)}, con un ahorro global de ${money(m.difTotal)} (${pct(m.difPct)} del presupuesto ` +
        `oficial). El distrito con mayor cantidad de obras es ${topDist[0]} con ${topDist[1].n} obras ` +
        `(${pct(topDist[1].n / m.nDistritos * 100)}). `) +
    (unDistrito
      ? `El informe cubre sólo el distrito ${unDistrito}: se incluyen las filas con «${unDistrito}» ` +
        `en la columna «Distrito» del listado; las que tienen esa celda vacía son proyectos ` +
        `devueltos y no se asignan a ningún distrito. `
      : "") +
    (m.ahorroMedio !== null
      ? `Sobre las ${m.nConAdj} obras con adjudicación, el ahorro promedio por obra es de ${pct(m.ahorroMedio)} ` +
        `(mediana ${pct(m.ahorroMediano)}): ${m.nBajo} se adjudicaron por debajo del oficial y ${m.nSobre} por encima. `
      : "") +
    `En cuanto al avance, ${m.nFinalizadas} obras están finalizadas (${pct(m.nFinalizadas / m.n * 100)}), ` +
    `${m.nEjecucion} en ejecución, ${m.nDevueltas} devueltas por ofertas elevadas y ${m.nSinAdj} sin adjudicar.`;

  cuerpo.push(seccion("1", "Resumen ejecutivo"));
  cuerpo.push(parrafo(resumen, { size: 10, after: 160 }));
  cuerpo.push(tabla(["Indicador", "Valor", "Detalle"], [
    ["Obras", num(m.n), `${m.nExpedientes} expedientes · ${m.nLocalidades} ${m.nLocalidades === 1 ? "distrito" : "distritos"}`
      + (m.devueltas.length ? ` · ${m.devueltas.length} devueltas` : "")],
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
  if (unDistrito) {
    // Un solo distrito: en lugar de una dona de una porción (que se ve vacía),
    // se resumen sus indicadores y la distribución por categoría.
    cuerpo.push(parrafo(
      `Todas las obras del informe corresponden al distrito ${unDistrito}: ${m.n} obras ` +
      `de ${m.nExpedientes} expedientes, con ${money(m.totOf)} de monto oficial y ` +
      `${money(m.totAdj)} adjudicados. El detalle por distrito y el importe licitado se ` +
      `muestran en la tabla siguiente; la composición por categoría está en la sección 5.`,
      { size: 10, after: 120 }));
    cuerpo.push(tabla(
      ["Distrito", "Obras", "% obras", "Monto oficial", "% monto", "Monto adjudicado", "Ahorro", "% final."],
      dist.map(([k, v]) => [
        distritoLabel(k), num(v.n), pct(v.n / (m.nDistritos || m.n) * 100), money(v.of), pct(v.of / m.totOf * 100),
        v.adj ? money(v.adj) : "—", pct(media(v.ahorros)), pct(v.nFin / v.n * 100),
      ]), [3.6, 1.3, 1.5, 2.8, 1.4, 2.8, 1.9, 1.5], ["l", "r", "r", "r", "r", "r", "r", "r"], 8.5, 24));
    cuerpo.push(notaFigura("Los porcentajes de ahorro se calculan sólo sobre obras con monto adjudicado."));
    const catsDist = CATEGORIAS.filter((c) => m.porCategoria[c] && m.porCategoria[c].n);
    cuerpo.push(imagen(grafBarrasH(
      catsDist.map((c) => ({ label: CAT_LABEL[c] || c, value: m.porCategoria[c].of,
        color: CATEGORIA_COLOR[c] || "#94a3b8", texto: "$ " + mm(m.porCategoria[c].of) })),
      (v) => "$ " + mm(v)), 16.5, Math.max(3.2, 1.05 * catsDist.length + 1.2)));
    cuerpo.push(notaFigura("Figura 1. Importe licitado acumulado en cada categoría del distrito; "
      + "cada barra lleva el importe en millones."));
  } else {
    cuerpo.push(imagen(await graficoDonaReferencias(
      dist.map(([k, v]) => ({ label: distritoLabel(k), value: v.n, color: colorDistrito(k) })), m.nDistritos), 16.0, 8.6));
    cuerpo.push(notaFigura("Figura 1. Participación de cada distrito sobre el total de obras."));
    cuerpo.push(subtitulo("Detalle por distrito"));
    cuerpo.push(tabla(
      ["Distrito", "Obras", "% obras", "Monto oficial", "% monto", "Monto adjudicado", "Ahorro", "% final."],
      dist.map(([k, v]) => [
        distritoLabel(k), num(v.n), pct(v.n / (m.nDistritos || m.n) * 100), money(v.of), pct(v.of / m.totOf * 100),
        v.adj ? money(v.adj) : "—", pct(media(v.ahorros)), pct(v.nFin / v.n * 100),
      ]), [3.6, 1.3, 1.5, 2.8, 1.4, 2.8, 1.9, 1.5], ["l", "r", "r", "r", "r", "r", "r", "r"], 8, 24));
    cuerpo.push(notaFigura("Los porcentajes de ahorro se calculan sólo sobre obras con monto adjudicado."));

    const porOf = [...dist].sort((a, b) => b[1].of - a[1].of);
    cuerpo.push(imagen(grafBarrasH(porOf.map(([k, v], i) => ({ label: k, value: v.of, color: colorDistrito(k, i), texto: "$ " + mm(v.of) })), (v) => "$ " + mm(v)), 16, Math.max(2.6, 0.9 * porOf.length + 1.1)));
    cuerpo.push(notaFigura("Figura 2. Importe licitado acumulado en cada distrito."));
  }

  // 3 · Estados
  cuerpo.push(seccion("3", "Estado de las obras"));
  cuerpo.push(imagen(grafDona(est.map(([k, v], i) => ({
    label: ETIQUETA_ESTADO[k] || k, value: v.n, color: COLOR_ESTADO[k] || PALETA[i % PALETA.length],
  })), { anchoCm: 13.0, aspecto: 0.62 }), 12.4, 7.7));
  cuerpo.push(notaFigura("Figura 3. Distribución de las obras según el estado informado: "
    + "cantidad y porcentaje dentro de cada porción, con la referencia al costado."));
  cuerpo.push(tabla(["Estado", "Obras", "% obras", "Monto oficial", "Monto adjudicado", "Ahorro"],
    est.map(([k, v]) => [ETIQUETA_ESTADO[k] || k, num(v.n), pct(v.n / m.n * 100), money(v.of),
      v.adj ? money(v.adj) : "—", v.adj ? money(v.of - v.adj) : "—"])
      .concat(m.devueltas && m.devueltas.length ? [[SIN_DISTRITO, num(m.devueltas.length), "—",
        money(m.devueltas.reduce((a, r) => a + (r.monto_oficial || 0), 0)), "—", "—"]] : []),
    [3.6, 1.7, 1.9, 3.4, 3.4, 3.0], ["l", "r", "r", "r", "r", "r"], 8.5, 24));
  if (m.devueltas && m.devueltas.length) {
    cuerpo.push(notaFigura(`Las ${m.devueltas.length} obras devueltas sin distrito asignado se `
      + "informan aparte: no forman parte de ningún distrito y no inciden en los porcentajes por distrito."));
  }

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
  const filasHeat = dist.map(([k, v]) => [distritoLabel(k), ...cols.map((c) => {
    const ek = Object.keys(v.estados).find((e) => (ETIQUETA_ESTADO[e] || e) === c);
    return num(ek ? v.estados[ek] : 0);
  })]);
  // Las obras devueltas sin distrito no son un distrito: fila aparte.
  if (m.devueltas && m.devueltas.length) {
    const devEst = {};
    m.devueltas.forEach((r) => { devEst[r.estado] = (devEst[r.estado] || 0) + 1; });
    filasHeat.push([SIN_DISTRITO, ...est.map(([k]) => num(devEst[k] || 0))]);
  }
  cuerpo.push(subtitulo("Matriz distrito × estado (cantidad de obras)"));
  cuerpo.push(tabla(["Distrito", ...cols], filasHeat,
    [3.4, ...cols.map(() => 13.6 / Math.max(1, cols.length))],
    ["l", ...cols.map(() => "r")], 8.5, 24));

  // Las obras devueltas sin distrito van listadas aparte (no son un distrito).
  if (m.devueltas && m.devueltas.length) {
    cuerpo.push(subtitulo(`${SIN_DISTRITO} sin distrito asignado (${m.devueltas.length})`));
    cuerpo.push(tabla(["Expte", "Código", "Obra", "Categoría", "Estado", "Monto oficial", "Cargada"],
      m.devueltas.map((r) => [r.expte, r.codigo, corta(r.descripcion || "—", 46),
        CAT_LABEL[categoria(r, r._cat)] || categoria(r, r._cat) || "—",
        ETIQUETA_ESTADO[r.estado] || r.estado, money(r.monto_oficial), fechaAR(r.fecha_carga)]),
      [1.5, 1.8, 4.8, 2.1, 1.7, 2.3, 2.4], ["l", "l", "l", "l", "l", "r", "l"], 7.8, 44));
    cuerpo.push(notaFigura("Filas del listado con la celda «Distrito» vacía: no se asignan al "
      + "distrito de la fila anterior y quedan fuera de los gráficos y porcentajes por distrito."));
  }

  // 4 · Oficial vs adjudicado
  cuerpo.push(seccion("4", "Monto oficial vs. monto adjudicado"));
  cuerpo.push(parrafo(
    `La diferencia entre el monto oficial y el adjudicado alcanza ${money(m.difTotal)}, equivalente al ${pct(m.difPct)} ` +
    `del monto oficial total. De las ${m.nConAdj} obras comparables, ${m.nBajo} se adjudicaron por debajo del presupuesto ` +
    `oficial, ${m.nSobre} por encima y ${m.nIgual} sin diferencia.`, { size: 10, after: 140 }));
  const ahorroDist = Object.entries(m.porDistrito)
    .filter(([, v]) => v.ahorros && v.ahorros.length)
    .map(([k, v]) => {
      const a = media(v.ahorros);
      return { label: distritoLabel(k), value: Math.abs(a || 0), color: a >= 0 ? "#198754" : "#DC3545",
        texto: (a === null ? "sin datos" : pct(a)) };
    })
    .sort((a, b) => b.value - a.value);
  cuerpo.push(imagen(barrasLienzo(ahorroDist, { anchoCm: 16.8, altoItem: 64 }), 16.8,
    Math.round(ahorroDist.length * 64 / 96 * 2.54 * 10) / 10));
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
  cuerpo.push(imagen(grafTramos(m.tramosAhorro, 16.8), 16.8, 7.6));
  cuerpo.push(notaFigura("Figura 5. Cantidad de obras según el porcentaje de ahorro sobre el "
    + "monto oficial (eje horizontal: tramo de ahorro; barra: cantidad de obras)."));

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
    })), (v) => pct(v, 0)), 16.8, Math.max(5.2, 1.05 * Math.min(10, m.rankingAhorro.length) + 1.2)));
    cuerpo.push(notaFigura("Figura 5b. Ahorro promedio por empresa respecto del precio oficial."));
  } else {
    cuerpo.push(parrafo("No hay empresas con suficientes obras comparables para armar el ranking.",
      { size: 10, italic: true, color: GRIS_TXT }));
  }

  // 5 · Contratistas
  cuerpo.push(seccion("5", "Contratistas"));
  const porMonto = Object.entries(m.porContratista).sort((a, b) => b[1].adj - a[1].adj).slice(0, 10);
  cuerpo.push(imagen(grafBarrasH(porMonto.map(([k, v], i) => ({ label: corta(k, 26), value: v.adj, color: PALETA[i % PALETA.length], texto: "$ " + mm(v.adj) })), (v) => "$ " + mm(v)),
    16.8, Math.max(5.2, 1.05 * porMonto.length + 1.2)));
  cuerpo.push(notaFigura(`Figura 6. Monto adjudicado por contratista (top 10 de `
    + `${m.nContratistas} identificados); cada barra lleva el importe en millones.`));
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
  })), 16.8, 8.0));
  cuerpo.push(notaFigura("Figura 7. Cantidad de obras según el mes de carga del expediente; "
    + "cada barra lleva la cantidad."));

  // Categorías de obra: inversión (obra nueva que se activa) y mantenimiento
  // (refuerzo o remodelación de lo existente, podas y limpiezas de traza),
  // además de las mandatorias y las de la Secretaría de Energía.
  const cats = CATEGORIAS.filter((c) => m.porCategoria[c])
    .map((c) => [c, m.porCategoria[c]]);
  cuerpo.push(subtitulo("Categoría de las obras"));
  cuerpo.push(parrafo(
    "El código de la planilla manda: MMTO es mantenimiento (refuerzo, remodelación, reemplazo, " +
    "postes, columnas, bases, fundaciones…); si en la descripción sólo aparecen poda/árboles son " +
    "podas y si sólo aparecen limpieza, traza o «liberar espacio» es limpieza de traza. Un código " +
    "de año (25…, 26…) es inversión si lo pidió la Distribución / ENERSA y mandatoria si lo pidió " +
    "un cliente. La inversión no se mezcla con el mantenimiento y la Secretaría de Energía se " +
    "informa aparte.", { size: 10, after: 100 }));
  cuerpo.push(imagen(donaLienzo(
    cats.map(([k, v]) => ({ label: CAT_LABEL[k] || k, value: v.n, color: CATEGORIA_COLOR[k] || "#ADB5BD" })),
    { anchoCm: 16.8, altoCm: 9.4, centro: String(m.n) }), 16.8, 9.4));
  cuerpo.push(notaFigura("Figura 8. Composición de las obras por categoría: cantidad y porcentaje "
    + "dentro de cada porción, con la referencia al costado."));
  const catsMonto = [...cats].sort((a, b) => b[1].of - a[1].of);
  cuerpo.push(imagen(barrasLienzo(catsMonto.map(([k, v]) => ({
    label: CAT_LABEL[k] || k, value: v.of, color: CATEGORIA_COLOR[k] || "#6F42C1",
    texto: "$ " + mm(v.of),
  })), { anchoCm: 16.8, altoItem: 52 }), 16.8,
    Math.round(catsMonto.length * 52 / 96 * 2.54 * 10) / 10));
  cuerpo.push(notaFigura("Figura 8b. Monto oficial por categoría de obra; cada barra lleva el "
    + "importe en millones."));

  // Inversión vs. mandatorias y Secretaría de Energía
  const grupos = GRUPOS.filter((g) => m.porGrupo && m.porGrupo[g]).map((g) => [g, m.porGrupo[g]]);
  if (grupos.length) {
    cuerpo.push(imagen(donaLienzo(
      grupos.map(([k, v]) => ({ label: k, value: v.n, color: GRUPO_COLOR[k] || "#ADB5BD" })),
      { anchoCm: 16.8, altoCm: 8.0, centro: String(m.n) }), 16.8, 8.0));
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

  // 8 · Notas metodológicas: se omiten a pedido (informe ejecutivo).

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
      parrafo(`${m.n} obras ordenadas por expediente. Los importes se expresan en pesos.`,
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
