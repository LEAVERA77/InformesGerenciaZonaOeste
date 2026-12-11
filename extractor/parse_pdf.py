#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
parse_pdf.py  ·  Extractora de datos de obras (Gerencia Zona Oeste - ENERSA)

Convierte el PDF tabular "Obras Gerencia Zona Oeste <año>.pdf" en datos
estructurados (CSV + JSON) listos para el generador de informes.

¿Por qué no se usa una extracción de texto simple?
  El PDF es una tabla ancha donde una CELDA COMBINADA (N° de Expte, N° de
  Concurso, RQM, OC, Fecha de carga) abarca varias sub-obras, y cada sub-obra
  tiene su propio N° de Proyecto, descripción, montos, contratista y fechas.
  Por eso se trabaja por coordenadas: cada fila de la tabla se ancla en la
  columna "Codigo" (formato 25P16M04 / MMTO / 25I08001) y las celdas
  combinadas se propagan a todas las filas de su grupo.

Uso:
    python extractor/parse_pdf.py "Obras Gerencia Zona Oeste 2026.pdf" -o datos

Salidas:
    datos/obras.csv    una fila por sub-obra, UTF-8 con BOM, separador ';'
    datos/obras.json   misma información + metadatos de la extracción
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import re
import sys
import unicodedata
from datetime import datetime
from typing import Any

try:
    import pymupdf  # PyMuPDF >= 1.24
except ImportError:  # pragma: no cover
    import fitz as pymupdf  # type: ignore

# ---------------------------------------------------------------------------
# Límites de columna del PDF (en puntos, medidos sobre el archivo original)
# ---------------------------------------------------------------------------
COLS: list[tuple[str, float, float]] = [
    ("expte",          0.0,   61.5),
    ("concurso",      61.5,   73.0),
    ("rqm",           73.0,   82.0),
    ("compras",       82.0,  105.0),
    ("oc",           105.0,  128.5),
    ("fecha_carga",  128.5,  141.8),
    ("distrito",     141.8,  154.0),
    ("codigo",       154.0,  164.0),
    ("estado",       164.0,  176.5),
    ("solicitado",   176.5,  208.3),
    ("direccion",    208.3,  366.5),
    ("nproy",        366.5,  381.2),
    ("descripcion",  381.2,  626.0),
    ("apertura",     626.0,  640.8),
    ("monto_oficial", 640.8, 653.0),
    ("contratista",  653.0,  697.8),
    ("monto_adjudicado", 697.8, 713.2),
    ("fecha_inicio", 713.2,  724.5),
    ("fecha_fin",    724.5,  736.7),
    ("fecha_recep",  736.7,  746.3),
    ("factura",      746.3,  900.0),
]

# Celdas combinadas: se completan una vez por grupo y se propagan hacia abajo
SPAN_COLS = {"expte", "concurso", "rqm", "compras", "oc", "fecha_carga"}


RE_EXPTE = re.compile(r"^\d{3}-\d{2}$")
RE_CODIGO = re.compile(r"^(?:\d{2}[A-Z]\d{2}[A-Z]\d{2}|\d{2}[A-Z]\d{5}|MMTO)$", re.I)
RE_DATE = re.compile(r"^(\d{1,2})/(\d{1,2})/(\d{4})$")
RE_MONEY = re.compile(r"^\d{1,3}(?:\.\d{3})*,\d{2}$")


# ---------------------------------------------------------------------------
# Utilidades
# ---------------------------------------------------------------------------
def col_for_x(x0: float) -> str:
    for name, a, b in COLS:
        if a <= x0 < b:
            return name
    return "otro"


def money(v: str) -> float | None:
    v = v.replace("$", "").replace(" ", "").strip()
    return float(v.replace(".", "").replace(",", ".")) if RE_MONEY.match(v) else None


def to_date_iso(v: str) -> str | None:
    m = RE_DATE.match(v.strip())
    if not m:
        return None
    d, mo, y = (int(x) for x in m.groups())
    try:
        return datetime(y, mo, d).strftime("%Y-%m-%d")
    except ValueError:
        return None


def norm_key(s: str) -> str:
    s = unicodedata.normalize("NFKD", s)
    return "".join(c for c in s if not unicodedata.combining(c)).upper().strip()


# Caracteres de uso privado que inyecta el generador del PDF (no son datos)
RE_JUNK = re.compile(r"[\ue000-\uf8ff\u200b-\u200f\x00-\x08]")


def strip_junk(s: str) -> str:
    return RE_JUNK.sub("", s).strip()


def join_words(ws: list[dict[str, Any]]) -> str:
    ws = sorted(ws, key=lambda w: (round(w["y0"], 1), w["x0"]))
    out = strip_junk(" ".join(w["text"] for w in ws))
    return re.sub(r"\s+", " ", out).strip()


def join_lines(ws: list[dict[str, Any]]) -> str:
    """Une palabras respetando los saltos de línea originales (descripciones)."""
    lines: dict[float, list[dict]] = {}
    for w in ws:
        lines.setdefault(round(w["y0"], 1), []).append(w)
    return re.sub(r"\s+", " ", " ".join(join_words(lines[k]) for k in sorted(lines))).strip()


# ---------------------------------------------------------------------------
# 1) PDF -> palabras con coordenadas
# ---------------------------------------------------------------------------
def read_words(pdf_path: str) -> tuple[list[dict[str, Any]], int]:
    doc = pymupdf.open(pdf_path)
    words: list[dict[str, Any]] = []
    for pno, page in enumerate(doc):
        for x0, y0, x1, y1, txt, *_ in page.get_text("words"):
            # En la página 1 la franja superior contiene los títulos de columna
            if pno == 0 and y1 < 61.6:
                continue
            txt = txt.strip()
            # Glifo de control del generador del PDF (no es dato)
            if not txt or all(ch in "\ue000\ue001\ue002\ue003\ue004\ue005" for ch in txt):
                continue
            words.append({"page": pno, "x0": x0, "y0": y0, "x1": x1, "y1": y1,
                          "text": txt, "c": col_for_x(x0)})
    return words, len(doc)


# ---------------------------------------------------------------------------
# 2) Palabras -> filas (una por sub-obra)
# ---------------------------------------------------------------------------
def split_rows(words: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Cada fila se ancla en un Código de la columna 'Codigo'."""
    words = sorted(words, key=lambda w: (w["page"], round(w["y0"], 2), w["x0"]))

    anchors = [w for w in words if w["c"] == "codigo" and RE_CODIGO.match(w["text"])]
    rows: list[dict[str, Any]] = []

    for n, a in enumerate(anchors):
        rows.append({"page": a["page"], "y0": a["y0"], "words": [], "anchor": a})

    # Reparto: cada palabra va a la fila ancla más cercana por encima dentro de
    # la misma página (o a la primera fila si está antes del primer ancla).
    by_page: dict[int, list[dict]] = {}
    for r in rows:
        by_page.setdefault(r["page"], []).append(r)

    for pno, prow in by_page.items():
        prow.sort(key=lambda r: r["y0"])
        for w in words:
            if w["page"] != pno:
                continue
            target = None
            for r in prow:
                if w["y0"] >= r["y0"] - 1.0:
                    target = r
                else:
                    break
            if target is None:
                target = prow[0] if (pno == 0) else None
                if target is None:
                    continue
            target["words"].append(w)

    # Palabras al tope de una página (continuación de la última fila anterior)
    if len(by_page) > 1:
        pages = sorted(by_page)
        for i in range(1, len(pages)):
            p, prev = pages[i], pages[i - 1]
            first = by_page[p][0]
            spillover = [w for w in first["words"] if w["y0"] < first["y0"] - 1.0]
            if spillover and prev > 0:
                first["words"] = [w for w in first["words"] if w not in spillover]
                by_page[prev][-1]["words"].extend(spillover)

    rows.sort(key=lambda r: (r["page"], r["y0"]))
    return rows


# ---------------------------------------------------------------------------
# 3) Fila -> campos
# ---------------------------------------------------------------------------
def group_cells(r: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
    """Devuelve (celdas_combinadas, celdas_propias_de_la_fila)."""
    a = r["anchor"]
    span: dict[str, list[dict]] = {c: [] for c in SPAN_COLS}
    own: dict[str, list[dict]] = {}
    for w in r["words"]:
        if w["c"] in SPAN_COLS:
            span[w["c"]].append(w)
        else:
            own.setdefault(w["c"], []).append(w)
    return span, own


def is_empty(v: Any) -> bool:
    return v in (None, "", 0, "-")


def propagate(rows: list[dict[str, Any]]) -> None:
    """Propaga las celdas combinadas (expte, concurso, ...) hacia las filas
    siguientes hasta que aparece un nuevo valor, o hasta que cambia la
    geometría de la celda (nuevo grupo con expte explícito)."""
    last: dict[str, Any] = {}
    for r in rows:
        span = r["_span"]
        r["_span_out"] = {}
        if span.get("expte"):
            # El expte se repite en cada fila del grupo; un valor distinto
            # arranca un grupo nuevo y limpia las demás celdas combinadas.
            if span["expte"] != last.get("expte"):
                last = {}
        elif last.get("expte"):
            # Fila de continuación: el expte viene vacío, se hereda
            span["expte"] = last["expte"]
        # Distrito: atributo de grupo, se completa hacia abajo. Ojo: la celda
        # vacía en una fila con código y estado propios es un dato, no una celda
        # combinada: el listado la deja en blanco cuando el proyecto se devolvió.
        # La celda de distrito se lee de las palabras propias de la fila; si
        # quedó en blanco y el estado es DEVUELTO, ese blanco es el dato.
        propio = join_words(r["_own"].get("distrito", [])).strip()
        estado_propio = (span.get("estado") or "").strip() or join_words(r["_own"].get("estado", [])).strip()
        devuelto = norm_key(estado_propio).startswith("DEVUELT")
        if devuelto and not propio:
            span["_distrito"] = ""
            r["_distrito_vacio"] = True
        elif span.get("_distrito"):
            last["distrito"] = span["_distrito"]
        elif last.get("distrito"):
            span["_distrito"] = last["distrito"]
        for c in SPAN_COLS:
            v = span.get(c)
            if not is_empty(v):
                last[c] = v
            r["_span_out"][c] = last.get(c)
        r["_span_out"]["expte"] = span.get("expte") or last.get("expte")
        if r.get("_distrito_vacio"):
            r["_span_out"]["_distrito"] = ""
        else:
            r["_span_out"]["_distrito"] = span.get("_distrito") or last.get("distrito")
        # Reinicio en cambio de página + nuevo expte ya manejado arriba


def build_record(r: dict[str, Any]) -> dict[str, Any]:
    own = r["_own"]
    span = r["_span_out"]

    def txt(col: str) -> str:
        return join_words(own.get(col, []))

    def txt_lines(col: str) -> str:
        return join_lines(own.get(col, []))

    def first_money(col: str) -> float | None:
        for w in sorted(own.get(col, []), key=lambda w: w["y0"]):
            m = money(w["text"])
            if m is not None:
                return m
        return None

    def first_date(col: str) -> str | None:
        for w in sorted(own.get(col, []), key=lambda w: w["y0"]):
            d = to_date_iso(w["text"])
            if d:
                return d
        return None

    distrito = re.sub(r"\s+", " ", txt("distrito") or span.get("_distrito") or "").strip(" -")
    codigo = txt("codigo").upper()
    estado = re.sub(r"\s+", " ", txt("estado")).strip(" -")

    # Descripción: el N° de proyecto viene pegado al inicio del texto
    nproy = txt("nproy").strip()
    desc_words = own.get("descripcion", [])
    desc = txt_lines("descripcion")
    if desc and nproy and desc.startswith(nproy):
        desc = desc[len(nproy):].strip()
    elif desc:
        desc = re.sub(r"^\d{4,6}[A-Z]?\s+", "", desc)
        if not nproy:
            m = re.match(r"^(\d{4,6}[A-Z]?)\b", txt_lines("descripcion"))
            nproy = m.group(1) if m else ""

    oficial = first_money("monto_oficial")
    adjudicado = first_money("monto_adjudicado")

    rec = {
        "expte": span.get("expte") or "",
        "concurso": span.get("concurso") or "",
        "rqm": span.get("rqm") or "",
        "concurso_compras": span.get("compras") or "",
        "oc": span.get("oc") or "",
        "fecha_carga": span.get("fecha_carga") or None,
        "distrito": distrito,
        "distrito_vacio": bool(r.get("_distrito_vacio")),
        "codigo": codigo,
        "tipo": "Mantenimiento" if codigo.startswith(("MMTO", "MM")) else "Obra mandatoria",
        "estado": estado,
        "solicitado_por": txt("solicitado"),
        "direccion": txt("direccion"),
        "nproy": nproy,
        "descripcion": desc,
        "apertura": first_date("apertura"),
        "monto_oficial": oficial,
        "contratista": txt("contratista"),
        "monto_adjudicado": adjudicado,
        "fecha_inicio": first_date("fecha_inicio"),
        "fecha_fin": first_date("fecha_fin"),
        "fecha_recepcion": first_date("fecha_recep"),
        "factura": txt("factura"),
    }
    rec.update(derived(rec))
    return rec


def derived(r: dict[str, Any]) -> dict[str, Any]:
    of, adj = r["monto_oficial"], r["monto_adjudicado"]
    dif = pct = None
    if of and adj is not None:
        dif = round(of - adj, 2)
        pct = round((of - adj) / of * 100, 2) if of else None

    plazo = None
    if r["fecha_inicio"] and r["fecha_fin"]:
        try:
            plazo = (datetime.fromisoformat(r["fecha_fin"])
                     - datetime.fromisoformat(r["fecha_inicio"])).days
        except ValueError:
            pass

    return {
        "diferencia": dif,
        "ahorro_pct": pct,
        "plazo_dias": plazo,
        "mes_carga": (r["fecha_carga"] or "")[:7] or None,
        "anio_carga": (r["fecha_carga"] or "")[:4] or None,
    }



# ---------------------------------------------------------------------------
# 4) Normalizaciones finales
# ---------------------------------------------------------------------------
CANON_CONTRATISTAS = {
    "NORVIAL S.A.": "NORVIAL ARG S.A.",
    "NORVIAL ARG SA": "NORVIAL ARG S.A.",
    "ELECTRO RAM SA": "ELECTRO RAM",
    "ALEJANDRO MONTAÑEZ": "MONTAÑEZ ALEJANDRO",
}

RE_OBS = re.compile(
    r"^(SE |NO SE |SE ADJUDICA POR|SE DEVUELVE|SE CIERRA|SE SOLICITA|NO SE PUEDE)",
    re.I,
)
def normalize(records: list[dict[str, Any]]) -> list[dict[str, Any]]:
    for r in records:
        e = norm_key(r["estado"])
        if e.startswith("FINALIZ"):
            r["estado"] = "FINALIZADA"
        elif e.startswith(("DEVUELT", "SE DEVUELVE")):
            r["estado"] = "DEVUELTO"
        elif e.startswith("SIN ADJUD"):
            r["estado"] = "SIN ADJUDICAR"
        elif e.startswith("EN EJEC"):
            r["estado"] = "EN EJECUCION"
        elif e.startswith("ADJUDIC"):
            r["estado"] = "ADJUDICADA"
        elif e:
            r["estado"] = e
        r["distrito"] = re.sub(r"\s+", " ", r["distrito"]).strip()
        # Distritos observados en el listado
        d = norm_key(r["distrito"])
        if d.startswith("MARIA GRANDE"):
            r["distrito"] = "María Grande"
        elif d.startswith("PARANA"):
            r["distrito"] = "Paraná"
        elif d.startswith("NOGOYA"):
            r["distrito"] = "Nogoyá"
        elif d.startswith("VICTORIA"):
            r["distrito"] = "Victoria"

        # Contratista: a veces la celda contiene una observación del concurso
        # en lugar del adjudicatario.
        c = re.sub(r"\s+", " ", r["contratista"]).strip()
        r["observacion"] = ""
        if RE_OBS.match(c) and not r["monto_adjudicado"]:
            r["observacion"] = c
            c = ""
        r["contratista"] = CANON_CONTRATISTAS.get(c.upper(), c)
    return records


FIELDS = [
    "expte", "concurso", "rqm", "concurso_compras", "oc", "fecha_carga",
    "distrito", "distrito_vacio", "codigo", "tipo", "estado", "solicitado_por", "direccion",
    "nproy", "descripcion", "apertura", "monto_oficial", "contratista",
    "monto_adjudicado", "diferencia", "ahorro_pct", "fecha_inicio",
    "fecha_fin", "fecha_recepcion", "plazo_dias", "factura", "observacion",
    "mes_carga", "anio_carga",
]


# ---------------------------------------------------------------------------
# 5) Salidas
# ---------------------------------------------------------------------------
def write_csv(records: list[dict[str, Any]], path: str) -> None:
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    with open(path, "w", newline="", encoding="utf-8-sig") as fh:
        wr = csv.DictWriter(fh, fieldnames=FIELDS, delimiter=";", extrasaction="ignore")
        wr.writeheader()
        for r in records:
            row = dict(r)
            for k in ("monto_oficial", "monto_adjudicado", "diferencia", "ahorro_pct"):
                if row.get(k) is not None:
                    row[k] = f"{row[k]:.2f}".replace(".", ",")
            wr.writerow({k: row.get(k) for k in FIELDS})


def write_json(records: list[dict[str, Any]], path: str, meta: dict) -> None:
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        json.dump({"meta": meta, "obras": records}, fh, ensure_ascii=False, indent=1)


def parse(pdf_path: str) -> tuple[list[dict[str, Any]], dict]:
    words, npages = read_words(pdf_path)
    rows = split_rows(words)

    for r in rows:
        span, own = group_cells(r)
        r["_own"] = own
        r["_span"] = {}
        for c in SPAN_COLS:
            r["_span"][c] = join_words(span[c]) if span.get(c) else ""

    # Limpieza de ruido en las celdas combinadas
    for r in rows:
        s = r["_span"]
        s["expte"] = s["expte"] if RE_EXPTE.match(s["expte"]) else ""
        for c in ("concurso", "rqm", "compras", "oc"):
            s[c] = s[c] if re.match(r"^[\w\d/-]+$", s[c] or "") else ""
        s["fecha_carga"] = to_date_iso(s["fecha_carga"] or "") or ""
        s["_distrito"] = r["_own"].get("distrito") and join_words(r["_own"]["distrito"]) or ""

    propagate(rows)
    records = normalize([build_record(r) for r in rows])
    records.sort(key=lambda r: (r["expte"], r["nproy"] or ""))

    meta = {
        "archivo": os.path.basename(pdf_path),
        "paginas": npages,
        "filas_pdf": len(rows),
        "cantidad_subobras": len(records),
        "cantidad_expedientes": len({r["expte"] for r in records if r["expte"]}),
        "generado": datetime.now().strftime("%Y-%m-%d %H:%M"),
    }
    return records, meta


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Extrae las obras del PDF a CSV/JSON")
    ap.add_argument("pdf", help="PDF del listado de obras")
    ap.add_argument("-o", "--outdir", default="datos", help="carpeta de salida")
    args = ap.parse_args(argv)

    if not os.path.exists(args.pdf):
        print(f"ERROR: no existe el PDF {args.pdf}", file=sys.stderr)
        return 2

    records, meta = parse(args.pdf)
    write_csv(records, os.path.join(args.outdir, "obras.csv"))
    write_json(records, os.path.join(args.outdir, "obras.json"), meta)

    n = len(records)
    grab = lambda f: sum(1 for r in records if r[f] is not None and r[f] != "")
    print(f"Filas del PDF................: {meta['filas_pdf']}")
    print(f"Sub-obras extraídas..........: {n}")
    print(f"Expedientes (grupos).........: {meta['cantidad_expedientes']}")
    print(f"Con distrito / estado........: {grab('distrito')} / {grab('estado')}")
    print(f"Con monto oficial............: {grab('monto_oficial')}")
    print(f"Con monto adjudicado.........: {grab('monto_adjudicado')}")
    print(f"Monto oficial total..........: {sum(r['monto_oficial'] or 0 for r in records):,.2f}")
    print(f"Monto adjudicado total.......: {sum(r['monto_adjudicado'] or 0 for r in records):,.2f}")
    print(f"-> {os.path.join(args.outdir, 'obras.csv')}")
    print(f"-> {os.path.join(args.outdir, 'obras.json')}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
