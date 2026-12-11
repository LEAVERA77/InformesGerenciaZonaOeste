#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
app.py · Informes Gerencia Zona Oeste (versión web)

Aplicación web mínima (Flask) para cargar el PDF del listado de obras y
generar el informe sin usar la terminal:

    · POST /generar     recibe el PDF, extrae los datos y arma el informe
    · GET  /informe     devuelve el último informe HTML generado
    · GET  /descargar   descarga el informe (html / docx) o los datos (csv / json)
    · GET  /            página para subir el archivo

Uso:
    pip install -r requirements.txt
    python app.py                  # http://127.0.0.1:5000
    PORT=8000 python app.py

Variables de entorno:
    HOST   (default 0.0.0.0)
    PORT   (default 5000)
    DEBUG  (default 0)
"""

from __future__ import annotations

import os
import re
import sys
import tempfile
import traceback
import unicodedata
from datetime import datetime
from pathlib import Path

from flask import (Flask, jsonify, redirect, render_template, request,
                   send_file, send_from_directory, url_for)

BASE = Path(__file__).resolve().parent
sys.path.insert(0, str(BASE))
sys.path.insert(0, str(BASE / "extractor"))

import parse_pdf  # noqa: E402
import generar_informe  # noqa: E402
import exportar_docx  # noqa: E402
import informes_distrito  # noqa: E402

DATA_DIR = BASE / "datos"
OUT_DIR = BASE / "informes"
UPLOAD_DIR = DATA_DIR / "origen"
LAST = OUT_DIR / "informe_zona_oeste.html"
LAST_DOCX = OUT_DIR / "informe_zona_oeste.docx"
DIST_DIR = OUT_DIR / "distritos"

for d in (DATA_DIR, OUT_DIR, UPLOAD_DIR, DIST_DIR):
    d.mkdir(parents=True, exist_ok=True)

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = int(os.environ.get("MAX_MB", "40")) * 1024 * 1024

ESTADOS_VALIDOS = {"FINALIZADA", "EN EJECUCION", "DEVUELTO", "SIN ADJUDICAR",
                   "ADJUDICADA", "EN PROCESO", "DESIERTO", "FRUSTRADO"}


def slug(s: str) -> str:
    s = unicodedata.normalize("NFKD", s)
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = re.sub(r"[^A-Za-z0-9._-]+", "_", s).strip("_")
    return s or "listado"


DISTRITOS = ["Paraná", "Nogoyá", "María Grande"]


def filtrar_distritos(records: list[dict], distritos: list[str] | None) -> tuple[list[dict], list[str]]:
    """Acota las obras a los distritos elegidos (si no se elige ninguno, van todos).

    «Devueltos sin distrito» es el bloque de filas con la celda de distrito
    vacía en el listado: no se le asigna a ningún distrito.
    """
    sin = informes_distrito.SIN_DISTRITO
    pedidos = [d for d in (distritos or []) if d]
    if not pedidos:
        return records, []
    elegidos = [d for d in DISTRITOS if d in pedidos] + ([sin] if sin in pedidos else [])
    if not elegidos or all(d in elegidos for d in DISTRITOS) and sin in elegidos:
        return records, []
    return [r for r in records if informes_distrito.clave(r) in elegidos], elegidos


def procesar(pdf_path: Path, titulo: str | None = None, anexo: bool = True,
             distritos: list[str] | None = None) -> dict:
    """Extrae el PDF y genera el informe. Devuelve un resumen para la UI."""
    try:
        records, meta = parse_pdf.parse(str(pdf_path))
    except Exception as exc:  # noqa: BLE001
        raise ValueError(
            "No se pudo leer el PDF. Verificá que el archivo no esté dañado ni "
            "protegido con contraseña."
        ) from exc
    if not records:
        raise ValueError(
            "No se pudo reconocer ninguna obra en el PDF. Verificá que sea el "
            "listado de obras (tabla con las columnas Expte, Distrito, Estado, "
            "Monto Oficial y Monto Adjudicado)."
        )

    # Guardamos los datos extraídos junto al resto (csv + json)
    parse_pdf.write_csv(records, str(DATA_DIR / "obras.csv"))
    parse_pdf.write_json(records, str(DATA_DIR / "obras.json"), meta)

    # Si se eligieron distritos sueltos, el informe y el Word se acotan a ellos.
    records, elegidos = filtrar_distritos(records, distritos)
    if not records:
        raise ValueError("No hay obras en los distritos seleccionados.")
    if len(elegidos) == 1:
        titulo = titulo or f"Informe de obras · Distrito {elegidos[0]}"

    # Un informe por distrito, siempre (Word + HTML), en informes/distritos/.
    por_distrito = []
    for d in informes_distrito.distritos_de(records):
        sub = informes_distrito.filtrar(records, d)
        if not sub:
            continue
        base = DIST_DIR / f"informe_distrito_{informes_distrito.sufijo_archivo(d)}"
        base.with_suffix(".html").write_text(
            informes_distrito.build_html(sub, meta, d), encoding="utf-8")
        try:
            base.with_suffix(".docx").write_bytes(
                informes_distrito.generar_docx(sub, meta, d, anexo=anexo).getvalue())
        except Exception:  # noqa: BLE001
            app.logger.error("No se pudo generar el DOCX de %s\n%s", d, traceback.format_exc())
        por_distrito.append({"distrito": d, "n": len(sub), "html": base.name + ".html",
                             "docx": base.name + ".docx"})

    # El informe siempre se escribe en el mismo archivo (el "último informe")
    html = generar_informe.build_html(
        records, meta, titulo or f"Gerencia Zona Oeste · {pdf_path.stem}")
    LAST.write_text(html, encoding="utf-8")
    nombre = LAST.name

    # Informe en Word (A4, encabezado con el año y numeración de página).
    # Si falla, el informe HTML sigue disponible.
    docx_ok = True
    try:
        buf = exportar_docx.generar(records, meta, anexo=anexo)
        LAST_DOCX.write_bytes(buf.getvalue())
    except Exception:  # noqa: BLE001
        docx_ok = False
        app.logger.error("No se pudo generar el DOCX\n%s", traceback.format_exc())

    m = generar_informe.metrics(records)
    resumen = {
        "archivo": pdf_path.name,
        "anexo": anexo,
        "distritos": elegidos or DISTRITOS,
        "por_distrito": por_distrito,
        "informe": nombre,
        "docx": LAST_DOCX.name if docx_ok else None,
        "anio": exportar_docx.detectar_anio(records, meta),
        "generado": datetime.now().strftime("%d/%m/%Y %H:%M"),
        "subobras": m["n"],
        "expedientes": m["n_expedientes"],
        "localidades": m["n_localidades"],
        "monto_oficial": m["tot_of"],
        "monto_adjudicado": m["tot_adj"],
        "ahorro": m["dif_total"],
        "ahorro_pct": m["dif_pct"],
        "ahorro_medio": m["ahorro_medio"],
        "con_adjudicacion": m["n_con_adj"],
        "finalizadas": m["n_finalizadas"],
        "en_ejecucion": m["n_ejecucion"],
        "devueltas": m["n_devueltas"],
        "sin_adjudicar": m["n_sin_adj"],
        "por_distrito": [
            {"distrito": k, "n": v["n"],
             "pct": (v["n"] / m["n"] * 100) if m["n"] else 0,
             "oficial": v["of"]}
            for k, v in sorted(m["por_distrito"].items(), key=lambda kv: -kv[1]["n"])
        ],
    }
    return resumen


# ---------------------------------------------------------------------------
# Vistas
# ---------------------------------------------------------------------------
@app.get("/")
def home():
    ultimo = None
    if LAST.exists():
        ultimo = {
            "fecha": datetime.fromtimestamp(LAST.stat().st_mtime).strftime("%d/%m/%Y %H:%M"),
            "tam": f"{LAST.stat().st_size / 1024:.0f} KB",
            "docx": LAST_DOCX.exists(),
        }
    return render_template("index.html", ultimo=ultimo, max_mb=app.config["MAX_CONTENT_LENGTH"] // 1024 // 1024)


@app.post("/generar")
def generar():
    """AJAX: recibe el PDF y devuelve JSON con el resumen."""
    f = request.files.get("pdf")
    if not f or not f.filename:
        return jsonify(error="No se recibió ningún archivo."), 400
    if not f.filename.lower().endswith(".pdf"):
        return jsonify(error="El archivo debe ser un PDF."), 400

    tmp = Path(tempfile.mkdtemp(prefix="obras_")) / (slug(Path(f.filename).stem) + ".pdf")
    f.save(tmp)
    try:
        anexo = (request.form.get("anexo") or "1") not in ("0", "false", "no", "")
        distritos = request.form.getlist("distrito") or None
        resumen = procesar(tmp, titulo=request.form.get("titulo") or None, anexo=anexo,
                           distritos=distritos)
    except Exception as exc:  # noqa: BLE001
        app.logger.error("Error procesando %s\n%s", f.filename, traceback.format_exc())
        return jsonify(error=str(exc) or "Error inesperado al procesar el PDF."), 500
    finally:
        tmp.unlink(missing_ok=True)

    # Copia del PDF usado, para que el repo/pipeline quede reproducible
    try:
        f.stream.seek(0)
        f.save(UPLOAD_DIR / Path(f.filename).name)
    except Exception:  # noqa: BLE001
        pass

    return jsonify(ok=True, **resumen)


@app.get("/informe")
def informe():
    """Devuelve el informe generado (HTML autocontenido)."""
    if not LAST.exists():
        return redirect(url_for("home"))
    return send_file(LAST, mimetype="text/html")


@app.get("/descargar/<tipo>")
def descargar(tipo: str):
    if tipo == "pdf":
        pdfs = sorted(UPLOAD_DIR.glob("*.pdf"), key=lambda p: p.stat().st_mtime, reverse=True)
        if not pdfs:
            return "No hay PDF cargado.", 404
        return send_file(pdfs[0], as_attachment=True, download_name=pdfs[0].name)
    if tipo in ("csv", "json"):
        p = DATA_DIR / f"obras.{tipo}"
        if not p.exists():
            return "Todavía no se generaron datos.", 404
        return send_file(p, as_attachment=True, download_name=f"obras_zona_oeste.{tipo}")
    if tipo in ("docx", "word"):
        if not LAST_DOCX.exists():
            # se genera al vuelo a partir de los datos ya extraídos
            p = DATA_DIR / "obras.json"
            if not p.exists():
                return "Todavía no se generó ningún informe.", 404
            import json as _json
            data = _json.loads(p.read_text(encoding="utf-8"))
            anexo = request.args.get("anexo", "1") not in ("0", "false", "no", "")
            buf = exportar_docx.generar(data["obras"], data.get("meta", {}), anexo=anexo)
            LAST_DOCX.write_bytes(buf.getvalue())
        return send_file(
            LAST_DOCX,
            mimetype="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            as_attachment=True,
            download_name=f"ENERSA_Zona_Oeste_{datetime.now():%Y%m%d}.docx")

    if tipo == "informe":
        if not LAST.exists():
            return "Todavía no se generó ningún informe.", 404
        return send_file(LAST, as_attachment=True,
                         download_name=f"informe_zona_oeste_{datetime.now():%Y%m%d}.html")
    return "Tipo no soportado.", 404


@app.get("/distrito/<nombre>/<tipo>")
def descargar_distrito(nombre: str, tipo: str):
    """Descarga el informe (html / docx) de un distrito."""
    base = DIST_DIR / f"informe_distrito_{informes_distrito.sufijo_archivo(nombre)}"
    p = base.with_suffix("." + tipo)
    if tipo not in ("html", "docx") or not p.exists():
        return "No hay informe de ese distrito.", 404
    if tipo == "docx":
        return send_file(
            p, as_attachment=True,
            mimetype="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            download_name=p.name)
    return send_file(p, mimetype="text/html", as_attachment=True, download_name=p.name)


@app.get("/ejemplo")
def ejemplo():
    """Genera el informe con el PDF que ya está en datos/origen (si existe)."""
    pdfs = sorted(UPLOAD_DIR.glob("*.pdf"))
    if not pdfs:
        return jsonify(error="No hay ningún PDF de ejemplo en datos/origen/."), 404
    return jsonify(ok=True, **procesar(pdfs[0]))


@app.errorhandler(413)
def too_large(_e):
    mb = app.config["MAX_CONTENT_LENGTH"] // 1024 // 1024
    if request.path.startswith("/generar"):
        return jsonify(error=f"El archivo supera el máximo permitido ({mb} MB)."), 413
    return f"Archivo demasiado grande (máx. {mb} MB).", 413


@app.get("/salud")
def salud():
    return jsonify(ok=True, version="1.1", informe=LAST.exists(), docx=LAST_DOCX.exists())


if __name__ == "__main__":
    host = os.environ.get("HOST", "0.0.0.0")
    port = int(os.environ.get("PORT", "5000"))
    debug = os.environ.get("DEBUG", "0") == "1"
    print(f"Informes Zona Oeste · http://{host}:{port}")
    app.run(host=host, port=port, debug=debug)
