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
import { money, mm, pct, num, categoria, CAT_LABEL, clasificar, norm } from "./metrics.js";

const CHART_SRC = new URL("./vendor/chart.umd.js", import.meta.url).href;

/* --------------------------------------------------------------- estado */
let PDFJS = null;
let estado = { obras: null, meta: null, nombre: "", distritos: [], overrides: {} };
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

    obras.forEach((o, i) => { o._id = i; });  // identidad estable para los cambios de categoría
    estado = { obras, meta, nombre: file.name, distritos: distritosElegidos(), overrides: {} };
    pintarRevision();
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

/* ------------------------------------------------------------- distritos */
// Distritos del listado y el id de su checkbox en la página.
const DISTRITOS = [
  { nombre: "Paraná", id: "dist-parana" },
  { nombre: "Nogoyá", id: "dist-nogoya" },
  { nombre: "María Grande", id: "dist-mgrande" },
];
// Bloque aparte: filas con la celda «Distrito» vacía (proyectos devueltos).
const SIN_DISTRITO = "Devueltos sin distrito";
const distritoFila = (o) =>
  (o.distrito_vacio || !String(o.distrito || "").trim()) ? SIN_DISTRITO : o.distrito;
/** Alias con el nombre que usa `metrics.js` (misma regla). */
const distritoEfectivo = distritoFila;

/** Distritos tildados en la página (los tres por defecto). */
function distritosElegidos() {
  const marcados = DISTRITOS.filter((d) => {
    const el = document.getElementById(d.id);
    return el ? el.checked : true;
  }).map((d) => d.nombre);
  const sin = document.getElementById("dist-sindistrito");
  if (sin && sin.checked) marcados.push(SIN_DISTRITO);
  // Si no queda ninguno tildado, se informa todo (no se rompe el informe).
  return marcados.length ? marcados : DISTRITOS.map((d) => d.nombre);
}

function slug(d) {
  return d.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z]/g, "");
}

/** Filas y meta acotadas a los distritos elegidos. */
function datosElegidos() {
  const elegidos = estado.distritos && estado.distritos.length ? estado.distritos : DISTRITOS.map((d) => d.nombre);
  const todos = DISTRITOS.every((d) => elegidos.includes(d.nombre));
  const conCat = (o) => {
    const c = estado.overrides && estado.overrides[o._id];
    return c ? { ...o, _cat: c } : o;
  };
  const conDist = (o) => ({ ...conCat(o), distrito: distritoFila(o) });
  const obras = (todos ? estado.obras : estado.obras.filter((o) => elegidos.includes(distritoFila(o))))
    .map(conDist);
  const meta = { ...estado.meta };
  if (!todos) {
    meta.distritos = elegidos;
    meta.cantidad_expedientes = new Set(obras.map((o) => o.expte).filter(Boolean)).size;
  } else {
    delete meta.distritos;
    meta.cantidad_expedientes = new Set(obras.map((o) => o.expte).filter(Boolean)).size;
  }
  return { obras, meta, elegidos };
}

/** Sincroniza el checkbox «Los tres juntos» con los tres distritos. */
function sincronizarDistritos() {
  const cajas = DISTRITOS.map((d) => document.getElementById(d.id));
  const sin = document.getElementById("dist-sindistrito");
  if (sin) cajas.push(sin);
  const todos = document.getElementById("dist-todos");
  const alguno = cajas.some((c) => c && c.checked);
  if (!alguno) cajas.forEach((c) => { if (c) c.checked = true; });
  if (todos) {
    todos.checked = DISTRITOS.every((d) => {
      const c = document.getElementById(d.id);
      return c && c.checked;
    });
  }
  estado.distritos = distritosElegidos();
  if (estado.obras) {
    // la revisión también se acota: al elegir un distrito sólo se ven sus dudas
    pintarRevision(false);
    pintarResumen(estado.obras, estado.meta, estado.nombre);
    // si la revisión quedó visible, volver a la zona de carga para no perderla
    const rev = $("revision");
    // se desplaza a la revisión dejando la barra fija a la vista
    if (rev && !rev.hidden) {
      const y = rev.getBoundingClientRect().top + window.scrollY - 76;
      window.scrollTo({ top: y, behavior: "smooth" });
    }
  }
}

/* -------------------------------------------------------------- resumen */
function pintarResumen(obras, meta, nombre) {
  const sel = datosElegidos();
  obras = sel.obras;
  meta = sel.meta;
  const totOf = obras.reduce((a, o) => a + (o.monto_oficial || 0), 0);
  const totAdj = obras.reduce((a, o) => a + (o.monto_adjudicado || 0), 0);
  const conAdj = obras.filter((o) => o.monto_oficial && o.monto_adjudicado !== null).length;
  const dist = {};
  obras.forEach((o) => { const k = distritoFila(o); dist[k] = (dist[k] || 0) + 1; });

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
    <p class="dist-linea">${(() => {
      const c = {};
      obras.forEach((o) => { const k = categoria(o, o._cat); c[k] = (c[k] || 0) + 1; });
      return Object.entries(c).sort((a, b) => b[1] - a[1])
        .map(([k, v]) => `<span class="pill pill-cat">${CAT_LABEL[k] || k}: <strong>${v}</strong></span>`).join(" ");
    })()}</p>
    <p class="archivo">Archivo procesado: <strong>${nombre}</strong> · lectura local, sin subir datos.
      ${sel.elegidos.length < DISTRITOS.length
        ? `· Incluye: <strong>${sel.elegidos.join(", ")}</strong>` : ""}</p>`;
  $("resultado").hidden = false;
  // la barra de controles ya es fija (sticky): se muestra desde el principio
  const barra = document.getElementById("barra-fija");
  if (barra) barra.scrollIntoView({ behavior: "smooth", block: "start" });
}

/* ------------------------------------------- revisión de la clasificación */
/** Filas donde la planilla no alcanza para decidir la categoría, del distrito
 *  (o distritos) elegido: al elegir un distrito sólo se revisan sus obras. */
function pintarRevision(enfocar) {
  const caja = $("revision");
  if (!caja || !estado.obras) return;
  const elegidos = (estado.distritos && estado.distritos.length)
    ? estado.distritos : DISTRITOS.map((d) => d.nombre);
  const todos = DISTRITOS.every((d) => elegidos.includes(d.nombre));
  const obrasRev = todos ? estado.obras
    : estado.obras.filter((o) => elegidos.includes(distritoFila(o)));
  const dudas = clasificar(obrasRev, estado.overrides);
  if (!dudas.length) {
    caja.hidden = true;
    caja.innerHTML = "";
    return;
  }
  const opciones = (d) => d.opciones.map((o) => `
      <option value="${o}"${(estado.overrides[d.id] || d.opciones[0]) === o ? " selected" : ""}>${CAT_LABEL[o] || o}</option>`).join("");
  caja.innerHTML = `
    <div class="rev-cab">
      <div>
        <h3>Revisá estas ${dudas.length} ${dudas.length === 1 ? "obra" : "obras"}${todos ? "" : ` de ${elegidos.join(" · ")}`}</h3>
        <p>En estas filas la planilla no alcanza para decidir el tipo de obra. Dejá el criterio
        propuesto o elegí otro: el informe se arma con lo que quede acá.
        ${todos ? "" : "Sólo se listan las obras de los distritos elegidos; si cambiás la selección, la lista se actualiza."}</p>
      </div>
      <button class="btn btn-ghost" id="btn-revision">${dudas.length > 1 ? "Ocultar" : "Ocultar"}</button>
    </div>
    <div class="rev-lista">
      ${dudas.map((d) => `
        <article class="rev-item" id="rev-${d.id}">
          <header>
            <span class="rev-letra">${d.letra}</span>
            <span class="rev-cod">${d.codigo || "—"}</span>
            <span class="rev-expte">${d.expte || "s/expte"} · ${d.distrito || "s/distrito"}</span>
          </header>
          <p class="rev-sol"><strong>Solicitado por:</strong> ${d.solicitado_por || "—"}</p>
          <p class="rev-desc">${d.descripcion || "<em>sin descripción en el listado</em>"}</p>
          <p class="rev-motivo">${d.motivo}</p>
          <label class="rev-sel">Tipo de obra
            <select data-id="${d.id}">${opciones(d)}</select>
          </label>
        </article>`).join("")}
    </div>`;
  caja.hidden = false;
  $("btn-revision").addEventListener("click", () => {
    const lista = caja.querySelector(".rev-lista");
    lista.hidden = !lista.hidden;
    $("btn-revision").textContent = lista.hidden ? "Mostrar" : "Ocultar";
  });
  caja.querySelectorAll("select[data-id]").forEach((sel) => {
    sel.addEventListener("change", () => {
      estado.overrides[Number(sel.dataset.id)] = sel.value;
      pintarResumen(estado.obras, estado.meta, estado.nombre);
      pintarRevision();
      avisar("ok", `<strong>Obra ${sel.closest(".rev-item").querySelector(".rev-letra").textContent} clasificada como ${CAT_LABEL[sel.value] || sel.value}.</strong> El informe ya toma este cambio.`);
    });
  });
  if (enfocar !== false) caja.scrollIntoView({ behavior: "smooth", block: "start" });
}

/* --------------------------------------------------------- informe HTML */
let informeListo = null;
function abrirInformeHTML() {
  if (!estado.obras) return;
  const { obras, meta, elegidos } = datosElegidos();
  const { html } = buildInforme(obras, meta, "Informe de obras · Gerencia Zona Oeste", { chartSrc: CHART_SRC, distritos: elegidos });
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
  const { obras, meta, elegidos } = datosElegidos();
  const { html } = buildInforme(obras, meta, "Informe de obras · Gerencia Zona Oeste", { chartSrc: CHART_SRC, distritos: elegidos });
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  bajar(blob, nombreArchivo("informe_zona_oeste", elegidos, "html"));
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
    const { obras, meta, elegidos } = datosElegidos();
    const { blob, anio } = await buildDocx(obras, meta, {
      anexo: conAnexo,
      titulo: "Informe de obras",
      distritos: elegidos,
    });
    bajar(blob, nombreArchivo(`informe_zona_oeste_${anio}${conAnexo ? "" : "_sin_anexo"}`, elegidos, "docx"));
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

/* ------------------------------------------- Word: uno por cada distrito */
/** Genera y descarga un informe Word independiente por distrito. */
async function descargarInformesPorDistrito() {
  if (!estado.obras) return;
  const btn = $("btn-distritos");
  const textoOriginal = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = `<span class="spin"></span> Generando informes por distrito…`;
  try {
    const conAnexo = $("con-anexo") ? $("con-anexo").checked : true;
    // Los tres distritos del listado + los que traiga el PDF + el bloque de
    // devueltos sin distrito.
    const bloques = [...new Set([
      ...DISTRITOS.map((d) => d.nombre),
      ...distritosExtra(),
    ])];
    let n = 0;
    for (const nombre of bloques) {
      const filas = estado.obras.filter((o) => distritoFila(o) === nombre);
      if (!filas.length) continue;
      const obras = filas.map((o) => {
        const c = estado.overrides && estado.overrides[o._id];
        return { ...o, distrito: nombre, ...(c ? { _cat: c } : {}) };
      });
      const meta = {
        ...estado.meta,
        distritos: [nombre],
        cantidad_expedientes: new Set(obras.map((o) => o.expte).filter(Boolean)).size,
      };
      const { blob, anio } = await buildDocx(obras, meta, {
        anexo: conAnexo,
        distritos: [nombre],
      });
      bajar(blob, `informe_distrito_${slug(nombre)}_${anio}${conAnexo ? "" : "_sin_anexo"}.docx`);
      n++;
    }
    avisar("ok", `<strong>${n} ${n === 1 ? "informe generado" : "informes generados"}:</strong> ` +
      `${bloques.filter((d) => estado.obras.some((o) => distritoFila(o) === d)).join(" · ")}. ` +
      `Uno por distrito, más el bloque de obras devueltas sin distrito. ` +
      `Si el navegador pide permiso para descargar varios archivos, aceptalo; ` +
      `quedan en la carpeta de descargas.`);
  } catch (err) {
    console.error(err);
    avisar("error", `<strong>No se pudieron generar los informes por distrito.</strong><br>${err.message || err}`);
  } finally {
    btn.disabled = false;
    btn.innerHTML = textoOriginal;
  }
}

/** Distritos del listado que no están entre los tres fijos, más el bloque sin distrito. */
function distritosExtra() {
  const set = new Set((estado.obras || []).map(distritoFila));
  const extra = [...set].filter((d) => d !== SIN_DISTRITO &&
    !DISTRITOS.some((x) => x.nombre === d));
  if (set.has(SIN_DISTRITO)) extra.push(SIN_DISTRITO);
  return extra;
}

/** Sufijo del archivo cuando el informe es de un solo distrito. */
function nombreArchivo(base, elegidos, ext) {
  if (elegidos.length === 1) {
    const d = slug(elegidos[0]);
    return `${base}_${d}.${ext}`;
  }
  return `${base}.${ext}`;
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

  DISTRITOS.forEach((d) => {
    const el = $(d.id);
    if (el) el.addEventListener("change", sincronizarDistritos);
  });
  const todosChk = $("dist-todos");
  if (todosChk) todosChk.addEventListener("change", () => {
    DISTRITOS.forEach((d) => { const el = $(d.id); if (el) el.checked = todosChk.checked; });
    sincronizarDistritos();
  });
  estado.distritos = distritosElegidos();

  $("btn-html").addEventListener("click", abrirInformeHTML);
  $("btn-bajar-html").addEventListener("click", descargarHTML);
  $("btn-docx").addEventListener("click", descargarDocx);
  if ($("btn-distritos")) $("btn-distritos").addEventListener("click", descargarInformesPorDistrito);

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
