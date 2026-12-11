/* ==========================================================================
   informe_html.js · Informe web autocontenido (versión navegador)
   --------------------------------------------------------------------------
   Misma estructura y secciones que generar_informe.py, pero los gráficos se
   dibujan con Chart.js y la tabla se filtra en el propio navegador.
   ========================================================================== */

import {
  metrics, detectarAnio, money, mm, pct, num, fechaAR, corta,
  ETIQUETA_ESTADO, COLOR_ESTADO, COLOR_TIPO, PALETA, MESES,
  distOrdenado, estadoOrdenado, CATEGORIAS, CATEGORIAS_MANTENIMIENTO, CATEGORIAS_DISTRIBUCION,
  colorDistrito, distritoLabel, SIN_DISTRITO,
  GRUPOS, GRUPO_COLOR,
  CATEGORIA_COLOR, CATEGORIA_DETALLE, CAT_LABEL,
  categoria, motivoCorto,
} from "./metrics.js";

const esc = (s) => String(s ?? "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;");

const media = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;

/**
 * Configuración de dona con el valor y el porcentaje en cada porción, leyenda
 * a la derecha y tamaño encuadrado dentro de la tarjeta.
 */
function donaConValores(labels, values, colors, total) {
  const tot = total || values.reduce((a, b) => a + b, 0);
  return {
    type: "doughnut",
    data: {
      labels,
      datasets: [{
        data: values, backgroundColor: colors, borderWidth: 2, borderColor: "#fff",
      }],
    },
    options: {
      cutout: "52%",
      radius: "96%",
      layout: { padding: 10 },
      plugins: {
        legend: {
          position: "right",
          labels: {
            boxWidth: 12, boxHeight: 12, padding: 11, font: { size: 12 },
            generateLabels: (chart) => {
              const ds = chart.data.datasets[0];
              const tot = ds.data.reduce((a, b) => a + b, 0) || 1;
              return chart.data.labels.map((l, i) => ({
                text: `${l} · ${num(ds.data[i])} (${pct(ds.data[i] / tot * 100)})`,
                fillStyle: ds.backgroundColor[i],
                strokeStyle: ds.backgroundColor[i],
                fontColor: "#334155",
                index: i,
              }));
            },
          },
        },
        tooltip: {
          callbacks: {
            label: (c) => `${c.label}: ${num(c.parsed)} (${pct(tot ? c.parsed / tot * 100 : 0)})`,
          },
        },
        // sin plugin externo: los rótulos se dibujan con un plugin propio
        valores: { total: tot },
      },
    },
  };
}


/** Plugin de Chart.js: referencias de la dona alrededor del anillo.
    Cada porción lleva su nombre y su valor unidos por una línea guía; las
    referencias se reparten arriba/abajo y a los costados para no pisarse. */
const PLUGIN_REFERENCIAS = function () {
  return {
    id: "referencias",
    afterDatasetsDraw(chart) {
      const { ctx } = chart;
      const meta = chart.getDatasetMeta(0);
      const datos = chart.data.datasets[0].data;
      const total = datos.reduce((a, b) => a + b, 0) || 1;
      const arcos = meta.data;
      if (!arcos || !arcos.length) return;
      const cx = arcos[0].x, cy = arcos[0].y, r = arcos[0].outerRadius;
      const W = chart.width, H = chart.height;
      const pad = 10;
      ctx.save();
      ctx.font = "600 11.5px system-ui, sans-serif";
      const items = arcos.map((a, i) => {
        const ang = (a.startAngle + a.endAngle) / 2;
        const texto = `${chart.data.labels[i]} · ${num(datos[i])} (${pct(datos[i] / total * 100)})`;
        return {
          i, ang, texto,
          color: chart.data.datasets[0].backgroundColor[i],
          w: ctx.measureText(texto).width + 12,
          sx: cx + Math.cos(ang) * (r + 3),
          sy: cy + Math.sin(ang) * (r + 3),
          lado: Math.cos(ang) >= 0 ? 1 : -1,
          y: cy + Math.sin(ang) * (r + 3),
        };
      });
      const sep = 17;
      const acomodar = (lista) => {
        lista.sort((a, b) => a.y - b.y);
        let prev = pad + 8;
        lista.forEach((it) => { it.y = Math.max(it.y, prev); prev = it.y + sep; });
        const ult = lista.length ? lista[lista.length - 1].y : 0;
        if (ult > H - pad) {
          const exceso = ult - (H - pad);
          const primero = lista[0].y;
          if (primero - exceso >= pad + 8 || lista.length > 1) {
            // recomprimir el bloque para que entre completo
            const desde = lista[0].y, hasta = ult;
            const factor = hasta > desde ? ((H - pad) - (pad + 8)) / (hasta - desde) : 0;
            lista.forEach((it) => { it.y = (pad + 8) + (it.y - desde) * factor; });
          } else {
            lista.forEach((it) => { it.y -= exceso; });
          }
        } else {
          // centrar el bloque a la altura del anillo
          const desde = lista.length ? lista[0].y : 0;
          const hasta = ult;
          const centroBloque = (desde + hasta) / 2;
          const corrimiento = Math.min(Math.max(cy - centroBloque, pad + 8 - desde), (H - pad) - hasta);
          lista.forEach((it) => { it.y += corrimiento; });
        }
      };
      const izq = items.filter((i) => i.lado < 0);
      const der = items.filter((i) => i.lado > 0);
      acomodar(izq); acomodar(der);
      items.forEach((it) => {
        const derecha = it.lado > 0;
        // las referencias van pegadas al anillo, con una línea guía corta
        const xPunto = derecha ? cx + r + 34 : cx - r - 34;
        const xCodo = cx + (r + 12) * (derecha ? 1 : -1);
        ctx.strokeStyle = it.color;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(it.sx, it.sy);
        ctx.lineTo(xCodo, it.y);
        ctx.lineTo(xPunto, it.y);
        ctx.stroke();
        ctx.fillStyle = it.color;
        ctx.beginPath();
        ctx.arc(xPunto, it.y, 3.4, 0, Math.PI * 2);
        ctx.fill();
        // el texto se achica (y si hace falta se corta) para no salir del gráfico
        const espacio = derecha ? W - 8 - (xPunto + 7) : (xPunto - 7) - 8;
        let fuente = 11.5;
        let texto = it.texto;
        ctx.textAlign = derecha ? "left" : "right";
        ctx.textBaseline = "middle";
        do {
          ctx.font = `600 ${fuente}px system-ui, sans-serif`;
          if (ctx.measureText(texto).width <= espacio) break;
          if (fuente <= 8.5) {
            const corte = Math.max(6, Math.floor(texto.length * espacio / ctx.measureText(texto).width) - 1);
            texto = texto.slice(0, corte).trimEnd() + "…";
            break;
          }
          fuente -= 0.5;
        } while (fuente > 8);
        ctx.fillStyle = "#334155";
        ctx.fillText(texto, derecha ? xPunto + 7 : xPunto - 7, it.y);
      });
      ctx.restore();
    },
  };
};

/** Plugin: escribe la cantidad sobre cada barra (gráfico de tramos). */
const PLUGIN_BARRAS = function () {
  return {
    id: "valoresBarras",
    afterDatasetsDraw(chart) {
      const { ctx } = chart;
      const meta = chart.getDatasetMeta(0);
      ctx.save();
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.font = "700 12px system-ui, sans-serif";
      ctx.fillStyle = "#1c2333";
      meta.data.forEach((barra, i) => {
        const v = chart.data.datasets[0].data[i];
        if (!v) return;
        ctx.fillText(num(v), barra.x, barra.y - 6);
      });
      ctx.restore();
    },
  };
};

/** Plugin de Chart.js que escribe el valor/porcentaje sobre cada porción. */
const PLUGIN_VALORES = function () {
  return {
    id: "valores",
    afterDatasetsDraw(chart) {
      const { ctx } = chart;
      const meta = chart.getDatasetMeta(0);
      const total = chart.data.datasets[0].data.reduce((a, b) => a + b, 0) || 1;
      ctx.save();
      meta.data.forEach((arco, i) => {
        const valor = chart.data.datasets[0].data[i];
        if (!valor) return;
        const p = valor / total * 100;
        const pos = arco.tooltipPosition();
        const etiqueta = String(chart.data.labels[i] || "");
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        if (p >= 9) {
          ctx.fillStyle = "#fff";
          ctx.font = "700 10.5px system-ui, sans-serif";
          ctx.fillText(etiqueta.length > 16 ? etiqueta.slice(0, 15) + "…" : etiqueta,
            pos.x, pos.y - (p >= 12 ? 17 : 13));
          ctx.font = "700 15px system-ui, sans-serif";
          ctx.fillText(num(valor), pos.x, pos.y - 2);
          ctx.font = "600 11.5px system-ui, sans-serif";
          ctx.fillText(pct(p, p >= 10 ? 0 : 1), pos.x, pos.y + 15);
        } else {
          // porciones chicas: sólo el porcentaje, con una fuente que entra en el
          // ancho del arco (sin salirse del anillo ni encimarse)
          const ang = (arco.startAngle + arco.endAngle) / 2;
          const r = (arco.innerRadius + arco.outerRadius) / 2;
          const x = arco.x + Math.cos(ang) * r;
          const y = arco.y + Math.sin(ang) * r;
          const anchoPorcion = (arco.endAngle - arco.startAngle) * r;
          const fs = Math.max(7, Math.min(12, anchoPorcion * 0.5));
          ctx.fillStyle = "#fff";
          ctx.font = `700 ${fs.toFixed(1)}px system-ui, sans-serif`;
          ctx.fillText(pct(p, p >= 99.5 ? 0 : 1), x, y);
        }
      });
      ctx.restore();
    },
  };
};

function kpi(label, valor, detalle = "", color = "#0d6efd") {
  return `<div class="kpi" style="--k:${color}">
    <div class="kpi-label">${esc(label)}</div>
    <div class="kpi-val">${esc(valor)}</div>
    <div class="kpi-det">${detalle}</div></div>`;
}

function card(titulo, cuerpo, sub = "") {
  return `<section class="card"><h3>${esc(titulo)}</h3>
    ${sub ? `<p class="card-sub">${sub}</p>` : ""}${cuerpo}</section>`;
}

function tabla(headers, filas, clases = "", alinear = {}) {
  const th = headers.map((h, i) => `<th class="${alinear[i] || ""}">${h}</th>`).join("");
  const trs = filas.map((f) => `<tr>${f.map((c, i) => `<td class="${alinear[i] || ""}">${c}</td>`).join("")}</tr>`).join("");
  return `<div class="tabla-wrap"><table class="${clases}"><thead><tr>${th}</tr></thead><tbody>${trs}</tbody></table></div>`;
}

/** Devuelve { html, charts } — charts se inicializan después de insertar el HTML. */
export function buildInforme(rows, meta, titulo, opciones = {}) {
  const chartSrc = opciones.chartSrc || "vendor/chart.umd.js";
  const distritos = Array.isArray(opciones.distritos) ? opciones.distritos : null;
  // Informe de un solo distrito: se aclara en el título y el subtítulo.
  if (distritos && distritos.length === 1) {
    titulo = distritos[0] === SIN_DISTRITO ? `Informe de obras · ${SIN_DISTRITO}`
      : `Informe de obras · Distrito ${distritos[0]}`;
  }
  const m = metrics(rows);
  const anio = detectarAnio(rows, meta);
  const dist = distOrdenado(m);
  const est = estadoOrdenado(m);
  const charts = [];
  const addChart = (id, cfg) => { charts.push([id, cfg]); };

  /* -------------------------------------------------------------- KPIs */
  const kpis = [
    kpi("Obras", `${m.n}`, `${m.nExpedientes} expedientes · ${m.nLocalidades} distritos`, "#0d6efd"),
    kpi("Monto oficial", `$ ${mm(m.totOf)}`, `${money(m.totOf)} licitados`, "#6f42c1"),
    kpi("Monto adjudicado", `$ ${mm(m.totAdj)}`, `${money(m.totAdj)} · ${m.nConAdj} obras`, "#198754"),
    kpi("Ahorro total", `$ ${mm(m.difTotal)}`, `${money(m.difTotal)} · ${pct(m.difPct)}`, "#fd7e14"),
    kpi("Ahorro medio", pct(m.ahorroMedio), `mediana ${pct(m.ahorroMediano)} · ${m.nConAdj} obras`, "#20c997"),
    kpi("Plazo medio", m.plazoMedio ? `${Math.round(m.plazoMedio)} días` : "—",
      m.plazoMediano ? `mediana ${Math.round(m.plazoMediano)} días · ${m.plazos.length} obras` : "sin datos", "#17a2b8"),
  ].join("");

  /* ------------------------------------------------- 1. Distritos */
  // Dona de distritos con las referencias de cada porción alrededor del anillo.
  const cfgDist = donaConValores(
    dist.map(([k]) => distritoLabel(k)), dist.map(([, v]) => v.n),
    dist.map(([k], i) => colorDistrito(k, i)), m.n);
  cfgDist.options.leyendaAlrededor = true;
  cfgDist.options.radius = "58%";
  cfgDist.options.cutout = "58%";
  cfgDist.options.layout = { padding: { top: 6, bottom: 6, left: 8, right: 8 } };
  cfgDist.options.plugins.legend = { display: false };
  addChart("chDist", cfgDist);
  addChart("chDistMonto", {
    type: "bar",
    data: {
      labels: [...dist].sort((a, b) => b[1].of - a[1].of).map(([k]) => distritoLabel(k)),
      datasets: [{
        data: [...dist].sort((a, b) => b[1].of - a[1].of).map(([, v]) => v.of),
        backgroundColor: [...dist].sort((a, b) => b[1].of - a[1].of)
          .map(([k], i) => colorDistrito(k, i)),
        borderRadius: 6,
      }],
    },
    options: {
      indexAxis: "y", plugins: { legend: { display: false } },
      scales: { x: { ticks: { callback: (v) => "$ " + mm(v), font: { size: 10 } } } },
    },
  });

  const filasDist = dist.map(([k, v]) => [
    `<strong>${esc(distritoLabel(k))}</strong>`, num(v.n), pct(v.n / m.nDistritos * 100),
    money(v.of), pct(v.of / m.totOf * 100), money(v.adj || null),
    pct(media(v.ahorros)), pct(v.nFin / v.n * 100),
  ]);
  const tablaDist = tabla(["Distrito", "Obras", "% obras", "Monto oficial", "% monto",
    "Monto adjudicado", "Ahorro medio", "% finalizadas"], filasDist, "t-datos",
    { 1: "num", 2: "num", 3: "num", 4: "num", 5: "num", 6: "num", 7: "num" });

  /* ------------------------------------------------- 2. Estados */
  addChart("chEstado", donaConValores(
    est.map(([k]) => ETIQUETA_ESTADO[k] || k), est.map(([, v]) => v.n),
    est.map(([k], i) => COLOR_ESTADO[k] || PALETA[i % PALETA.length]), m.n));

  const filasEst = est.map(([k, v]) => [
    `<span class="chip" style="background:${COLOR_ESTADO[k] || "#adb5bd"}">${esc(ETIQUETA_ESTADO[k] || k)}</span>`,
    num(v.n), pct(v.n / m.nDistritos * 100), money(v.of), money(v.adj || null),
    v.adj ? money(v.of - v.adj) : "—",
  ]);
  // Las obras devueltas sin distrito no son un distrito: fila aparte, sin %.
  if (m.devueltas.length) {
    const ofDev = m.devueltas.reduce((a, r) => a + (r.monto_oficial || 0), 0);
    filasEst.push([`<span class="chip" style="background:#94a3b8">${esc(SIN_DISTRITO)}</span>`,
      num(m.devueltas.length), "—", money(ofDev), "—", "—"]);
  }
  const tablaEst = tabla(["Estado", "Obras", "% obras", "Monto oficial", "Monto adjudicado", "Ahorro"],
    filasEst, "t-datos", { 1: "num", 2: "num", 3: "num", 4: "num", 5: "num" })
    + (m.devueltas.length
      ? `<p class="nota-fig">Las ${m.devueltas.length} obras devueltas tienen la celda «Distrito» `
        + `vacía: no pertenecen a ningún distrito y no entran en los porcentajes por distrito.</p>`
      : "");

  // motivos de devolución
  const obs = {};
  rows.forEach((r) => { const mo = motivoCorto(r.observacion); if (mo) obs[mo] = (obs[mo] || 0) + 1; });
  const obsHTML = Object.keys(obs).length
    ? `<ul class="lista-obs">${Object.entries(obs).sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `<li>${esc(k)} — <strong>${v}</strong> ${v === 1 ? "obra" : "obras"}</li>`).join("")}</ul>`
    : `<p class="vacio">Sin observaciones registradas.</p>`;

  // matriz distrito × estado
  const cols = est.map(([k]) => ETIQUETA_ESTADO[k] || k);
  const datosHeat = {};
  for (const [k, v] of dist) for (const [ek, ev] of Object.entries(v.estados)) {
    datosHeat[`${k}|${ETIQUETA_ESTADO[ek] || ek}`] = ev;
  }
  const vmax = Math.max(1, ...Object.values(datosHeat));
  const filaHeat = (nombre, vals) => `<tr><td><strong>${esc(nombre)}</strong></td>${cols.map((c, i) => {
    const v = vals[i];
    const alfa = 0.06 + 0.9 * (v / vmax);
    const color = alfa > 0.55 ? "#fff" : "#1c2333";
    return `<td class="heat" style="background:rgba(13,110,253,${alfa.toFixed(2)});color:${color}">${v}</td>`;
  }).join("")}</tr>`;
  const heatRows = dist.map(([k]) => filaHeat(distritoLabel(k),
    cols.map((c) => datosHeat[`${k}|${c}`] || 0))).join("")
    // Fila aparte con las obras devueltas (celda de distrito vacía).
    + (m.devueltas.length
      ? filaHeat(SIN_DISTRITO, cols.map((c) => m.devueltas.filter((r) =>
        (ETIQUETA_ESTADO[r.estado] || r.estado) === c).length))
      : "");
  const heat = `<div class="tabla-wrap"><table class="t-datos heat"><thead><tr><th>Distrito</th>
    ${cols.map((c) => `<th class="num">${esc(c)}</th>`).join("")}</tr></thead><tbody>${heatRows}</tbody></table></div>`;

  /* ------------------------------------------------- 3. Oficial vs adjudicado */
  const porDistAhorro = Object.entries(m.porDistrito)
    .map(([k, v]) => [k, media(v.ahorros)])
    .sort((a, b) => (b[1] ?? -999) - (a[1] ?? -999));
  addChart("chAhorroDist", {
    type: "bar",
    data: {
      labels: porDistAhorro.map(([k]) => k),
      datasets: [{ data: porDistAhorro.map(([, v]) => v || 0), backgroundColor: "#198754", borderRadius: 6 }],
    },
    options: {
      indexAxis: "y", plugins: { legend: { display: false } },
      scales: { x: { ticks: { callback: (v) => pct(v, 0), font: { size: 10 } } } },
    },
  });

  const desvios = rows.filter((r) => r.ahorro_pct !== null)
    .sort((a, b) => a.ahorro_pct - b.ahorro_pct).slice(0, 8);
  const filasDesv = desvios.map((r) => [
    esc(r.expte), esc(r.distrito), esc(corta(r.contratista || "—", 24)),
    money(r.monto_oficial), money(r.monto_adjudicado),
    `<strong style="color:${r.ahorro_pct < 0 ? "#dc3545" : "#198754"}">${pct(r.ahorro_pct)}</strong>`,
  ]);
  const tablaDesv = tabla(["Expte", "Distrito", "Contratista", "Oficial", "Adjudicado", "Desvío"],
    filasDesv, "t-datos", { 3: "num", 4: "num", 5: "num" });

  addChart("chTramos", {
    type: "bar",
    data: {
      labels: m.tramosAhorro.map((t) => t.etiqueta),
      datasets: [{
        data: m.tramosAhorro.map((t) => t.n),
        backgroundColor: m.tramosAhorro.map((t) => t.color),
        borderRadius: 6,
        // el valor se escribe arriba de cada barra (sin plugin externo)
        _total: m.nConAdj,
      }],
    },
    options: {
      layout: { padding: { top: 22 } },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (c) => `${num(c.parsed.y)} obras (${pct(m.nConAdj ? c.parsed.y / m.nConAdj * 100 : 0)})`,
          },
        },
      },
      scales: {
        x: { ticks: { font: { size: 11 }, color: "#475569" }, grid: { display: false } },
        y: { beginAtZero: true, ticks: { precision: 0 }, grid: { color: "#EEF1F6" } },
      },
    },
  });

  /* --------------------------- 3b. Ranking de empresas con mejor ahorro */
  const ranking = m.rankingAhorro;
  const filasRank = ranking.slice(0, 12).map((r, i) => [
    `<strong>${i + 1}</strong>`, esc(corta(r.contratista, 34)), num(r.n),
    `<strong style="color:#059669">${pct(r.ahorro)}</strong>`, pct(r.ahorroMediano),
    money(r.ahorroTotal), money(r.adj),
  ]);
  const tablaRank = ranking.length
    ? tabla(["#", "Empresa", "Obras", "Ahorro medio", "Ahorro mediano", "Ahorro acumulado", "Monto adjudicado"],
      filasRank, "t-datos", { 2: "num", 3: "num", 4: "num", 5: "num", 6: "num" })
    : `<p class="vacio">No hay empresas con ${m.minObrasRanking} o más obras comparables.</p>`;

  addChart("chRank", {
    type: "bar",
    data: {
      labels: ranking.slice(0, 10).map((r) => corta(r.contratista, 24)),
      datasets: [{
        data: ranking.slice(0, 10).map((r) => r.ahorro),
        backgroundColor: ranking.slice(0, 10).map((_, i) => PALETA[i % PALETA.length]),
        borderRadius: 6,
      }],
    },
    options: {
      indexAxis: "y",
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: (c) => pct(c.parsed.x) } },
      },
      scales: {
        x: { beginAtZero: true, ticks: { callback: (v) => pct(v, 0), font: { size: 10 } }, grid: { color: "#EEF1F6" } },
        y: { ticks: { font: { size: 11 } }, grid: { display: false } },
      },
    },
  });

  /* ------------------------------------------------- 4. Contratistas */
  const porMonto = Object.entries(m.porContratista).sort((a, b) => b[1].adj - a[1].adj).slice(0, 10);
  addChart("chContr", {
    type: "bar",
    data: {
      labels: porMonto.map(([k]) => corta(k, 26)),
      datasets: [{ data: porMonto.map(([, v]) => v.adj), backgroundColor: porMonto.map((_, i) => PALETA[i % PALETA.length]), borderRadius: 6 }],
    },
    options: {
      indexAxis: "y", plugins: { legend: { display: false } },
      scales: { x: { ticks: { callback: (v) => "$ " + mm(v), font: { size: 10 } } } },
    },
  });
  const filasContr = porMonto.map(([k, v]) => [
    esc(corta(k, 30)), num(v.n), money(v.adj), pct(v.adj / m.totAdj * 100),
    pct(media(v.ahorros)),
  ]);
  const tablaContr = tabla(["Contratista", "Obras", "Monto adjudicado", "% del total", "Ahorro medio"],
    filasContr, "t-datos", { 1: "num", 2: "num", 3: "num", 4: "num" });

  /* ------------------------------------------------- 5. Evolución */
  const meses = Object.keys(m.porMes).sort();
  addChart("chMes", {
    type: "bar",
    data: {
      labels: meses.map((k) => { const [y, mo] = k.split("-"); return `${MESES[+mo - 1]}${y.slice(2)}`; }),
      datasets: [{ data: meses.map((k) => m.porMes[k].n), backgroundColor: "#0d6efd", borderRadius: 4 }],
    },
    options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } },
  });

  // Categorías de obra (inversión, podas, limpieza de traza, mantenimiento,
  // mandatorias y Secretaría de Energía), siempre en el mismo orden.
  const cats = CATEGORIAS
    .filter((c) => m.porCategoria[c])
    .map((c) => [c, m.porCategoria[c]]);
  addChart("chTipo", donaConValores(
    cats.map(([k]) => CAT_LABEL[k] || k), cats.map(([, v]) => v.n),
    cats.map(([k]) => CATEGORIA_COLOR[k] || "#94a3b8"), m.n));

  // Inversión vs. mandatorias y Secretaría de Energía (comparación directa).
  const grupos = GRUPOS.filter((g) => m.porGrupo && m.porGrupo[g]).map((g) => [g, m.porGrupo[g]]);
  addChart("chGrupo", donaConValores(
    grupos.map(([k]) => k), grupos.map(([, v]) => v.n),
    grupos.map(([k]) => GRUPO_COLOR[k] || "#94a3b8"), m.n));
  const filasGrupo = grupos.map(([k, v]) => [
    `<span class="chip" style="background:${GRUPO_COLOR[k] || "#adb5bd"}">${esc(k)}</span>`,
    num(v.n), pct(v.n / m.n * 100), money(v.of), pct(v.of / m.totOf * 100),
    money(v.adj || null), pct(media(v.ahorros)),
  ]);
  const tablaGrupo = tabla(["Grupo", "Obras", "% obras", "Monto oficial", "% monto",
    "Monto adjudicado", "Ahorro medio"], filasGrupo, "t-datos",
    { 1: "num", 2: "num", 3: "num", 4: "num", 5: "num", 6: "num" });
  // Inversión y mantenimiento por distrito, sin mezclar el refuerzo/remodelación
  // con las podas ni con las limpiezas de traza.
  const matInv = {};
  rows.forEach((r) => {
    const c = categoria(r);
    if (!CATEGORIAS_DISTRIBUCION.includes(c)) return;
    const k = `${c}|${r.distrito}`;
    matInv[k] = (matInv[k] || 0) + 1;
  });
  const distInv = [...dist].map(([k]) => k);
  addChart("chCatDist", {
    type: "bar",
    data: {
      labels: distInv,
      datasets: CATEGORIAS_DISTRIBUCION.map((c) => ({
        label: c,
        data: distInv.map((d) => matInv[`${c}|${d}`] || 0),
        backgroundColor: CATEGORIA_COLOR[c],
        borderRadius: 4,
      })),
    },
    options: {
      plugins: { legend: { position: "bottom" } },
      scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true, ticks: { precision: 0 } } },
    },
  });

  const filasCat = cats.map(([k, v]) => [
    `<span class="chip" style="background:${CATEGORIA_COLOR[k] || "#94a3b8"}">${esc(k)}</span>`,
    num(v.n), pct(v.n / m.n * 100), money(v.of), pct(v.of / m.totOf * 100),
    money(v.adj || null), pct(media(v.ahorros)),
  ]);
  const tablaCat = tabla(["Categoría", "Obras", "% obras", "Monto oficial", "% monto",
    "Monto adjudicado", "Ahorro medio"], filasCat, "t-datos",
    { 1: "num", 2: "num", 3: "num", 4: "num", 5: "num", 6: "num" });

  addChart("chCatMonto", {
    type: "bar",
    data: {
      labels: cats.map(([k]) => k),
      datasets: [
        { label: "Monto oficial", data: cats.map(([, v]) => v.of), backgroundColor: "#6f42c1", borderRadius: 5 },
        { label: "Monto adjudicado", data: cats.map(([, v]) => v.adj), backgroundColor: "#198754", borderRadius: 5 },
      ],
    },
    options: {
      indexAxis: "y", plugins: { legend: { position: "bottom" } },
      scales: { x: { ticks: { callback: (v) => "$ " + mm(v), font: { size: 10 } } } },
    },
  });

  const tramos = [["≤ 30 d", 30], ["31-60 d", 60], ["61-90 d", 90], ["91-180 d", 180], [">180 d", Infinity]];
  let acum = 0;
  const tramosData = tramos.map(([lab, hilo], i) => {
    const desde = acum; acum = hilo;
    const n = m.plazos.filter((d) => d > (i === 0 ? 0 : desde) && d <= hilo).length;
    return [lab, n];
  });
  addChart("chPlazos", {
    type: "bar",
    data: {
      labels: tramosData.map(([l]) => l),
      datasets: [{ data: tramosData.map(([, v]) => v), backgroundColor: ["#20c997", "#0d6efd", "#fd7e14", "#6f42c1", "#dc3545"], borderRadius: 4 }],
    },
    options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } },
  });

  /* ------------------------------------------------- 6. Top obras */
  const top = rows.filter((r) => r.monto_oficial).sort((a, b) => b.monto_oficial - a.monto_oficial).slice(0, 12);
  const filasTop = top.map((r) => [
    esc(r.expte), esc(r.distrito), esc(categoria(r)), esc(corta(r.descripcion || r.direccion || "", 78)),
    money(r.monto_oficial), money(r.monto_adjudicado), pct(r.ahorro_pct),
    esc(ETIQUETA_ESTADO[r.estado] || r.estado),
  ]);
  const tablaTop = tabla(["Expte", "Distrito", "Categoría", "Obra", "Oficial", "Adjudicado", "Ahorro", "Estado"],
    filasTop, "t-datos comp", { 4: "num", 5: "num", 6: "num" });

  /* ------------------------------------------------- 7. Tabla completa */
  const filasAll = rows.map((r) => [
    esc(r.expte), esc(r.concurso_compras || "—"), fechaAR(r.fecha_carga), esc(r.distrito),
    esc(categoria(r)), esc(ETIQUETA_ESTADO[r.estado] || r.estado),
    esc(corta(r.descripcion || "", 115)),
    money(r.monto_oficial), money(r.monto_adjudicado), pct(r.ahorro_pct),
    esc(corta(r.contratista || "—", 24)), esc(r.estado),
  ]);
  const tablaAll = tabla(
    ["Expte", "Concurso", "Carga", "Distrito", "Categoría", "Estado", "Descripción",
      "Monto oficial", "Monto adjudicado", "Ahorro", "Contratista", "_estado"],
    filasAll, "t-datos t-all comp",
    { 7: "num", 8: "num", 9: "num" });

  // Matriz categoría × distrito
  const distNombres = dist.map(([k]) => k);
  const matCat = {};
  rows.forEach((r) => {
    const c = categoria(r);
    const k = `${c}|${r.distrito}`;
    matCat[k] = (matCat[k] || 0) + 1;
  });
  const filasCatDist = cats.map(([c]) => [
    `<strong>${esc(c)}</strong>`,
    ...distNombres.map((d) => {
      const v = matCat[`${c}|${d}`] || 0;
      return v ? `<strong>${v}</strong>` : "—";
    }),
    `<strong>${num(m.porCategoria[c].n)}</strong>`,
  ]);
  const tablaCatDist = tabla(["Categoría", ...distNombres, "Total"], filasCatDist, "t-datos",
    Object.fromEntries(distNombres.map((_, i) => [i + 1, "num"])));

  const distOpts = dist.map(([k]) => `<option value="${esc(k)}">${esc(k)}</option>`).join("");
  const estOpts = est.map(([k]) => `<option value="${esc(k)}">${esc(ETIQUETA_ESTADO[k] || k)}</option>`).join("");

  const notas = `<ul class="notas">
    <li><strong>Fuente:</strong> ${esc(meta.archivo || "listado de obras")} (${meta.paginas || "?"} páginas),
        procesado en el navegador con extracción por coordenadas.</li>
    <li><strong>Unidad de análisis:</strong> obra (una fila del listado). Un expediente puede
        contener varias obras (${m.nExpedientes} expedientes → ${m.n} obras).</li>
    <li><strong>Monto oficial / adjudicado:</strong> suma de los importes declarados. El
        <em>ahorro</em> es <code>monto oficial − monto adjudicado</code>; un valor negativo indica
        adjudicación por encima del presupuesto oficial.</li>
    <li><strong>Cobertura de la comparación:</strong> ${m.nConAdj} de ${m.n} obras tienen ambos
        montos; las restantes (${m.n - m.nConAdj}) no tienen adjudicación y quedan fuera de los
        porcentajes de ahorro.</li>
    <li><strong>Distrito:</strong> columna «Distrito» del listado (${dist.map(([k]) => esc(k)).join(", ")}).
        Las filas con esa celda vacía son <strong>obras devueltas</strong> y se informan en un
        bloque aparte, fuera de los gráficos por distrito: no se le asignan al distrito de la
        fila anterior ni cuentan en los porcentajes por distrito.</li>
    <li><strong>Clasificación:</strong> el <em>código</em> manda. Código MMTO = mantenimiento
        (refuerzo, remodelación, reemplazo, postes, columnas, bases, fundaciones…); si en la
        descripción sólo aparecen poda/árboles es <em>Podas</em> y si sólo aparecen limpieza,
        traza o «liberar espacio» es <em>Limpieza de traza</em>. Código de año (25…, 26…): es
        <em>Inversión</em> si lo pidió la Distribución / ENERSA y <em>Mandatoria</em> si lo pidió
        un cliente. La inversión no se mezcla con el mantenimiento.</li>
    <li><strong>Privacidad:</strong> el PDF nunca se sube a un servidor; todo el procesamiento
        ocurre en este navegador.</li>
  </ul>`;

  const soloDistrito = distritos && distritos.length === 1 ? distritos[0] : null;
  const unDistrito = soloDistrito;

  const html = `<!DOCTYPE html>
<html lang="es-AR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(titulo)}</title>
<style>${CSS}</style>
<script src="${esc(chartSrc)}"></script>
</head><body>
<header class="hero"><div class="hero-in">
  <h1>${esc(titulo)}</h1>
  <p>Informe ejecutivo de obras · distribución por distrito, estados, montos oficiales y adjudicados${distritos && distritos.length < 3 ? ` · ${distritos.join(" · ")}` : ""}</p>
  <span class="badge">Generado el ${new Date().toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" })} · ${m.n} obras · ${m.nExpedientes} expedientes</span>
</div></header>
<div class="wrap">
  ${soloDistrito === SIN_DISTRITO ? `<p style="border-left:4px solid #94a3b8;background:#f8fafc;padding:10px 14px;border-radius:8px;font-size:13px;color:#334155;margin:0 0 14px">
    <strong>${esc(SIN_DISTRITO)}:</strong> son las ${m.n} filas del listado con la celda «Distrito»
    vacía. No pertenecen a ningún distrito: no se le asignan al distrito de la fila anterior y no
    forman parte de los gráficos ni de los porcentajes por distrito.</p>`
  : soloDistrito ? `<p style="border-left:4px solid #c2410c;background:#fff7ed;padding:10px 14px;border-radius:8px;font-size:13px;color:#7c2d12;margin:0 0 14px">
    <strong>Informe del distrito ${esc(soloDistrito)}:</strong> incluye las ${m.n} obras que
    tienen «${esc(soloDistrito)}» en la columna «Distrito» del listado. Las filas con esa celda
    vacía son proyectos devueltos y no se asignan a ningún distrito.</p>` : ""}
  <div class="kpis">${kpis}</div>

  <h2 class="sec">1 · Distribución por distrito</h2>
  <div class="grid g2">
    ${card("% de obras por distrito", `<div class="chart-box dona"><canvas id="chDist"></canvas></div>`,
    "Participación de cada distrito sobre el total de obras del listado.")}
    ${card("Monto oficial por distrito", `<div class="chart-box"><canvas id="chDistMonto"></canvas></div>`,
    "Importe licitado acumulado en cada distrito.")}
  </div>
  ${card("Detalle por distrito", tablaDist, "Cantidad, participación, montos y porcentaje de obras finalizadas.")}

  <h2 class="sec">2 · Estado de las obras</h2>
  <div class="grid g2">
    ${card("% de obras por estado", `<div class="chart-box alto"><canvas id="chEstado"></canvas></div>`,
    "Situación actual de cada obra según la columna «Estado».")}
    ${card("Avance de gestión", `<div class="grid g2" style="gap:12px">
        ${kpi("Finalizadas", num(m.nFinalizadas), pct(m.nFinalizadas / m.n * 100) + " del total", "#198754")}
        ${kpi("En ejecución", num(m.nEjecucion), pct(m.nEjecucion / m.n * 100) + " del total", "#0d6efd")}
        ${kpi("Devueltas", num(m.nDevueltas), "concurso cerrado por ofertas elevadas", "#fd7e14")}
        ${kpi("Sin adjudicar", num(m.nSinAdj), "pendientes de adjudicación", "#dc3545")}
      </div>`, "Resumen de estados y motivos de devolución.")}
  </div>
  <div class="grid g2">
    ${card("Detalle por estado", tablaEst)}
    ${card("Motivos de devolución / cierre", obsHTML, "Observaciones registradas en las obras devueltas.")}
  </div>
  ${card("Matriz distrito × estado", heat, "Cantidad de obras en cada combinación. El color indica concentración.")}
  ${m.devueltas.length ? card(`${SIN_DISTRITO} (${m.devueltas.length})`,
    tabla(["Expte", "Código", "Obra", "Categoría", "Estado", "Monto oficial", "Cargada"],
      m.devueltas.map((r) => [esc(r.expte), esc(r.codigo), esc(corta(r.descripcion || "—", 46)),
        esc(CAT_LABEL[categoria(r, r._cat)] || categoria(r, r._cat) || "—"),
        esc(ETIQUETA_ESTADO[r.estado] || r.estado), money(r.monto_oficial), fechaAR(r.fecha_carga)]),
      "t-datos", { 5: "num" }),
    "Filas del listado con la celda «Distrito» vacía: no se asignan al distrito de la fila "
    + "anterior y no forman parte de los gráficos ni de los porcentajes por distrito.") : ""}

  <h2 class="sec">3 · Monto oficial vs. monto adjudicado</h2>
  ${card("Ahorro medio por distrito", `<div class="chart-box"><canvas id="chAhorroDist"></canvas></div>`,
    `Promedio de (oficial − adjudicado) / oficial, sólo obras con adjudicación. Diferencia global: ${money(m.difTotal)} (${pct(m.difPct)} del oficial).`)}
  ${card("Cómo se reparte el ahorro entre las obras", `<div class="grid g3" style="gap:10px">
      ${kpi("Adjudicadas por debajo", num(m.nBajo), "ahorro positivo", "#059669")}
      ${kpi("Adjudicadas por encima", num(m.nSobre), "desvío negativo", "#dc2626")}
      ${kpi("Sin diferencia", num(m.nIgual), "igual al oficial", "#6b7280")}
    </div><div class="sep"></div>
    <div class="chart-box"><canvas id="chTramos"></canvas></div>`,
  `Cada barra cuenta cuántas obras lograron ese nivel de ahorro sobre el monto oficial (${m.nConAdj} obras comparables).`)}
  ${card("Ranking de empresas con mejor ahorro", `<div class="chart-box" style="height:300px"><canvas id="chRank"></canvas></div>
    <div class="sep"></div>${tablaRank}`,
  `Empresas con ${m.minObrasRanking} o más obras comparables, ordenadas por ahorro promedio respecto del precio oficial.`)}
  ${card("Mayores desvíos", tablaDesv,
    "Ocho obras con mayor diferencia porcentual (negativa = se adjudicó por encima del oficial).")}

  <h2 class="sec">4 · Contratistas</h2>
  <div class="grid g2">
    ${card("Top 10 por monto adjudicado", `<div class="chart-box"><canvas id="chContr"></canvas></div>`,
    `${m.nContratistas} contratistas identificados en el listado.`)}
    ${card("Ranking por monto", tablaContr, "Participación sobre el monto total adjudicado.")}
  </div>

  <h2 class="sec">5 · Evolución y composición</h2>
  ${card("Inversión vs. mandatorias y Secretaría de Energía",
    `<div class="chart-box alto"><canvas id="chGrupo"></canvas></div><div class="sep"></div>${tablaGrupo}`,
    "Mantenimiento (código MMTO), inversión (código de año pedido por la Distribución / ENERSA), "
    + "obras mandatorias (código de año pedido por un cliente) y Secretaría de Energía: cuatro "
    + "grupos que no se mezclan.")}
  ${card("Obras cargadas por mes", `<div class="chart-box"><canvas id="chMes"></canvas></div>`,
    "Según la fecha de carga del expediente.")}
  <div class="grid g2">
    ${card("Categoría de las obras", `<div class="chart-box alto"><canvas id="chTipo"></canvas></div>`,
    "Mantenimiento con su detalle de podas y limpieza de traza, inversión, mandatorias y Secretaría de Energía.")}
    ${card("Inversión y mantenimiento por distrito", `<div class="chart-box"><canvas id="chCatDist"></canvas></div>`,
    "Cantidad de obras en cada distrito, separando la inversión (obra nueva) del mantenimiento, las podas y las limpiezas de traza.")}
  </div>
  <div class="grid g2">
    ${card("Plazos de ejecución", `<div class="grid g3" style="gap:10px">
        ${kpi("Plazo medio", m.plazoMedio ? Math.round(m.plazoMedio) + " d" : "—", "inicio → fin", "#17a2b8")}
        ${kpi("Mediana", m.plazoMediano ? Math.round(m.plazoMediano) + " d" : "—", "valor central", "#6f42c1")}
        ${kpi("Obras con plazo", num(m.plazos.length), "con ambas fechas", "#20c997")}
      </div><div class="sep"></div>
      <div class="chart-box"><canvas id="chPlazos"></canvas></div>`,
    "Días corridos entre Fecha Inicio y Fecha Fin declaradas.")}
  </div>

  <div class="grid g2">
    ${card("Monto oficial y adjudicado por categoría", `<div class="chart-box"><canvas id="chCatMonto"></canvas></div>`,
    "Comparación de importes entre categorías de obra.")}
    ${card("Detalle por categoría", tablaCat, "Cantidad, participación, montos y ahorro medio de cada categoría.")}
  </div>
  ${card("Categoría por distrito", tablaCatDist, "CANTX en cada distrito.")}

  <h2 class="sec">6 · Obras más relevantes por monto</h2>
  ${card("Top 12 obras por monto oficial", tablaTop, "Ordenadas por importe oficial.")}

  <h2 class="sec">7 · Detalle completo</h2>
  ${card("Listado de obras", `<div class="filtros">
      <input id="q" type="search" placeholder="Buscar expte, descripción, contratista…">
      <select id="fd"><option value="">Todos los distritos</option>${distOpts}</select>
      <select id="fe"><option value="">Todos los estados</option>${estOpts}</select>
      <button class="btn" id="csv">Exportar CSV</button>
      <span class="contador" id="cnt"></span></div>${tablaAll.replace('class="t-datos t-all comp"', 'class="t-datos t-all comp" id="tall"')}`,
    "La tabla se puede filtrar por texto, distrito y estado.")}

  ${unDistrito ? "" : `<h2 class="sec">8 · Notas metodológicas</h2>
  ${card("Cómo leer este informe", notas)}`}
  <footer>Informe generado en el navegador · Gerencia Zona Oeste · ${new Date().toLocaleDateString("es-AR")}</footer>
</div>
<script>${JS}</script>
</body></html>`;

  return { html: conGraficos(html, charts), charts, anio, metrics: m };
}

/* --------------------------------------------------------- serialización */
/** Convierte la lista de gráficos en código JS (incluye las funciones). */
function jsify(v) {
  if (typeof v === "function") return v.toString();
  if (Array.isArray(v)) return "[" + v.map(jsify).join(",") + "]";
  if (v && typeof v === "object") {
    return "{" + Object.entries(v)
      .filter(([, val]) => val !== undefined)
      .map(([k, val]) => JSON.stringify(k) + ":" + jsify(val)).join(",") + "}";
  }
  if (v === undefined) return "undefined";
  return JSON.stringify(v);
}

/** Inyecta la inicialización de Chart.js en el HTML del informe. */
function conGraficos(html, charts) {
  // Las opciones de los gráficos se serializan con sus funciones, pero esas
  // funciones llaman a los formateadores del módulo: hay que redefinirlos en
  // el ámbito del informe generado.
  const pluginDonas = `${jsify(PLUGIN_VALORES)}`;
  const pluginReferencias = `${jsify(PLUGIN_REFERENCIAS)}`;
  const pluginBarras = `${jsify(PLUGIN_BARRAS)}`;

  const previos = `const money = ${jsify(money)};
const mm = ${jsify(mm)};
const pct = ${jsify(pct)};
const num = ${jsify(num)};
const corta = ${jsify(corta)};`;

  const init = `<script>
(function(){
  if(!window.Chart) return;
  ${previos}
  const CHARTS = ${jsify(charts)};
  Chart.defaults.font.family = 'system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif';
  Chart.defaults.font.size = 11;
  Chart.defaults.maintainAspectRatio = false;
  Chart.defaults.color = '#475569';
  const DONAS = ['chDist', 'chEstado', 'chTipo'];
  CHARTS.forEach(function(pair){
    const el = document.getElementById(pair[0]);
    if (!el) return;
      const cfg = pair[1];
      const esDona = cfg.type === 'doughnut';
      if (esDona) {
        // dona de distritos: referencias alrededor del anillo; el resto de las
        // donas llevan el valor sobre cada porción y la leyenda al costado.
        cfg.plugins = cfg.options && cfg.options.leyendaAlrededor
          ? [(${pluginReferencias})()]
          : [(${pluginDonas})()];
      } else if (cfg.type === 'bar' && cfg.options && cfg.options.indexAxis !== 'y') {
        cfg.plugins = [(${pluginBarras})()];
      }
      new Chart(el, cfg);
  });
})();
</script>
</body>`;
  return html.replace("</body>", init);
}

/* ------------------------------------------------------------------ CSS */
const CSS = `
:root{--bg:#f4f6fa;--card:#fff;--ink:#1c2333;--muted:#6b7280;--line:#e6eaf1;--brand:#0d6efd}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
.wrap{max-width:1240px;margin:0 auto;padding:0 20px 64px}
header.hero{background:linear-gradient(135deg,#0b2a5b 0%,#0d6efd 55%,#20c997 130%);color:#fff;padding:38px 20px 44px;margin-bottom:-26px}
.hero-in{max-width:1200px;margin:0 auto}
.hero h1{margin:0 0 6px;font-size:30px;letter-spacing:-.4px}
.hero p{margin:0;opacity:.92;font-size:14px}
.badge{display:inline-block;background:rgba(255,255,255,.16);border:1px solid rgba(255,255,255,.28);padding:3px 10px;border-radius:999px;font-size:12px;margin-top:14px}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(178px,1fr));gap:12px;margin:0 0 22px;position:relative;z-index:2}
.kpi{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:13px 15px;min-width:0;box-shadow:0 1px 2px rgba(16,24,40,.04);border-top:3px solid var(--k)}
.kpi-label{font-size:10.5px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);font-weight:700}
.kpi-val{font-size:20px;font-weight:800;margin:4px 0 2px;letter-spacing:-.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.kpi-det{font-size:11.5px;color:var(--muted)}
.grid{display:grid;gap:18px}.g2{grid-template-columns:1fr 1fr}.g3{grid-template-columns:repeat(3,1fr)}
@media(max-width:900px){.g2,.g3{grid-template-columns:1fr}}
.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:18px 20px;box-shadow:0 1px 2px rgba(16,24,40,.04);margin-bottom:18px;overflow:hidden}
.card h3{margin:0 0 2px;font-size:15.5px;letter-spacing:-.2px}
.card-sub{margin:0 0 12px;color:var(--muted);font-size:12.5px}
.chart-box{position:relative;height:260px}
.chart-box.alto{height:320px}
.chart-box.dona{height:300px}
.chart-box canvas{width:100%!important;height:100%!important;display:block}
.tabla-wrap{overflow:auto;max-height:560px;border:1px solid var(--line);border-radius:12px}
table{border-collapse:collapse;width:100%;font-size:12.5px;background:#fff}
thead th{position:sticky;top:0;background:#f8fafc;text-align:left;padding:9px 10px;font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:#475569;border-bottom:1px solid var(--line);white-space:nowrap;z-index:1}
tbody td{padding:8px 10px;border-bottom:1px solid #f1f4f9;vertical-align:top}
tbody tr:hover{background:#f8fbff}
.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.heat{text-align:center;font-weight:700}
.chip{display:inline-block;padding:2px 9px;border-radius:999px;color:#fff;font-size:11px;font-weight:700;white-space:nowrap}
.t-all td:nth-child(12),.t-all th:nth-child(12){display:none}
.t-all{min-width:990px}
.t-all td,.t-all th{padding:7px 8px}
.t-all td:nth-child(1){width:58px}.t-all td:nth-child(2){width:104px}
.t-all td:nth-child(3){width:82px}.t-all td:nth-child(4){width:92px}
.t-all td:nth-child(5){width:92px}.t-all td:nth-child(6){width:84px}
.t-all td:nth-child(7){width:190px;min-width:170px}
.t-all td:nth-child(8),.t-all td:nth-child(9){width:98px}
.t-all td:nth-child(11){width:112px}
.t-datos td,.t-datos th{white-space:normal}
.t-datos td:first-child{white-space:nowrap}
.vacio{color:var(--muted);font-size:13px}
.lista-obs{margin:0;padding-left:20px;font-size:13px;color:#374151}
.lista-obs li{margin-bottom:4px}
.notas{font-size:12.5px;color:#4b5563;padding-left:20px;margin:0}
.notas li{margin-bottom:6px}
code{background:#f1f5f9;padding:1px 5px;border-radius:4px;font-size:12px}
.filtros{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;align-items:center}
.filtros input,.filtros select{padding:7px 10px;border:1px solid var(--line);border-radius:9px;font-size:13px;background:#fff;color:var(--ink)}
.filtros input[type=search]{min-width:230px}
.filtros .btn{padding:7px 13px;border-radius:9px;border:1px solid var(--brand);background:var(--brand);color:#fff;font-size:13px;font-weight:600;cursor:pointer}
.contador{font-size:12.5px;color:var(--muted);margin-left:auto}
.sep{height:1px;background:var(--line);margin:8px 0 18px}
h2.sec{font-size:13px;text-transform:uppercase;letter-spacing:.1em;color:var(--muted);margin:26px 0 12px;font-weight:800}
footer{text-align:center;color:var(--muted);font-size:12px;padding:26px 0 8px}
`;

/* ------------------------------------------------------------------- JS */
const JS = `
(function(){
  const inp=document.getElementById('q'),selD=document.getElementById('fd'),selE=document.getElementById('fe');
  const tbl=document.getElementById('tall'),cnt=document.getElementById('cnt');
  if(!tbl) return;
  const rows=Array.from(tbl.tBodies[0].rows);
  function apply(){
    const q=(inp.value||'').toLowerCase(),d=selD.value,e=selE.value;let vis=0;
    rows.forEach(tr=>{
      const ok=(!q||tr.innerText.toLowerCase().includes(q))&&(!d||tr.cells[3].innerText===d)&&(!e||tr.cells[11].innerText===e);
      tr.style.display=ok?'':'none'; if(ok) vis++;
    });
    if(cnt) cnt.textContent=vis+' de '+rows.length+' obras';
  }
  inp.addEventListener('input',apply);selD.addEventListener('change',apply);selE.addEventListener('change',apply);
  document.getElementById('csv').addEventListener('click',()=>{
    const out=Array.from(tbl.rows).map(tr=>Array.from(tr.cells).slice(0,11)
      .map(td=>'"'+td.innerText.replace(/"/g,'""')+'"').join(';')).join('\\n');
    const blob=new Blob(['\\ufeff'+out],{type:'text/csv;charset=utf-8'});
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);
    a.download='obras_zona_oeste.csv';a.click();
  });
  apply();
})();
`;
