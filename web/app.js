/* ==========================================================================
   app.js · Controlador de la página (GitHub Pages, sin servidor)
   --------------------------------------------------------------------------
   Todo ocurre en el navegador: se lee el PDF con pdf.js, se calculan los
   indicadores, se arma el informe HTML y se genera el Word con `docx`.
   El archivo nunca se sube a ningún servidor.
   ========================================================================== */

import { parsePdf } from "./parse.js";
import { buildInforme } from "./informe_html.js";
import { buildDocx } from "./informe_docx.js";
import { money, mm, pct, num } from "./metrics.js";

const CHART_SRC = new URL("./vendor/chart.umd.js", import.meta.url).href;

/* --------------------------------------------------------------- estado */
let PDFJS = null;
let estado = { obras: null, meta: null, nombre: "" };
const $ = (id) => document.getElementById(id);

const pasos = [
  "Leyendo el PDF…",
  "Ubicando las columnas del listado…",
  "Reconstruyendo filas y celdas combinadas…",
  "Calculando indicadores…",
];

function progreso(paso, pct) {
  const barra = $("barra");
  if (barra) barra.style.width = `${Math.max(4, Math.min(100, pct))}%`;
  const txt = $("paso");
  if (txt) txt.textContent = pasos[paso] || pasos[0];
}

function avisar(tipo, texto) {
  const box = $("aviso");
  if (!box) return;
  box.className = "aviso " + tipo;
  box.innerHTML = texto;
  box.hidden = false;
}

function ocultarAviso() { const b = $("aviso"); if (b) b.hidden = true; }

/* ------------------------------------------------------------- carga pdf */
async function cargarPdfjs() {
  if (PDFJS) return PDFJS;
  PDFJS = await import("./vendor/pdf.min.mjs");
  PDFJS.GlobalWorkerOptions.workerSrc = new URL("./vendor/pdf.worker.min.mjs", import.meta.url).href;
  return PDFJS;
}

async function procesarArchivo(file) {
  if (!file) return;
  if (!/\.pdf$/i.test(file.name)) {
    avisar("error", "<strong>Formato no válido.</strong> Seleccioná el listado de obras en PDF.");
    return;
  }
  ocultarAviso();
  $("panel-carga").classList.add("cargando");
  $("progreso").hidden = false;
  $("resultado").hidden = true;
  progreso(0, 8);

  try {
    const buf = await file.arrayBuffer();
    progreso(1, 25);
    const pdfjs = await cargarPdfjs();
    progreso(2, 42);
    // pdf.js transfiere el buffer: se pasa una copia para poder reutilizarlo
    const { obras, meta } = await parsePdf(new Uint8Array(buf.slice(0)), pdfjs, null, file.name);
    progreso(3, 78);

    if (!obras.length) throw new Error("No se encontraron obras en el PDF. Verificá que sea el listado de la Gerencia Zona Oeste.");

    estado = { obras, meta, nombre: file.name };
    progreso(4, 92);
    pintarResumen(obras, meta, file.name);
    progreso(4, 100);
    setTimeout(() => { $("progreso").hidden = true; }, 500);
  } catch (err) {
    console.error(err);
    $("progreso").hidden = true;
    avisar("error", `<strong>No se pudo procesar el PDF.</strong><br>${err.message || err}`);
  } finally {
    $("panel-carga").classList.remove("cargando");
  }
}

/* -------------------------------------------------------------- resumen */
function pintarResumen(obras, meta, nombre) {
  const totOf = obras.reduce((a, o) => a + (o.monto_oficial || 0), 0);
  const totAdj = obras.reduce((a, o) => a + (o.monto_adjudicado || 0), 0);
  const conAdj = obras.filter((o) => o.monto_oficial && o.monto_adjudicado !== null).length;
  const dist = {};
  obras.forEach((o) => { if (o.distrito) dist[o.distrito] = (dist[o.distrito] || 0) + 1; });

  $("resumen").innerHTML = `
    <div class="mini-kpis">
      <div><span>Obras</span><strong>${num(obras.length)}</strong></div>
      <div><span>Expedientes</span><strong>${num(meta.cantidad_expedientes)}</strong></div>
      <div><span>Monto oficial</span><strong>$ ${mm(totOf)}</strong></div>
      <div><span>Monto adjudicado</span><strong>$ ${mm(totAdj)}</strong></div>
      <div><span>Comparables</span><strong>${num(conAdj)}</strong></div>
      <div><span>Páginas</span><strong>${num(meta.paginas)}</strong></div>
    </div>
    <p class="dist-linea">${Object.entries(dist).sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `<span class="pill">${k}: <strong>${v}</strong> (${pct(v / obras.length * 100)})</span>`).join(" ")}</p>
    <p class="archivo">Archivo procesado: <strong>${nombre}</strong> · lectura local, sin subir datos.</p>`;
  $("resultado").hidden = false;
  $("resultado").scrollIntoView({ behavior: "smooth", block: "start" });
}

/* --------------------------------------------------------- informe HTML */
let informeListo = null;
function abrirInformeHTML() {
  if (!estado.obras) return;
  const { html } = buildInforme(estado.obras, estado.meta, "Informe de obras · Gerencia Zona Oeste", { chartSrc: CHART_SRC });
  const win = window.open("", "_blank");
  if (win) {
    win.document.open();
    win.document.write(html);
    win.document.close();
  } else {
    avisar("error", "El navegador bloqueó la ventana emergente. Permitila e intentá de nuevo.");
  }
}

function descargarHTML() {
  if (!estado.obras) return;
  const { html } = buildInforme(estado.obras, estado.meta, "Informe de obras · Gerencia Zona Oeste", { chartSrc: CHART_SRC });
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  bajar(blob, "informe_zona_oeste.html");
}

/* --------------------------------------------------------- Word (.docx) */
async function descargarDocx() {
  if (!estado.obras) return;
  const btn = $("btn-docx");
  const textoOriginal = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = `<span class="spin"></span> Generando Word…`;
  try {
    const conAnexo = $("con-anexo") ? $("con-anexo").checked : true;
    const { blob, anio } = await buildDocx(estado.obras, estado.meta, {
      anexo: conAnexo,
      titulo: "Informe de obras",
    });
    bajar(blob, `informe_zona_oeste_${anio}${conAnexo ? "" : "_sin_anexo"}.docx`);
    avisar("ok", `<strong>Informe Word generado.</strong> Revisá la carpeta de descargas del navegador.` +
      (conAnexo ? "" : " En esta versión no se incluyó el anexo."));
  } catch (err) {
    console.error(err);
    avisar("error", `<strong>No se pudo generar el Word.</strong><br>${err.message || err}`);
  } finally {
    btn.disabled = false;
    btn.innerHTML = textoOriginal;
  }
}

function bajar(blob, nombre) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/* ----------------------------------------------------------------- init */
function init() {
  const input = $("file");
  if (!input) return;

  const zona = $("drop");
  input.addEventListener("change", () => procesarArchivo(input.files[0]));

  ["dragenter", "dragover"].forEach((ev) => zona.addEventListener(ev, (e) => {
    e.preventDefault();
    zona.classList.add("sobre");
  }));
  ["dragleave", "drop"].forEach((ev) => zona.addEventListener(ev, (e) => {
    e.preventDefault();
    zona.classList.remove("sobre");
  }));
  zona.addEventListener("drop", (e) => {
    const f = e.dataTransfer?.files?.[0];
    if (f) { input.files = e.dataTransfer.files; procesarArchivo(f); }
  });
  zona.addEventListener("click", (e) => { if (e.target.tagName !== "INPUT") input.click(); });

  const btnDemo = $("btn-demo");
  if (btnDemo) btnDemo.addEventListener("click", () => {
    fetch("datos/obras.pdf")
      .then((r) => { if (!r.ok) throw new Error(r.status); return r.blob(); })
      .then((b) => procesarArchivo(new File([b], "Obras Gerencia Zona Oeste 2026.pdf", { type: "application/pdf" })))
      .catch(() => avisar("error", "No se pudo cargar el listado de ejemplo."));
  });

  $("btn-html").addEventListener("click", abrirInformeHTML);
  $("btn-bajar-html").addEventListener("click", descargarHTML);
  $("btn-docx").addEventListener("click", descargarDocx);

  // ?demo=1 ó ?demo=<url> carga un PDF de ejemplo (útil para probar)
  const demoUrl = new URLSearchParams(location.search).get("demo");
  if (demoUrl) {
    fetch(demoUrl === "1" ? "datos/obras.pdf" : demoUrl)
      .then((r) => r.blob())
      .then((b) => procesarArchivo(new File([b], "Obras Gerencia Zona Oeste.pdf", { type: "application/pdf" })))
      .catch(() => avisar("error", "No se pudo cargar el PDF de ejemplo."));
  }
}

document.addEventListener("DOMContentLoaded", init);
