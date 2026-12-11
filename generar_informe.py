#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
generar_informe.py  ·  Informe ejecutivo de obras (Gerencia Zona Oeste - ENERSA)

Toma los datos extraídos del PDF (datos/obras.json, generado por
extractor/parse_pdf.py) y produce un informe HTML autocontenido con los
gráficos e indicadores más relevantes:

  · Obras por distrito (% del total, cantidad y monto)
  · Distribución por estado (% y montos)
  · Diferencia entre Monto Oficial y Monto Adjudicado (ahorro / desvío)
  · Ahorro por distrito y por contratista
  · Ranking de contratistas por cantidad y por monto
  · Evolución mensual de las obras cargadas
  · Tipo de intervención (obra mandatoria vs. mantenimiento)
  · Plazos de ejecución (Fecha inicio → Fecha fin)
  · Top obras por monto oficial y obras con mayor desvío
  · Tabla completa de obras con filtros y exportación a CSV

El HTML es un solo archivo: no necesita internet ni librerías externas
(los gráficos se dibujan con SVG generado en el servidor).

Uso:
    python generar_informe.py                     # usa datos/obras.json
    python generar_informe.py -i datos/obras.json -o informes/informe.html
"""

from __future__ import annotations

import argparse
import json
import math
import os
import re
import statistics
import unicodedata
from collections import Counter, defaultdict
from datetime import datetime
from typing import Any, Iterable

# ---------------------------------------------------------------------------
# Paleta y helpers de formato
# ---------------------------------------------------------------------------
MESES = ["ene", "feb", "mar", "abr", "may", "jun",
         "jul", "ago", "sep", "oct", "nov", "dic"]

DISTRITO_COLOR = {"Paraná": "#0d6efd", "Nogoyá": "#c2410c", "María Grande": "#059669",
                  # filas con la celda «Distrito» vacía: proyectos devueltos
                  "Devueltos sin distrito": "#94a3b8"}

PALETTE = ["#0d6efd", "#20c997", "#fd7e14", "#6f42c1", "#dc3545",
           "#ffc107", "#17a2b8", "#e83e8c", "#6610f2", "#198754",
           "#adb5bd", "#495057"]

COLOR_ESTADO = {
    "FINALIZADA": "#198754",
    "EN EJECUCION": "#0d6efd",
    "DEVUELTO": "#fd7e14",
    "SIN ADJUDICAR": "#dc3545",
    "ADJUDICADA": "#6f42c1",
}

# --- Categorías de obra ------------------------------------------------------
# Se deducen de «Solicitado por» y «Descripción» (ver `categoria()`).
CATEGORIAS = ["Mantenimiento", "Mantenimiento · podas", "Mantenimiento · limpieza de traza",
              "Inversión", "Obra mandatoria", "Secretaría de Energía"]

# Sub-categorías del mantenimiento y categorías de distribución (para matrices).
CATEGORIAS_MANTENIMIENTO = ["Mantenimiento", "Mantenimiento · podas",
                            "Mantenimiento · limpieza de traza"]
CATEGORIAS_DISTRIBUCION = ["Inversión"] + CATEGORIAS_MANTENIMIENTO

GRUPOS = ["Mantenimiento", "Inversión", "Obra mandatoria", "Secretaría de Energía"]

GRUPO_COLOR = {
    "Mantenimiento": "#65a30d",
    "Inversión": "#0d6efd",
    "Obra mandatoria": "#6f42c1",
    "Secretaría de Energía": "#fd7e14",
}

CATEGORIA_COLOR = {
    "Inversión": "#0d6efd",
    "Mantenimiento": "#65a30d",
    "Mantenimiento · podas": "#20c997",
    "Mantenimiento · limpieza de traza": "#0f766e",
    "Obra mandatoria": "#6f42c1",
    "Secretaría de Energía": "#fd7e14",
}

CATEGORIA_DETALLE = {
    "Inversión": "Código de año (25…, 26…) pedido por la Distribución / ENERSA: obra nueva que se activa",
    "Mantenimiento": "Código MMTO: refuerzo, remodelación, reemplazo, postes, columnas, bases, fundaciones… sobre lo existente",
    "Mantenimiento · podas": "Código MMTO y en la descripción sólo poda / árboles: mantenimiento",
    "Mantenimiento · limpieza de traza": "Código MMTO y en la descripción sólo limpieza, traza o «liberar espacio»: mantenimiento",
    "Obra mandatoria": "Pedidas por un cliente y pagadas por el cliente",
    "Secretaría de Energía": "Pedidas por la Secretaría de Energía (Secretaría / SE)",
}

# Palabras de obra (las mismas para mantenimiento, inversión y mandatorias).
KW_OBRA = [
    "zanjeo", "identificacion", "reemplaz", "repintado", "remodelac", "remodelar",
    "bases", "base", "fundaciones", "fundacion", "aplomar", "mano de obra",
    "postes", "poste", "columnas", "columna", "gabinetes", "gabinete",
    "instalacion", "instalar", "cambio", "compactacion", "tendido", "construccion",
    "construir", "montaje", "refuerzo", "reforzar", "reparacion", "reparar",
    "potenciacion", "repotenciacion", "vereda", "contrapiso", "tuneleo", "tunel",
    "normalizacion", "normalizar", "acometidas", "acometida",
]
TAREA_OBRA = re.compile("|".join(k.replace(" ", r"\s+") for k in KW_OBRA))

# Podas: poda / podas / árbol / árboles.
TAREA_PODA = re.compile(r"\bpoda|arbol")
# Limpieza de traza: limpieza, traza o «liberar espacio».
TAREA_LIMPIEZA = re.compile(r"limpieza|traza|liberar\s+(el\s+)?espacio")

# «Solicitado por»: la Distribución (ENERSA, Dist., Distribución <distrito>,
# Victoria, Crespo, Paraná, Nogoyá, María Grande…).
SOL_DISTRIBUCION = re.compile(
    r"enersa|dist\.|distribucion|parana|nogoya|maria\s*grande|ma\.?\s*grande|"
    r"crespo|victoria")

# «Solicitado por»: la Secretaría de Energía.
SOL_SECRETARIA = re.compile(r"secretaria|sec\.?\s*de\s*energia|^se\b|^se-|^se\s")


def norm(s: str | None) -> str:
    """Minúsculas y sin acentos, para comparar textos del listado."""
    t = unicodedata.normalize("NFD", str(s or ""))
    t = "".join(c for c in t if unicodedata.category(c) != "Mn").lower()
    return re.sub(r"\s+", " ", t).strip()


def es_mantenimiento(r: dict) -> bool:
    """¿El código dice MMTO / MMxx (mantenimiento cargado así en la planilla)?"""
    return norm(r.get("codigo")).startswith("mm")


def es_codigo_anio(r: dict) -> bool:
    """¿El código empieza con dos dígitos (el año de la obra de concurso)?"""
    return bool(re.match(r"\d{2}", norm(r.get("codigo"))))


def categoria(r: dict) -> str:
    """Categoría de la obra según la planilla.

    1. Secretaría de Energía → «Solicitado por» pide la Secretaría.
    2. Código MMTO / MMxx     → mantenimiento; dentro de él, si la descripción no
       tiene ninguna palabra de obra y sólo habla de poda/árboles es
       «Mantenimiento · podas»; si sólo habla de limpieza / traza / «liberar
       espacio» es «Mantenimiento · limpieza de traza».
    3. Código de año (25…, 26…) → obra de concurso: inversión si la pidió la
       Distribución / ENERSA, mandatoria si la pidió un cliente.
    """
    if r.get("_cat"):
        return r["_cat"]
    cod = norm(r.get("codigo"))
    sp = norm(r.get("solicitado_por"))
    if not cod.startswith("mm") and SOL_SECRETARIA.search(sp):
        return "Secretaría de Energía"
    de = norm(r.get("descripcion"))
    obra = bool(TAREA_OBRA.search(de))
    if cod.startswith("mm"):
        if obra:
            return "Mantenimiento"
        if TAREA_PODA.search(de):
            return "Mantenimiento · podas"
        if TAREA_LIMPIEZA.search(de):
            return "Mantenimiento · limpieza de traza"
        return "Mantenimiento"
    return "Inversión" if SOL_DISTRIBUCION.search(sp) else "Obra mandatoria"


def grupo(r: dict) -> str:
    """Grupo de la dona: mantenimiento, inversión, mandatoria o Secretaría."""
    c = categoria(r)
    if c in ("Obra mandatoria", "Secretaría de Energía"):
        return c
    return "Inversión" if c == "Inversión" else "Mantenimiento"


DEVUELTAS = "Obras devueltas"
DEVUELTAS_COLOR = "#94a3b8"


def distrito_label(k: str) -> str:
    """Las filas con la celda «Distrito» vacía son obras devueltas: no son un distrito."""
    return DEVUELTAS if k == "Devueltos sin distrito" else k


def es_devuelto(k: str) -> bool:
    return k == "Devueltos sin distrito"


def solo_distritos(por_distrito: dict) -> dict:
    """Quita el bloque de obras devueltas: los gráficos por distrito sólo muestran distritos."""
    return {k: v for k, v in por_distrito.items() if not es_devuelto(k)}


def con_devueltas(por_distrito: dict) -> dict:
    """Igual que `solo_distritos`, pero deja el bloque de devueltas al final."""
    otros = {k: v for k, v in por_distrito.items() if not es_devuelto(k)}
    if any(es_devuelto(k) for k in por_distrito):
        otros[DEVUELTAS] = por_distrito["Devueltos sin distrito"]
    return otros


def cat_label(k: str) -> str:
    """Etiqueta corta para las categorías en los gráficos."""
    return {
        "Inversión": "Inversión",
        "Mantenimiento": "Mantenimiento",
        "Mantenimiento · podas": "Podas",
        "Mantenimiento · limpieza de traza": "Limpieza de traza",
        "Obra mandatoria": "Mandatoria",
        "Secretaría de Energía": "Sec. Energía",
    }.get(k, k)


def inv_label(k: str) -> str:
    """Etiqueta corta de las categorías de inversión."""
    return {
        "Inversión": "Inversión",
        "Mantenimiento": "Mantenimiento",
        "Mantenimiento · podas": "Podas",
        "Mantenimiento · limpieza de traza": "Limpieza de traza",
    }.get(k, k)


def motivo_corto(obs: str | None) -> str:
    """Motivo de devolución / cierre en forma breve («Ofertas elevadas»)."""
    t = str(obs or "").strip()
    if not t:
        return ""
    if re.search(r"ofertas?\s+elevad", t, re.I):
        return "Ofertas elevadas"
    if re.search(r"excepci", t, re.I):
        return "Se adjudica por excepción"
    return t[:1].upper() + t[1:].lower()


ETIQUETA_ESTADO = {
    "FINALIZADA": "Finalizada",
    "EN EJECUCION": "En ejecución",
    "DEVUELTO": "Devuelto",
    "SIN ADJUDICAR": "Sin adjudicar",
    "ADJUDICADA": "Adjudicada",
}

COLOR_TIPO = {"Obra mandatoria": "#0d6efd", "Mantenimiento": "#20c997"}


def money(v: float | int | None, dec: int = 0) -> str:
    if v is None:
        return "—"
    s = f"{v:,.{dec}f}"
    # formato argentino: 1.234.567,89
    s = s.replace(",", "@").replace(".", ",").replace("@", ".")
    return "$ " + s


def mm(v: float | None) -> str:
    """Millones con formato argentino (1.234,5 M) para etiquetas de gráficos."""
    if v is None:
        return "—"
    s = f"{v / 1_000_000:,.1f}" if abs(v) >= 1_000_000 else f"{v:,.0f}"
    return s.replace(",", "\0").replace(".", ",").replace("\0", ".") + (" M" if abs(v) >= 1_000_000 else "")


def pct(v: float | None, dec: int = 1) -> str:
    if v is None:
        return "—"
    return f"{v:.{dec}f}".replace(".", ",") + " %"


def esc(s: Any) -> str:
    return (str(s).replace("&", "&amp;").replace("<", "&lt;")
            .replace(">", "&gt;").replace('"', "&quot;"))


def fecha_ar(iso: str | None) -> str:
    if not iso:
        return "—"
    try:
        y, m, d = iso.split("-")
        return f"{d}/{m}/{y}"
    except ValueError:
        return iso


# ---------------------------------------------------------------------------
# Carga y métricas
# ---------------------------------------------------------------------------
def load(path: str) -> tuple[list[dict], dict]:
    with open(path, encoding="utf-8") as fh:
        data = json.load(fh)
    return data["obras"], data.get("meta", {})


def total(rows: Iterable[dict], field: str) -> float:
    return float(sum(r.get(field) or 0 for r in rows))


def share(part: float, whole: float) -> float:
    return part / whole * 100 if whole else 0.0


def metrics(rows: list[dict]) -> dict[str, Any]:
    """Agrupa y calcula todos los indicadores del informe."""
    n = len(rows)
    tot_of = total(rows, "monto_oficial")
    tot_adj = total(rows, "monto_adjudicado")
    con_ambos = [r for r in rows if r.get("monto_oficial") and r.get("monto_adjudicado") is not None]

    ahorros = [(r["monto_oficial"] - r["monto_adjudicado"]) / r["monto_oficial"] * 100
               for r in con_ambos]

    # Las filas con la celda «Distrito» vacía son obras devueltas: no son un
    # distrito. Se informan en su propio bloque y no cuentan en las métricas por
    # distrito ni en las de estado (que también se grafican por distrito).
    con_distrito = [r for r in rows if r.get("distrito")]

    # --- por distrito ---
    por_dist: dict[str, dict] = defaultdict(lambda: {
        "n": 0, "of": 0.0, "adj": 0.0, "n_adj": 0, "ahorros": [],
        "estados": Counter(), "n_fin": 0,
    })
    for r in rows:
        # sólo los distritos reales; las devueltas se cuentan aparte (bloque propio)
        if not r.get("distrito"):
            continue
        d = por_dist[r["distrito"]]
        d["n"] += 1
        d["of"] += r.get("monto_oficial") or 0
        if r.get("monto_adjudicado") is not None:
            d["adj"] += r["monto_adjudicado"]
            d["n_adj"] += 1
            if r.get("monto_oficial"):
                d["ahorros"].append(
                    (r["monto_oficial"] - r["monto_adjudicado"]) / r["monto_oficial"] * 100)
        d["estados"][r["estado"]] += 1
        if r["estado"] == "FINALIZADA":
            d["n_fin"] += 1

    # --- por estado ---
    por_estado: dict[str, dict] = defaultdict(lambda: {"n": 0, "of": 0.0, "adj": 0.0})
    for r in con_distrito:
        e = por_estado[r["estado"]]
        e["n"] += 1
        e["of"] += r.get("monto_oficial") or 0
        e["adj"] += r.get("monto_adjudicado") or 0

    # --- contratistas ---
    por_contr: dict[str, dict] = defaultdict(lambda: {"n": 0, "adj": 0.0, "of": 0.0, "ahorros": []})
    for r in rows:
        c = r.get("contratista") or ""
        if not c:
            continue
        k = por_contr[c]
        k["n"] += 1
        k["adj"] += r.get("monto_adjudicado") or 0
        k["of"] += r.get("monto_oficial") or 0
        if r.get("monto_oficial") and r.get("monto_adjudicado") is not None:
            k["ahorros"].append(
                (r["monto_oficial"] - r["monto_adjudicado"]) / r["monto_oficial"] * 100)

    # --- ranking de empresas con mejor ahorro ---
    MIN_OBRAS_RANKING = 3
    ranking = [
        {
            "contratista": k,
            "n": v["n"],
            "of": v["of"],
            "adj": v["adj"],
            "ahorro": statistics.mean(v["ahorros"]),
            "ahorro_mediano": statistics.median(v["ahorros"]),
            "ahorro_total": v["of"] - v["adj"],
        }
        for k, v in por_contr.items()
        if v["n"] >= MIN_OBRAS_RANKING and len(v["ahorros"]) >= MIN_OBRAS_RANKING
    ]
    ranking.sort(key=lambda r: -(r["ahorro"] or 0))

    # --- distribución del ahorro en tramos ---
    TRAMOS = [
        ("Sin diferencia", None, 0, "#94a3b8"),
        ("Hasta 10 %", 0, 10, "#10b981"),
        ("10 % a 25 %", 10, 25, "#059669"),
        ("25 % a 50 %", 25, 50, "#0f766e"),
        ("Más de 50 %", 50, float("inf"), "#0e7490"),
        ("Sobre el oficial", float("-inf"), 0, "#dc2626"),
    ]
    valores_ahorro = [(r["monto_oficial"] - r["monto_adjudicado"]) / r["monto_oficial"] * 100
                      for r in con_ambos]
    tramos = []
    for etiqueta, desde, hasta, color in TRAMOS:
        if desde is None:
            cuenta = sum(1 for a in valores_ahorro if a == 0)
        elif desde == float("-inf"):
            cuenta = sum(1 for a in valores_ahorro if a < 0)
        else:
            cuenta = sum(1 for a in valores_ahorro if desde < a <= hasta)
        tramos.append({"etiqueta": etiqueta, "n": cuenta, "color": color})

    # --- meses ---
    por_mes: dict[str, dict] = defaultdict(lambda: {"n": 0, "of": 0.0, "adj": 0.0})
    for r in rows:
        m = r.get("mes_carga")
        if not m:
            continue
        por_mes[m]["n"] += 1
        por_mes[m]["of"] += r.get("monto_oficial") or 0
        por_mes[m]["adj"] += r.get("monto_adjudicado") or 0

    # --- categoría de obra (inversión / podas / limpieza / mantenimiento /
    #     mandatorias / Secretaría de Energía) ---
    por_categoria: dict[str, dict] = defaultdict(
        lambda: {"n": 0, "of": 0.0, "adj": 0.0, "n_adj": 0, "ahorros": []})
    for r in rows:
        c = por_categoria[categoria(r)]
        c["n"] += 1
        c["of"] += r.get("monto_oficial") or 0
        if r.get("monto_adjudicado") is not None:
            c["adj"] += r["monto_adjudicado"]
            c["n_adj"] += 1
            if r.get("monto_oficial"):
                c["ahorros"].append(
                    (r["monto_oficial"] - r["monto_adjudicado"]) / r["monto_oficial"] * 100)

    # --- grupo (Inversión / mandatorias / Secretaría) ---
    por_grupo: dict[str, dict] = defaultdict(
        lambda: {"n": 0, "of": 0.0, "adj": 0.0, "n_adj": 0, "ahorros": []})
    for r in rows:
        gg = por_grupo[grupo(r)]
        gg["n"] += 1
        gg["of"] += r.get("monto_oficial") or 0
        if r.get("monto_adjudicado") is not None:
            gg["adj"] += r["monto_adjudicado"]
            gg["n_adj"] += 1
            if r.get("monto_oficial"):
                gg["ahorros"].append(
                    (r["monto_oficial"] - r["monto_adjudicado"]) / r["monto_oficial"] * 100)

    # --- tipo ---
    por_tipo: dict[str, dict] = defaultdict(lambda: {"n": 0, "of": 0.0, "adj": 0.0})
    for r in rows:
        t = por_tipo[r.get("tipo") or "Sin clasificar"]
        t["n"] += 1
        t["of"] += r.get("monto_oficial") or 0
        t["adj"] += r.get("monto_adjudicado") or 0

    # --- plazos ---
    plazos = [r["plazo_dias"] for r in rows if r.get("plazo_dias") and r["plazo_dias"] > 0]

    return {
        "n": n,
        "n_expedientes": len({r["expte"] for r in rows if r.get("expte")}),
        "tot_of": tot_of,
        "tot_adj": tot_adj,
        "n_con_adj": len(con_ambos),
        "dif_total": tot_of - tot_adj,
        "dif_pct": share(tot_of - tot_adj, tot_of),
        "ahorro_medio": statistics.mean(ahorros) if ahorros else None,
        "ahorro_mediano": statistics.median(ahorros) if ahorros else None,
        "n_bajo": sum(1 for a in ahorros if a > 0),      # se adjudicó por debajo del oficial
        "n_sobre": sum(1 for a in ahorros if a < 0),     # se adjudicó por encima
        "n_igual": sum(1 for a in ahorros if a == 0),
        "ahorros": ahorros,
        "ranking_ahorro": ranking,
        "tramos_ahorro": tramos,
        "min_obras_ranking": MIN_OBRAS_RANKING,
        "por_distrito": por_dist,
        "por_estado": por_estado,
        "por_contratista": por_contr,
        "por_mes": por_mes,
        "por_tipo": por_tipo,
        "por_categoria": por_categoria,
        "por_grupo": por_grupo,
        "plazos": plazos,
        "plazo_medio": statistics.mean(plazos) if plazos else None,
        "plazo_mediano": statistics.median(plazos) if plazos else None,
        "n_finalizadas": sum(1 for r in rows if r["estado"] == "FINALIZADA"),
        "n_devueltas": sum(1 for r in rows if r["estado"] == "DEVUELTO"),
        "n_ejecucion": sum(1 for r in rows if r["estado"] == "EN EJECUCION"),
        "n_sin_adj": sum(1 for r in rows if r["estado"] == "SIN ADJUDICAR"),
        "n_mmto": sum(1 for r in rows if r.get("tipo") == "Mantenimiento"),
        "of_mmto": total([r for r in rows if r.get("tipo") == "Mantenimiento"], "monto_oficial"),
        "n_contratistas": len(por_contr),
        "n_localidades": len({r["distrito"] for r in rows if r["distrito"]}),
        # base de los gráficos por distrito: sin las obras devueltas (sin distrito)
        "n_distritos": len(con_distrito),
        # bloque de obras devueltas (celda de distrito vacía): no son un distrito
        "devueltas": [r for r in rows if not r.get("distrito")],
        "devueltas_n": len([r for r in rows if not r.get("distrito")]),
        "devueltas_of": total([r for r in rows if not r.get("distrito")], "monto_oficial"),
        "devueltas_estados": Counter(r["estado"] for r in rows if not r.get("distrito")),
    }


# ---------------------------------------------------------------------------
# Hoja de estilos del HTML (informe general y por distrito)
# ---------------------------------------------------------------------------
CSS = """:root{
  --bg:#f4f6fa; --card:#ffffff; --ink:#1c2333; --muted:#6b7280; --line:#e6eaf1;
  --brand:#0d6efd;
}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);
  font:15px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
.wrap{max-width:1240px;margin:0 auto;padding:0 20px 64px}
header.hero{background:linear-gradient(135deg,#0b2a5b 0%,#0d6efd 55%,#20c997 130%);
  color:#fff;padding:38px 20px 44px;margin-bottom:-26px}
.hero-in{max-width:1200px;margin:0 auto}
.hero h1{margin:0 0 6px;font-size:30px;letter-spacing:-.4px}
.hero p{margin:0;opacity:.92;font-size:14px}
.badge{display:inline-block;background:rgba(255,255,255,.16);border:1px solid rgba(255,255,255,.28);
  padding:3px 10px;border-radius:999px;font-size:12px;margin-top:14px}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(178px,1fr));gap:12px;
  margin:0 0 22px;position:relative;z-index:2}
.kpi{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:13px 15px;
  min-width:0;
  box-shadow:0 1px 2px rgba(16,24,40,.04);border-top:3px solid var(--k)}
.kpi-label{font-size:10.5px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);
  font-weight:700}
.kpi-val{font-size:20px;font-weight:800;margin:4px 0 2px;letter-spacing:-.5px;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.kpi-det{font-size:11.5px;color:var(--muted)}
.grid{display:grid;gap:18px}
.g2{grid-template-columns:1fr 1fr}
.g3{grid-template-columns:repeat(3,1fr)}
.g-donut{grid-template-columns:270px 1fr}
.g-donut-ancho{display:block}
.g-donut-ancho .chart{max-width:640px}
@media(max-width:900px){.g2,.g3,.g-donut{grid-template-columns:1fr}}
.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:18px 20px;
  box-shadow:0 1px 2px rgba(16,24,40,.04);margin-bottom:18px;overflow:hidden}
.card h3{margin:0 0 2px;font-size:15.5px;letter-spacing:-.2px}
.card-sub{margin:0 0 12px;color:var(--muted);font-size:12.5px}
.chart{width:100%;height:auto;display:block}
.dona-ancha{max-width:640px;margin:0 auto}
.leyenda{display:flex;flex-direction:column;gap:7px;justify-content:center}
.leyenda-item{display:flex;align-items:center;gap:8px;font-size:13px;
  border-bottom:1px dashed #eef1f6;padding-bottom:6px}
.leyenda-item:last-child{border-bottom:0}
.punto{width:10px;height:10px;border-radius:3px;flex:0 0 auto}
.leyenda-lab{flex:1;color:#374151}
.leyenda-val{font-variant-numeric:tabular-nums;font-weight:700;color:var(--ink);font-size:12.5px}
.tabla-wrap{overflow:auto;max-height:560px;border:1px solid var(--line);border-radius:12px}
table{border-collapse:collapse;width:100%;font-size:12.5px;background:#fff}
thead th{position:sticky;top:0;background:#f8fafc;text-align:left;padding:9px 10px;
  font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:#475569;
  border-bottom:1px solid var(--line);white-space:nowrap;z-index:1}
tbody td{padding:8px 10px;border-bottom:1px solid #f1f4f9;vertical-align:top}
tbody tr:hover{background:#f8fbff}
.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.chip{display:inline-block;padding:2px 9px;border-radius:999px;color:#fff;font-size:11px;
  font-weight:700;white-space:nowrap}
.t-all{min-width:990px}
.t-all td:nth-child(12){display:none}
.t-all th:nth-child(12){display:none}
.t-all td:nth-child(1),.t-all td:nth-child(2),.t-all td:nth-child(3),
.t-all td:nth-child(4),.t-all td:nth-child(5),.t-all td:nth-child(6){white-space:nowrap}
.t-all td:nth-child(7){width:190px;min-width:170px;max-width:190px}
.t-all td.num{white-space:nowrap}
.t-all th{white-space:nowrap}
.t-datos td,.t-datos th{white-space:normal}
.t-comp{font-size:12px}
.t-all td,.t-all th{padding:7px 8px}
.t-all td:nth-child(1){width:58px} .t-all td:nth-child(2){width:104px}
.t-all td:nth-child(3){width:82px} .t-all td:nth-child(4){width:92px}
.t-all td:nth-child(5){width:92px} .t-all td:nth-child(6){width:84px}
.t-all td:nth-child(8),.t-all td:nth-child(9){width:98px}
.t-all td:nth-child(11){width:112px}
.t-comp th,.t-comp td{padding:7px 8px}
.t-comp td:first-child{white-space:nowrap}
.t-datos.num td{white-space:nowrap}
.vacio{color:var(--muted);font-size:13px}
.lista-obs{margin:0;padding-left:20px;font-size:13px;color:#374151}
.lista-obs li{margin-bottom:4px}
.notas{font-size:12.5px;color:#4b5563;padding-left:20px;margin:0}
.notas li{margin-bottom:6px}
code{background:#f1f5f9;padding:1px 5px;border-radius:4px;font-size:12px}
.filtros{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;align-items:center}
.filtros input,.filtros select{padding:7px 10px;border:1px solid var(--line);border-radius:9px;
  font-size:13px;background:#fff;color:var(--ink)}
.filtros input[type=search]{min-width:230px}
.filtros .btn{padding:7px 13px;border-radius:9px;border:1px solid var(--brand);
  background:var(--brand);color:#fff;font-size:13px;font-weight:600;cursor:pointer}
.filtros .btn.sec{background:#fff;color:var(--brand)}
.contador{font-size:12.5px;color:var(--muted);margin-left:auto}
footer{text-align:center;color:var(--muted);font-size:12px;padding:26px 0 8px}
.sep{height:1px;background:var(--line);margin:8px 0 18px}
h2.sec{font-size:13px;text-transform:uppercase;letter-spacing:.1em;color:var(--muted);
  margin:26px 0 12px;font-weight:800}"""


# ---------------------------------------------------------------------------
# Gráficos SVG
# ---------------------------------------------------------------------------
def svg_donut(items: list[tuple[str, float, str]], size: int = 260,
              inner: float = 0.58, centro: str = "", sub: str = "",
              barras: bool = False, refs: list[str] | None = None) -> str:
    """items = [(etiqueta, valor, color)]

    El valor y el porcentaje van SIEMPRE dentro del anillo (la fuente se adapta
    al ancho de la porción). Con `barras=True` el anillo se acompaña de una lista
    de referencias a la derecha; si se pasa `refs` (un texto por porción, en el
    mismo orden) esa lista muestra ese detalle en lugar del porcentaje solo.
    """
    tot = sum(v for _, v, _ in items) or 1
    r = size / 2 - 6
    cx = cy = size / 2
    ri = r * inner
    ang = -90.0
    parts = []
    orden = []
    for idx, (lab, val, color) in enumerate(items):
        if val <= 0:
            continue
        sweep = val / tot * 360
        a0, a1 = ang, ang + sweep
        large = 1 if sweep > 180 else 0
        x0, y0 = cx + r * _cos(a0), cy + r * _sin(a0)
        x1, y1 = cx + r * _cos(a1), cy + r * _sin(a1)
        xi0, yi0 = cx + ri * _cos(a0), cy + ri * _sin(a0)
        xi1, yi1 = cx + ri * _cos(a1), cy + ri * _sin(a1)
        d = (f"M {x0:.2f} {y0:.2f} A {r:.2f} {r:.2f} 0 {large} 1 {x1:.2f} {y1:.2f} "
             f"L {xi1:.2f} {yi1:.2f} A {ri:.2f} {ri:.2f} 0 {large} 0 {xi0:.2f} {yi0:.2f} Z")
        parts.append(
            f'<path d="{d}" fill="{color}" stroke="#fff" stroke-width="1.5">'
            f'<title>{esc(lab)}: {pct(share(val, tot))}</title></path>')
        sh = share(val, tot)
        am = (a0 + a1) / 2
        rm = (r + ri) / 2
        # ancho útil del arco a la altura del centro de la porción
        ancho_porcion = math.radians(sweep) * rm
        fs = max(7.5, min(17.0, ancho_porcion * 0.42))
        xx, yy = cx + rm * _cos(am), cy + rm * _sin(am)
        parts.append(
            f'<text x="{xx:.1f}" y="{yy - fs * 0.22:.1f}" text-anchor="middle" '
            f'style="font:700 {fs:.1f}px system-ui;fill:#fff">{val:,.0f}</text>'
            f'<text x="{xx:.1f}" y="{yy + fs * 0.85:.1f}" text-anchor="middle" '
            f'style="font:600 {fs * 0.78:.1f}px system-ui;fill:#fff">'
            f'{pct(sh, 0 if sh >= 0.0995 else 1)}</text>')
        orden.append((lab, val, sh, am, color, idx))
        ang = a1
    centro_html = (
        f'<text x="{cx}" y="{cy - 4}" text-anchor="middle" '
        f'style="font:700 22px system-ui;fill:#1c2333">{esc(centro)}</text>'
        f'<text x="{cx}" y="{cy + 16}" text-anchor="middle" '
        f'style="font:500 11px system-ui;fill:#6b7280">{esc(sub)}</text>'
    )
    if barras:
        # lista de referencias ordenada como el anillo (de arriba hacia abajo)
        # orden del anillo, empezando por la porción de las 12 (como se lee) 
        orden = sorted(orden, key=lambda x: (x[3] + 90) % 360)
        alto_txt = max(24, min(38, int(size * 0.115)))
        ancho_refs = max(240, int((size + 200) * 0.46))
        y0 = cy - alto_txt * len(orden) / 2 + alto_txt / 2
        lbl = []
        for i, (lab, val, sh, am, color, idx) in enumerate(orden):
            yy = y0 + i * alto_txt
            detalle = refs[idx] if refs and idx < len(refs) else f"{pct(sh, 1)}"
            lbl.append(
                f'<rect x="{size + 8}" y="{yy - 6:.1f}" width="12" height="12" rx="3" fill="{color}"/>'
                f'<text x="{size + 26}" y="{yy - 1:.1f}" style="font:700 13.5px system-ui;fill:#1f2937">'
                f'{esc(lab if len(lab) <= 26 else lab[:25] + "…")}</text>'
                f'<text x="{size + 26}" y="{yy + 13:.1f}" style="font:600 11.5px system-ui;fill:#0f172a">'
                f'{esc(detalle)}</text>')
        return (f'<svg viewBox="0 0 {size + ancho_refs} {size}" class="chart" role="img">'
                f'{"".join(parts)}{centro_html}{"".join(lbl)}</svg>')
    return (f'<svg viewBox="0 0 {size} {size}" class="chart" role="img">'
            f'{"".join(parts)}{centro_html}</svg>')


def svg_dona_referencias(items: list[tuple[str, float, str]], size: int = 300,
                          centro: str = "", sub: str = "", alto: int | None = None,
                          ancho: int | None = None) -> str:
    """Dona con las referencias de cada porción alrededor del anillo.

    Cada porción sale con una línea guía hasta su nombre, la cantidad y el
    porcentaje; las referencias se reparten a izquierda y a derecha y se separan
    lo necesario para que ninguna quede encimada.
    """
    tot = sum(v for _, v, _ in items) or 1
    alto = alto or size
    ancho = ancho or int(size * 2.05)
    cx, cy = ancho / 2, alto / 2
    r = min(alto, size) / 2 - 16
    ri = r * 0.56
    ang = -90.0
    partes, refs = [], []
    for lab, val, color in items:
        if val <= 0:
            continue
        sweep = val / tot * 360
        a0, a1 = ang, ang + sweep
        large = 1 if sweep > 180 else 0
        x0, y0 = cx + r * _cos(a0), cy + r * _sin(a0)
        x1, y1 = cx + r * _cos(a1), cy + r * _sin(a1)
        xi0, yi0 = cx + ri * _cos(a0), cy + ri * _sin(a0)
        xi1, yi1 = cx + ri * _cos(a1), cy + ri * _sin(a1)
        d = (f"M {x0:.2f} {y0:.2f} A {r:.2f} {r:.2f} 0 {large} 1 {x1:.2f} {y1:.2f} "
             f"L {xi1:.2f} {yi1:.2f} A {ri:.2f} {ri:.2f} 0 {large} 0 {xi0:.2f} {yi0:.2f} Z")
        partes.append(f'<path d="{d}" fill="{color}" stroke="#fff" stroke-width="1.6">'
                      f'<title>{esc(lab)}: {pct(share(val, tot))}</title></path>')
        am = (a0 + a1) / 2
        refs.append({"lab": lab, "val": val, "sh": share(val, tot), "am": am, "c": color,
                     "sx": cx + (r + 2) * _cos(am), "sy": cy + (r + 2) * _sin(am),
                     "der": _cos(am) >= 0})
        ang = a1
    fs = max(11, int(alto / 22))
    sep = fs + 6
    for lado in (True, False):
        grupo = sorted([x for x in refs if x["der"] == lado], key=lambda x: x["sy"])
        y = 10
        for g in grupo:
            g["y"] = max(g["sy"], y)
            y = g["y"] + sep
        if grupo and grupo[-1]["y"] > alto - 10:
            exceso = grupo[-1]["y"] - (alto - 10)
            for g in grupo:
                g["y"] -= exceso
    for g in refs:
        txt = f'{g["lab"]} · {g["val"]:,.0f} ({pct(g["sh"], 1)})'.replace(",", "X").replace(".", ",").replace("X", ".")
        g["txt"] = txt
        g["w"] = len(txt) * fs * 0.56
    for g in refs:
        der = g["der"]
        # el texto de la derecha empieza en x_fin + 7: se descuenta su ancho para
        # que no se salga del lienzo (las referencias se cortaban en el HTML)
        x_fin = (cx + ancho / 2 - 16 - g["w"]) if der else (cx - ancho / 2 + 16 + g["w"])
        x_codo = cx + (r + 26) * (1 if der else -1)
        partes.append(
            f'<polyline points="{g["sx"]:.1f},{g["sy"]:.1f} {x_codo:.1f},{g["y"]:.1f} {x_fin:.1f},{g["y"]:.1f}" '
            f'fill="none" stroke="{g["c"]}" stroke-width="1.5"/>'
            f'<circle cx="{x_fin:.1f}" cy="{g["y"]:.1f}" r="3" fill="{g["c"]}"/>'
            f'<text x="{x_fin + (7 if der else -7):.1f}" y="{g["y"] + 4:.1f}" '
            f'text-anchor="{"start" if der else "end"}" '
            f'style="font:600 {fs}px system-ui;fill:#334155">{esc(g["txt"])}</text>')
    centro_html = (
        f'<text x="{cx}" y="{cy - 4}" text-anchor="middle" '
        f'style="font:700 {int(r * 0.36)}px system-ui;fill:#1c2333">{esc(centro)}</text>'
        f'<text x="{cx}" y="{cy + int(r * 0.22)}" text-anchor="middle" '
        f'style="font:600 {int(r * 0.16)}px system-ui;fill:#6b7280">{esc(sub)}</text>')
    return (f'<svg viewBox="0 0 {ancho} {alto}" class="chart" role="img">'
            f'{"".join(partes)}{centro_html}</svg>')


def _cos(deg: float) -> float:
    import math
    return math.cos(math.radians(deg))


def _sin(deg: float) -> float:
    import math
    return math.sin(math.radians(deg))


def _nice_max(v: float) -> float:
    """Maximo del eje redondeado a un multiplo de 4 (4 divisiones exactas)."""
    import math
    return float(max(4, math.ceil(v / 4) * 4))


def corta(s: str, n: int) -> str:
    """Recorta a n caracteres sin cortar palabras."""
    s = (s or "").strip()
    if len(s) <= n:
        return s
    corte = s[:n].rsplit(" ", 1)[0].rstrip(" ,.;:-")
    return corte + "…"


def svg_barras(items: list[tuple[str, float, str, str]], ancho: int = 560,
               alto_fila: int = 34, unidad: str = "", nchars: int = 24) -> str:
    """Barras horizontales. items = [(etiqueta, valor, color, texto_valor)]"""
    if not items:
        return '<p class="vacio">Sin datos</p>'
    vmax = max(v for _, v, _, _ in items) or 1
    label_w = 156
    val_w = 124
    bar_max = ancho - label_w - val_w - 16
    alto = alto_fila * len(items) + 10
    out = [f'<svg viewBox="0 0 {ancho} {alto}" class="chart" role="img">']
    for i, (lab, val, color, txt) in enumerate(items):
        y = i * alto_fila + 6
        w = max(2, val / vmax * bar_max)
        out.append(
            f'<text x="{label_w - 8}" y="{y + 17}" text-anchor="end" '
            f'style="font:500 12px system-ui;fill:#374151">{esc(corta(lab, nchars))}</text>'
            f'<rect x="{label_w}" y="{y + 5}" width="{bar_max}" height="17" rx="8" fill="#eef1f6"/>'
            f'<rect x="{label_w}" y="{y + 5}" width="{w:.1f}" height="17" rx="8" fill="{color}">'
            f'<title>{esc(lab)}: {esc(txt)}</title></rect>'
            f'<text x="{label_w + bar_max + 8}" y="{y + 18}" '
            f'style="font:600 12px system-ui;fill:#1c2333">{esc(txt)}</text>')
    out.append("</svg>")
    return "".join(out)


def svg_barras_verticales(items: list[tuple[str, float, str]], ancho: int = 620,
                          alto: int = 240, sufijo: str = "") -> str:
    if not items:
        return '<p class="vacio">Sin datos</p>'
    vmax = _nice_max(max(v for _, v, _ in items) or 1)
    pad_l, pad_b, pad_t = 40, 42, 12
    w = ancho - pad_l - 8
    h = alto - pad_b - pad_t
    bw = w / len(items)
    out = [f'<svg viewBox="0 0 {ancho} {alto}" class="chart" role="img">']
    # líneas guía
    for g in range(5):
        y = pad_t + h - h * g / 4
        out.append(f'<line x1="{pad_l}" y1="{y:.1f}" x2="{ancho - 8}" y2="{y:.1f}" '
                   f'stroke="#eef1f6" stroke-width="1"/>')
        out.append(f'<text x="{pad_l - 6}" y="{y + 4:.1f}" text-anchor="end" '
                   f'style="font:400 9px system-ui;fill:#9aa3b2">{vmax * g / 4:,.0f}'
                   f'</text>'.replace(",", "."))
    for i, (lab, val, color) in enumerate(items):
        bh = max(1, val / vmax * h)
        x = pad_l + i * bw + bw * 0.18
        out.append(
            f'<rect x="{x:.1f}" y="{pad_t + h - bh:.1f}" width="{bw * 0.64:.1f}" '
            f'height="{bh:.1f}" rx="4" fill="{color}">'
            f'<title>{esc(lab)}: {val:,.0f}{sufijo}</title></rect>'
            f'<text x="{x + bw * 0.32:.1f}" y="{alto - pad_b + 15}" text-anchor="middle" '
            f'style="font:500 10px system-ui;fill:#6b7280">{esc(lab)}</text>')
    out.append("</svg>")
    return "".join(out)


def svg_scatter(rows: list[dict], ancho: int = 620, alto: int = 300) -> str:
    """Dispersión: Monto oficial (x) vs. Ahorro % (y)."""
    pts = [r for r in rows if r.get("monto_oficial") and r.get("ahorro_pct") is not None]
    if not pts:
        return '<p class="vacio">Sin datos</p>'
    pad = 46
    xmax = max(p["monto_oficial"] for p in pts) or 1
    yvals = [p["ahorro_pct"] for p in pts]
    ymin, ymax = min(min(yvals), -5), max(max(yvals), 5)
    w = ancho - pad - 14
    h = alto - pad - 14

    def px(v: float) -> float:
        return pad + v / xmax * w

    def py(v: float) -> float:
        return 14 + h - (v - ymin) / (ymax - ymin) * h

    out = [f'<svg viewBox="0 0 {ancho} {alto}" class="chart" role="img">']
    out.append(f'<line x1="{pad}" y1="{py(0):.1f}" x2="{ancho - 14}" y2="{py(0):.1f}" '
               f'stroke="#cbd5e1" stroke-dasharray="4 3"/>')
    for t in (ymin, ymin / 2, 0, ymax / 2, ymax):
        yy = py(t)
        out.append(f'<line x1="{pad}" y1="{yy:.1f}" x2="{ancho - 14}" y2="{yy:.1f}" '
                   f'stroke="#f1f4f9" stroke-width="1"/>')
        out.append(f'<text x="{pad - 6}" y="{yy + 4:.1f}" text-anchor="end" '
                   f'style="font:500 10px system-ui;fill:#9aa3b2">{t:.0f} %</text>'.replace("0 %", "0 %"))
    for p in pts:
        color = COLOR_ESTADO.get(p["estado"], "#94a3b8")
        out.append(
            f'<circle cx="{px(p["monto_oficial"]):.1f}" cy="{py(p["ahorro_pct"]):.1f}" r="4.5" '
            f'fill="{color}" fill-opacity=".75" stroke="#fff" stroke-width=".8">'
            f'<title>{esc(p["expte"])} · {esc(p["contratista"] or "s/d")}\n'
            f'Oficial {money(p["monto_oficial"])} · Ahorro {pct(p["ahorro_pct"])}</title></circle>')
    out.append(f'<text x="{pad}" y="{alto - 8}" style="font:500 10px system-ui;fill:#9aa3b2">'
               f'monto oficial (máx. {mm(xmax)})</text>')
    out.append("</svg>")
    return "".join(out)


def svg_heatmap(matriz: list[str], cols: list[str], data: dict, ancho: int = 620) -> str:
    """Mapa de calor distrito x estado (cantidad de obras)."""
    cw, ch = 118, 30
    left = 96
    alto = ch * (len(matriz) + 1) + 8
    vmax = max([v for v in data.values()] or [1]) or 1
    out = [f'<svg viewBox="0 0 {left + cw * len(cols)} {alto}" class="chart" role="img">']
    for j, c in enumerate(cols):
        out.append(f'<text x="{left + cw * j + cw / 2}" y="16" text-anchor="middle" '
                   f'style="font:600 10px system-ui;fill:#6b7280">{esc(c)}</text>')
    for i, fila in enumerate(matriz):
        y = 24 + i * ch
        out.append(f'<text x="{left - 8}" y="{y + 19}" text-anchor="end" '
                   f'style="font:600 11px system-ui;fill:#374151">{esc(fila)}</text>')
        for j, c in enumerate(cols):
            v = data.get((fila, c), 0)
            alfa = 0.06 + 0.9 * (v / vmax)
            out.append(
                f'<rect x="{left + cw * j + 3}" y="{y + 4}" width="{cw - 6}" height="{ch - 8}" '
                f'rx="5" fill="rgba(13,110,253,{alfa:.2f})">'
                f'<title>{esc(fila)} · {esc(c)}: {v}</title></rect>'
                f'<text x="{left + cw * j + cw / 2}" y="{y + 19}" text-anchor="middle" '
                f'style="font:700 12px system-ui;fill:{"#fff" if alfa > 0.55 else "#1c2333"}">{v}</text>')
    out.append("</svg>")
    return "".join(out)


def leyenda(items: list[tuple[str, str, str]]) -> str:
    """items = [(color, etiqueta, valor)]"""
    return '<div class="leyenda">' + "".join(
        f'<div class="leyenda-item"><span class="punto" style="background:{c}"></span>'
        f'<span class="leyenda-lab">{esc(l)}</span>'
        f'<span class="leyenda-val">{esc(v)}</span></div>'
        for c, l, v in items) + "</div>"


# ---------------------------------------------------------------------------
# Secciones HTML
# ---------------------------------------------------------------------------
def kpi(label: str, valor: str, detalle: str = "", color: str = "#0d6efd") -> str:
    return (f'<div class="kpi" style="--k:{color}">'
            f'<div class="kpi-label">{esc(label)}</div>'
            f'<div class="kpi-val">{esc(valor)}</div>'
            f'<div class="kpi-det">{detalle}</div></div>')


def card(titulo: str, cuerpo: str, sub: str = "", clase: str = "") -> str:
    subh = f'<p class="card-sub">{sub}</p>' if sub else ""
    return (f'<section class="card {clase}"><h3>{esc(titulo)}</h3>{subh}{cuerpo}</section>')


def tabla(headers: list[str], filas: list[list[str]], clases: str = "",
          alinear: dict[int, str] | None = None) -> str:
    alinear = alinear or {}
    th = "".join(f'<th class="{alinear.get(i, "")}">{h}</th>' for i, h in enumerate(headers))
    trs = []
    for f in filas:
        tds = "".join(f'<td class="{alinear.get(i, "")}">{c}</td>' for i, c in enumerate(f))
        trs.append(f"<tr>{tds}</tr>")
    return (f'<div class="tabla-wrap"><table class="{clases}"><thead><tr>{th}</tr></thead>'
            f'<tbody>{"".join(trs)}</tbody></table></div>')


def build_html(rows: list[dict], meta: dict, titulo: str) -> str:
    m = metrics(rows)
    now = datetime.now()

    # ---------------- KPIs ----------------
    kpis = "".join([
        kpi("Obras", f"{m['n']}",
            f"{m['n_expedientes']} expedientes · {m['n_localidades']} distritos", "#0d6efd"),
        kpi("Monto oficial", f"$ {mm(m['tot_of'])}",
            f"{money(m['tot_of'])} licitados", "#6f42c1"),
        kpi("Monto adjudicado", f"$ {mm(m['tot_adj'])}",
            f"{money(m['tot_adj'])} · {m['n_con_adj']} obras", "#198754"),
        kpi("Ahorro total", f"$ {mm(m['dif_total'])}",
            f"{money(m['dif_total'])} · {pct(m['dif_pct'])}", "#fd7e14"),
        kpi("Ahorro medio por obra", pct(m["ahorro_medio"]),
            f"mediana {pct(m['ahorro_mediano'])} · {m['n_con_adj']} obras", "#20c997"),
        kpi("Plazo medio", f"{m['plazo_medio']:.0f} días" if m['plazo_medio'] else "—",
            (f"mediana {m['plazo_mediano']:.0f} días · {len(m['plazos'])} obras"
             if m["plazo_mediano"] else "sin datos"), "#17a2b8"),
    ])

    # ---------------- 1. Distritos ----------------
    dist = sorted(m["por_distrito"].items(), key=lambda kv: -kv[1]["n"])
    items_dist = [(distrito_label(k), v["n"], DISTRITO_COLOR.get(k, PALETTE[i % len(PALETTE)]))
                  for i, (k, v) in enumerate(dist)]
    donut_dist = svg_dona_referencias(items_dist, centro=str(m["n_distritos"]), sub="obras",
                                      alto=320, ancho=760)
    ley_dist = ""

    filas_dist = []
    for k, v in dist:
        ahorro = statistics.mean(v["ahorros"]) if v["ahorros"] else None
        filas_dist.append([
            f"<strong>{esc(distrito_label(k))}</strong>",
            f'{v["n"]}',
            pct(share(v["n"], m["n_distritos"])),
            money(v["of"]),
            pct(share(v["of"], m["tot_of"])),
            money(v["adj"]),
            pct(ahorro) if ahorro is not None else "—",
            f'{pct(share(v["n_fin"], v["n"]))}',
        ])
    tabla_dist = tabla(
        ["Distrito", "Obras", "% obras", "Monto oficial", "% monto",
         "Monto adjudicado", "Ahorro medio", "% finalizadas"],
        filas_dist, "t-datos",
        {i: "num" for i in range(1, 8)})

    # --- bloque aparte: obras devueltas (celda de distrito vacía) ---
    if m["devueltas_n"]:
        dev = m["devueltas"]
        filas_dev = [[
            esc(r["expte"]), esc(fecha_ar(r.get("fecha_carga"))),
            esc(corta(r.get("descripcion") or r.get("direccion") or "", 62)),
            money(r.get("monto_oficial")),
            esc(ETIQUETA_ESTADO.get(r["estado"], r["estado"])),
        ] for r in dev]
        tabla_dev = tabla(["Expte", "Carga", "Obra", "Monto oficial", "Estado"], filas_dev,
                          "t-datos", {3: "num"})
        bloque_devueltas = card(
            f"{DEVUELTAS} sin distrito ({m['devueltas_n']})", tabla_dev,
            "Filas con la celda «Distrito» vacía: son proyectos devueltos y no se "
            "asignan a ningún distrito, por eso no entran en los gráficos por distrito.")
    else:
        bloque_devueltas = ""

    # ---------------- 2. Estados ----------------
    est = sorted([(k, v) for k, v in m["por_estado"].items() if v["n"]],
                 key=lambda kv: -kv[1]["n"])
    items_est = [(ETIQUETA_ESTADO.get(k, k), v["n"],
                  COLOR_ESTADO.get(k, PALETTE[i % len(PALETTE)]))
                 for i, (k, v) in enumerate(est)]
    donut_est = svg_donut(items_est, centro=pct(share(m["n_finalizadas"], m["n"]), 0),
                          sub="finalizadas")
    ley_est = leyenda([(c, l, f"{v} · {pct(share(v, m['n']))}")
                       for (l, v, c) in items_est])

    filas_est = [[
        f'<span class="chip" style="background:{COLOR_ESTADO.get(k, "#adb5bd")}">{esc(ETIQUETA_ESTADO.get(k, k))}</span>',
        f"{v['n']}", pct(share(v["n"], m["n"])),
        money(v["of"]), money(v["adj"]) if v["adj"] else "—",
        money(v["of"] - v["adj"]) if v["adj"] else "—",
    ] for k, v in est]
    # fila aparte con las obras devueltas (sin distrito): no se mezclan con los distritos
    if m["devueltas_n"]:
        est_dev = sorted(m["devueltas_estados"].items(), key=lambda kv: -kv[1])
        tot_dev = m["devueltas_n"] or 1
        filas_est.append([
            f'<span class="chip" style="background:{DEVUELTAS_COLOR}">{DEVUELTAS}</span>',
            str(m["devueltas_n"]), pct(share(m["devueltas_n"], m["n"])),
            money(m["devueltas_of"]), money(total(m["devueltas"], "monto_adjudicado") or None),
            "—",
        ])
        detalle_dev = ", ".join(f"{ETIQUETA_ESTADO.get(k, k)} {v}" for k, v in est_dev)
        nota_dev = (f"Obras devueltas (celda de distrito vacía): {m['devueltas_n']} obras, "
                    f"{money(m['devueltas_of'])} oficiales · {detalle_dev}.")
    else:
        nota_dev = ""
    tabla_est = tabla(["Estado", "Obras", "% obras", "Monto oficial", "Monto adjudicado",
                       "Ahorro"], filas_est, "t-datos", {i: "num" for i in range(1, 6)})
    nota_dev_html = f'<p class="card-sub">{esc(nota_dev)}</p>' if nota_dev else ""

    # ---------------- 3. Oficial vs Adjudicado ----------------
    barras_dist_ahorro = svg_barras(
        [(distrito_label(k), abs(statistics.mean(v["ahorros"])) if v["ahorros"] else 0,
          COLOR_ESTADO["FINALIZADA"],
          pct(statistics.mean(v["ahorros"])) if v["ahorros"] else "—")
         for k, v in sorted(m["por_distrito"].items(),
                            key=lambda kv: -(statistics.mean(kv[1]["ahorros"]) if kv[1]["ahorros"] else 0))],
        ancho=560)

    comp = [
        ("Monto oficial", m["tot_of"], "#6f42c1", money(m["tot_of"])),
        ("Monto adjudicado", m["tot_adj"], "#198754", money(m["tot_adj"])),
        ("Ahorro", m["dif_total"], "#fd7e14", money(m["dif_total"])),
    ]
    barras_comp = svg_barras(comp, ancho=560)

    dist_sobre = sorted(
        [(r, r["ahorro_pct"]) for r in rows if r.get("ahorro_pct") is not None],
        key=lambda x: x[1])[:8]
    filas_sobre = []
    for r, a in dist_sobre:
        color = "#dc3545" if a < 0 else "#198754"
        filas_sobre.append([
            esc(r["expte"]), esc(r["distrito"]), esc(corta(r["contratista"] or "—", 24)),
            money(r["monto_oficial"]), money(r["monto_adjudicado"]),
            f'<strong style="color:{color}">{pct(a)}</strong>',
        ])
    tabla_sobre = tabla(["Expte", "Distrito", "Contratista", "Oficial", "Adjudicado",
                         "Desvío"], filas_sobre, "t-datos",
                        {3: "num", 4: "num", 5: "num"})

    # Distribución del ahorro en tramos (reemplaza a la dispersión)
    tramos = m["tramos_ahorro"]
    max_tramo = max([t["n"] for t in tramos] or [1]) or 1
    barras_tramos = []
    for i, t in enumerate(tramos):
        alto_barra = (t["n"] / max_tramo) * 100 if max_tramo else 0
        barras_tramos.append(
            f'<g><rect x="{12 + i * 16:.1f}%" y="{110 - alto_barra:.1f}" width="9%" '
            f'height="{alto_barra:.1f}" fill="{t["color"]}" rx="4"/>'
            f'<text x="{16.5 + i * 16:.1f}%" y="{104 - alto_barra:.1f}" text-anchor="middle" '
            f'style="font:700 12px system-ui;fill:#1c2333">{t["n"]}</text>'
            f'<text x="{16.5 + i * 16:.1f}%" y="124" text-anchor="middle" '
            f'style="font:500 9px system-ui;fill:#64748b">{esc(t["etiqueta"])}</text></g>')
    svg_tramos = ('<svg viewBox="0 0 620 136" class="chart" role="img" preserveAspectRatio="none">'
                  + "".join(barras_tramos) + "</svg>")

    # Ranking de empresas con mejor ahorro
    ranking = m["ranking_ahorro"]
    filas_rank = [[
        f"<strong>{i + 1}</strong>", esc(corta(r["contratista"], 34)), str(r["n"]),
        f'<strong style="color:#059669">{pct(r["ahorro"])}</strong>',
        pct(r["ahorro_mediano"]), money(r["ahorro_total"]), money(r["adj"]),
    ] for i, r in enumerate(ranking[:12])]
    tabla_rank = (tabla(["#", "Empresa", "Obras", "Ahorro medio", "Ahorro mediano",
                         "Ahorro acumulado", "Monto adjudicado"], filas_rank, "t-datos",
                        {2: "num", 3: "num", 4: "num", 5: "num", 6: "num"})
                  if ranking else f'<p class="vacio">No hay empresas con {m["min_obras_ranking"]} '
                  f'o más obras comparables.</p>')
    barras_rank = (svg_barras([(r["contratista"], abs(r["ahorro"]), PALETTE[i % len(PALETTE)],
                                pct(r["ahorro"])) for i, r in enumerate(ranking[:10])],
                              ancho=600, nchars=22) if ranking else "")

    # ---------------- 4. Contratistas ----------------
    por_monto = sorted(m["por_contratista"].items(), key=lambda kv: -kv[1]["adj"])[:10]
    barras_contr = svg_barras(
        [(k, v["adj"], PALETTE[i % len(PALETTE)], f"$ {mm(v['adj'])}")
         for i, (k, v) in enumerate(por_monto)], ancho=600, nchars=22)

    por_cant = sorted(m["por_contratista"].items(), key=lambda kv: -kv[1]["n"])[:10]
    filas_contr = []
    for k, v in por_monto:
        ah = statistics.mean(v["ahorros"]) if v["ahorros"] else None
        filas_contr.append([
            esc(corta(k, 22)), f'{v["n"]}', f"$ {mm(v['adj'])}",
            pct(share(v["adj"], m["tot_adj"])),
            pct(ah) if ah is not None else "—",
        ])
    tabla_contr = tabla(["Contratista", "Obras", "Monto adjud.", "% del total",
                         "Ahorro medio"], filas_contr, "t-datos t-comp",
                        {1: "num", 2: "num", 3: "num", 4: "num"})

    # ---------------- 5. Evolución mensual ----------------
    meses = sorted(m["por_mes"])
    items_mes = []
    for key in meses:
        y, mo = key.split("-")
        items_mes.append((f"{MESES[int(mo) - 1]}{y[2:]}", m["por_mes"][key]["n"], "#0d6efd"))
    barras_mes = svg_barras_verticales(items_mes, ancho=660, alto=230, sufijo=" obras")

    # ---------------- 6. Categoría de obra ----------------
    cats = [(k, m["por_categoria"][k]) for k in CATEGORIAS if k in m["por_categoria"]]
    items_cat = [(cat_label(k), v["n"], CATEGORIA_COLOR.get(k, "#adb5bd")) for k, v in cats]
    n_mant = sum(v["n"] for k, v in cats if k in CATEGORIAS_MANTENIMIENTO)
    donut_cat = svg_donut(items_cat, centro=str(n_mant), sub="de mantenimiento", barras=True)
    ley_cat = leyenda([(c, f"{k}", f"{v['n']} obras · $ {mm(v['of'])}")
                       for (k, v), (_, _, c) in zip(cats, items_cat)])

    # Inversión vs. resto: dona por grupo + tabla (la forma más directa de
    # comparar mantenimiento/inversión con mandatorias y Secretaría).
    grupos = [(k, m["por_grupo"][k]) for k in GRUPOS if k in m["por_grupo"]]
    items_gr = [(k, v["n"], GRUPO_COLOR.get(k, "#adb5bd")) for k, v in grupos]
    donut_grupo = svg_donut(items_gr, centro=str(m["n"]), sub="obras",
                            barras=True)
    filas_gr = [[
        f'<span class="chip" style="background:{GRUPO_COLOR.get(k, "#adb5bd")}">{esc(k)}</span>',
        str(v["n"]), pct(share(v["n"], m["n"])), money(v["of"]),
        pct(share(v["of"], m["tot_of"])), money(v["adj"] or None),
        pct(statistics.mean(v["ahorros"]) if v["ahorros"] else None),
    ] for k, v in grupos]
    tabla_grupo = tabla(["Grupo", "Obras", "% obras", "Monto oficial", "% monto",
                         "Monto adjudicado", "Ahorro medio"], filas_gr, "t-datos",
                        {1: "num", 2: "num", 3: "num", 4: "num", 5: "num", 6: "num"})
    grupo_ley = leyenda([(c, k, f"{v['n']} obras · $ {mm(v['of'])}")
                         for (k, v), (_, _, c) in zip(grupos, items_gr)])
    # Distribución por distrito: inversión vs. mantenimiento (y sus partes).
    mat_inv = Counter((categoria(r), r["distrito"]) for r in rows if r["distrito"])
    filas_inv = [[inv_label(k)]
                 + [str(mat_inv.get((k, d), 0) or "—") for d, _ in dist]
                 + [str(m["por_categoria"][k]["n"]) if k in m["por_categoria"] else "0"]
                 for k in CATEGORIAS_DISTRIBUCION]
    tabla_inv = tabla(["Categoría"] + [d for d, _ in dist] + ["Total"],
                      filas_inv, "t-datos",
                      {i: "num" for i in range(1, len(dist) + 2)})
    filas_cat = [[
        f'<span class="chip" style="background:{CATEGORIA_COLOR.get(k, "#adb5bd")}">{esc(k)}</span>',
        str(v["n"]), pct(share(v["n"], m["n"])), money(v["of"]),
        pct(share(v["of"], m["tot_of"])),
        money(v["adj"] or None),
        pct(statistics.mean(v["ahorros"]) if v["ahorros"] else None),
    ] for k, v in cats]
    tabla_cat = tabla(["Categoría", "Obras", "% obras", "Monto oficial", "% monto",
                       "Monto adjudicado", "Ahorro medio"], filas_cat, "t-datos",
                      {1: "num", 2: "num", 3: "num", 4: "num", 5: "num", 6: "num"})
    barras_cat = svg_barras(
        [(cat_label(k), v["of"], CATEGORIA_COLOR.get(k, "#6f42c1"), money(v["of"]))
         for k, v in cats], ancho=620)

    # matriz categoría × distrito
    mat_cat = Counter((categoria(r), r["distrito"]) for r in rows if r["distrito"])
    filas_cat_dist = [[f"<strong>{esc(cat_label(k))}</strong>"]
                      + [str(mat_cat.get((k, d), 0) or "—") for d, _ in dist]
                      + [f"<strong>{v['n']}</strong>"]
                      for k, v in cats]
    tabla_cat_dist = tabla(["Categoría"] + [d for d, _ in dist] + ["Total"],
                           filas_cat_dist, "t-datos",
                           {i: "num" for i in range(1, len(dist) + 1)})

    # ---------------- 7. Heatmap ----------------
    estados_cols = [ETIQUETA_ESTADO.get(k, k) for k, _ in est]
    datos_heat = {}
    for k, v in m["por_distrito"].items():
        for ek, ev in v["estados"].items():
            datos_heat[(k, ETIQUETA_ESTADO.get(ek, ek))] = ev
    heat = svg_heatmap([k for k, _ in dist], estados_cols, datos_heat)

    # ---------------- 8. Top obras ----------------
    top = sorted([r for r in rows if r.get("monto_oficial")],
                 key=lambda r: -r["monto_oficial"])[:12]
    filas_top = [[
        esc(r["expte"]), esc(r["distrito"]), esc(categoria(r)),
        esc(corta(r["descripcion"] or r["direccion"] or "", 78)),
        money(r["monto_oficial"]),
        money(r["monto_adjudicado"]),
        pct(r["ahorro_pct"]),
        esc(ETIQUETA_ESTADO.get(r["estado"], r["estado"])),
    ] for r in top]
    tabla_top = tabla(["Expte", "Distrito", "Categoría", "Obra", "Oficial", "Adjudicado",
                       "Ahorro", "Estado"], filas_top, "t-datos comp",
                      {4: "num", 5: "num", 6: "num"})

    # ---------------- Tabla completa ----------------
    filas_all = []
    for r in rows:
        filas_all.append([
            esc(r["expte"]), esc(r.get("concurso_compras") or "—"),
            fecha_ar(r.get("fecha_carga")), esc(r["distrito"]),
            esc(categoria(r)),
            esc(ETIQUETA_ESTADO.get(r["estado"], r["estado"])),
            esc(corta(r.get("descripcion") or "", 115)),
            money(r.get("monto_oficial")), money(r.get("monto_adjudicado")),
            pct(r.get("ahorro_pct")),
            esc(corta(r.get("contratista") or "—", 24)),
            esc(r.get("estado")),
        ])
    tabla_all = tabla(
        ["Expte", "Concurso", "Carga", "Distrito", "Categoría", "Estado", "Descripción",
         "Monto oficial", "Monto adjudicado", "Ahorro", "Contratista", "_estado"],
        filas_all, "t-datos t-all comp",
        {7: "num", 8: "num", 9: "num"})

    # ---------------- Observaciones de devolución ----------------
    obs = Counter(motivo_corto(r["observacion"]) for r in rows if r.get("observacion"))
    obs.pop("", None)
    if obs:
        li = "".join(f"<li>{esc(k)} — <strong>{v}</strong> {'obra' if v == 1 else 'obras'}</li>"
                     for k, v in obs.most_common())
        obs_html = f"<ul class='lista-obs'>{li}</ul>"
    else:
        obs_html = "<p class='vacio'>Sin observaciones registradas.</p>"

    # ---------------- Notas metodológicas ----------------
    notas = f"""
    <ul class="notas">
      <li><strong>Fuente:</strong> {esc(meta.get('archivo', 'listado de obras'))}
          ({meta.get('paginas', '?')} páginas) · extracción automática por coordenadas.</li>
      <li><strong>Unidad de análisis:</strong> obra (una fila del listado). Un expediente
          puede contener varias obras ({m['n_expedientes']} expedientes → {m['n']} obras).</li>
      <li><strong>Monto oficial / adjudicado:</strong> suma de los importes declarados.
          El <em>ahorro</em> es <code>monto oficial − monto adjudicado</code>; un valor
          negativo indica adjudicación por encima del presupuesto oficial.</li>
      <li><strong>Cobertura de la comparación:</strong> {m['n_con_adj']} de {m['n']} obras
          tienen ambos montos; {m['n'] - m['n_con_adj']} no tienen adjudicación
          (devueltas / sin adjudicar) y por eso quedan fuera de los porcentajes de ahorro.</li>
      <li><strong>Distrito:</strong> corresponde a la columna «Distrito» del listado
          ({m['n_distritos']} obras en {m['n_localidades']} distritos). Las filas con esa
          celda vacía son <strong>obras devueltas</strong> ({m['devueltas_n']}): no se le
          asignan al distrito de la fila anterior, no forman parte de ningún distrito y
          quedan fuera de los gráficos y de los porcentajes por distrito, que se calculan
          sobre las {m['n_distritos']} obras con distrito.</li>
      <li><strong>Informes por distrito:</strong> se genera un informe aparte por
          distrito ({', '.join(k for k, _ in dist)}) con el mismo criterio.</li>
      <li><strong>MMTO:</strong> las filas con código MMTO son intervenciones de
          mantenimiento, no obras de concurso.</li>
    </ul>"""

    # ---------------- CSS ----------------
    css = CSS

    # ---------------- JS (filtros + export CSV) ----------------
    js = """
    (function(){
      const inp = document.getElementById('q');
      const selD = document.getElementById('fd');
      const selE = document.getElementById('fe');
      const tbl = document.getElementById('tall');
      const cnt = document.getElementById('cnt');
      if(!tbl) return;
      const rows = Array.from(tbl.tBodies[0].rows);
      function apply(){
        const q = (inp.value||'').toLowerCase();
        const d = selD.value, e = selE.value;
        let vis = 0;
        rows.forEach(tr=>{
          const t = tr.innerText.toLowerCase();
          const ok = (!q || t.includes(q)) && (!d || tr.cells[3].innerText === d)
                     && (!e || tr.cells[11].innerText === e);
          tr.style.display = ok ? '' : 'none';
          if(ok) vis++;
        });
        if(cnt) cnt.textContent = vis + ' de ' + rows.length + ' obras';
      }
      inp.addEventListener('input', apply);
      selD.addEventListener('change', apply);
      selE.addEventListener('change', apply);
      document.getElementById('csv').addEventListener('click', ()=>{
        const rowsAll = Array.from(tbl.rows);
        const out = rowsAll.map(tr=>Array.from(tr.cells).slice(0,11)
          .map(td=>'"'+td.innerText.replace(/"/g,'""')+'"').join(';')).join('\\n');
        const blob = new Blob(['\\ufeff'+out], {type:'text/csv;charset=utf-8'});
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'obras_zona_oeste.csv';
        a.click();
      });
      apply();
    })();
    """

    distritos_opt = "".join(f'<option value="{esc(k)}">{esc(k)}</option>' for k, _ in dist)
    estados_opt = "".join(f'<option value="{esc(k)}">{esc(ETIQUETA_ESTADO.get(k, k))}</option>'
                          for k, _ in est)

    return f"""<!DOCTYPE html>
<html lang="es-AR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{esc(titulo)}</title>
<style>{css}</style>
</head>
<body>
<header class="hero">
  <div class="hero-in">
    <h1>{esc(titulo)}</h1>
    <p>Informe ejecutivo de obras · distribución por distrito, estados, montos oficiales y adjudicados</p>
    <span class="badge">Generado el {now.strftime('%d/%m/%Y %H:%M')} · {m['n']} obras · {m['n_expedientes']} expedientes</span>
  </div>
</header>

<div class="wrap">
  <div class="kpis">{kpis}</div>

  <h2 class="sec">1 · Distribución por distrito</h2>
  <div class="grid g2">
    {card("% de obras por distrito",
          f'<div class="dona-ancha">{donut_dist}</div>',
          "Participación de cada distrito sobre el total de obras del listado.")}
    {card("Monto oficial por distrito",
          svg_barras([(distrito_label(k), v["of"], DISTRITO_COLOR.get(k, PALETTE[i % len(PALETTE)]),
                       money(v["of"]))
                      for i, (k, v) in enumerate(sorted(m["por_distrito"].items(),
                                                        key=lambda kv: -kv[1]["of"]))],
                     ancho=580),
          "Importe licitado acumulado en cada distrito.")}
  </div>
  {card("Detalle por distrito", tabla_dist,
        "Cantidad, participación, montos y porcentaje de obras finalizadas.")}

  <h2 class="sec">2 · Estado de las obras</h2>
  <div class="grid g2">
    {card("% de obras por estado",
          f'<div class="grid g-donut">{donut_est}{ley_est}</div>',
          "Situación actual de cada obra según la columna «Estado».")}
    {card("Avance de gestión",
          f'<div class="grid g2" style="gap:12px">'
          f'{kpi("Finalizadas", f"{m['n_finalizadas']}", pct(share(m['n_finalizadas'], m['n'])) + " del total", "#198754")}'
          f'{kpi("En ejecución", f"{m['n_ejecucion']}", pct(share(m['n_ejecucion'], m['n'])) + " del total", "#0d6efd")}'
          f'{kpi("Devueltas", f"{m['n_devueltas']}", "concurso cerrado por ofertas elevadas", "#fd7e14")}'
          f'{kpi("Sin adjudicar", f"{m['n_sin_adj']}", "pendientes de adjudicación", "#dc3545")}'
          f'</div>',
          "Resumen de estados y motivos de devolución.")}
  </div>
  <div class="grid g2">
    {card("Detalle por estado", tabla_est + nota_dev_html)}
    {card("Motivos de devolución / cierre", obs_html,
          "Observaciones registradas en las obras devueltas.")}
  </div>
  {card("Matriz distrito × estado", heat,
        "Cantidad de obras en cada combinación. El color indica concentración. "
        "Las obras sin distrito de la celda vacía no se cuentan acá: son devueltas.")}
  {bloque_devueltas}

  <h2 class="sec">3 · Monto oficial vs. monto adjudicado</h2>
  {card("Ahorro medio por distrito",
        barras_dist_ahorro,
        f"Promedio de (oficial − adjudicado) / oficial, sólo obras con adjudicación. "
        f"Diferencia global: {money(m['dif_total'])} ({pct(m['dif_pct'])} del oficial).")}
  {card("Cómo se reparte el ahorro entre las obras",
        f'<div class="grid g3" style="gap:10px">'
        f'{kpi("Adjudicadas por debajo", str(m["n_bajo"]), "ahorro positivo", "#059669")}'
        f'{kpi("Adjudicadas por encima", str(m["n_sobre"]), "desvío negativo", "#dc2626")}'
        f'{kpi("Sin diferencia", str(m["n_igual"]), "igual al oficial", "#6b7280")}'
        f'</div>'
        f'<div class="sep"></div>'
        f'{svg_tramos}',
        f"Cada barra cuenta cuántas obras lograron ese nivel de ahorro sobre el monto oficial "
        f"({m['n_con_adj']} obras comparables).")}
  {card("Ranking de empresas con mejor ahorro",
        f'{barras_rank}<div class="sep"></div>{tabla_rank}',
        f"Empresas con {m['min_obras_ranking']} o más obras comparables, ordenadas por ahorro "
        f"promedio respecto del precio oficial.")}
  {card("Mayores desvíos", tabla_sobre,
        "Ocho obras con mayor diferencia porcentual (negativa = se adjudicó por encima del oficial).")}

  <h2 class="sec">4 · Contratistas</h2>
  <div class="grid g2">
    {card("Top 10 por monto adjudicado", barras_contr,
          f"{m['n_contratistas']} contratistas identificados en el listado.")}
    {card("Ranking por monto", tabla_contr,
          "Participación sobre el monto total adjudicado.")}
  </div>

  <h2 class="sec">5 · Evolución y composición</h2>
  {card("Obras cargadas por mes", barras_mes,
        f"Según la fecha de carga del expediente. Pico: {max(items_mes, key=lambda x: x[1])[0]} con "
        f"{max(items_mes, key=lambda x: x[1])[1]} obras." if items_mes else "")}
  {card("Inversión vs. mandatorias y Secretaría de Energía",
        f'<div class="grid g-donut">{donut_grupo}{grupo_ley}</div>' + tabla_grupo,
        "Mantenimiento (código MMTO), inversión (código de año pedido por la "
        "Distribución / ENERSA), obras mandatorias (código de año pedido por un "
        "cliente) y Secretaría de Energía: cuatro grupos que no se mezclan.")}
  <div class="grid g2">
    {card("Categoría de las obras",
          f'<div class="grid g-donut">{donut_cat}{ley_cat}</div>',
          "Mantenimiento con su detalle de podas y limpieza de traza, inversión, "
          "obras mandatorias y Secretaría de Energía.")}
    {card("Plazos de ejecución",
          f'<div class="grid g3" style="gap:10px">'
          f'{kpi("Plazo medio", f"{m['plazo_medio']:.0f} d" if m["plazo_medio"] else "—", "inicio → fin", "#17a2b8")}'
          f'{kpi("Mediana", f"{m['plazo_mediano']:.0f} d" if m["plazo_mediano"] else "—", "valor central", "#6f42c1")}'
          f'{kpi("Obras con plazo", f"{len(m['plazos'])}", "con ambas fechas", "#20c997")}'
          f'</div>'
          f'<div class="sep"></div>'
          f'{svg_barras_verticales([("≤30 d", sum(1 for d in m["plazos"] if d <= 30), "#20c997"), ("31-60 d", sum(1 for d in m["plazos"] if 30 < d <= 60), "#0d6efd"), ("61-90 d", sum(1 for d in m["plazos"] if 60 < d <= 90), "#fd7e14"), ("91-180 d", sum(1 for d in m["plazos"] if 90 < d <= 180), "#6f42c1"), (">180 d", sum(1 for d in m["plazos"] if d > 180), "#dc3545")], ancho=520, alto=180)}'
          if m["plazos"] else "",
          "Días corridos entre Fecha Inicio y Fecha Fin declaradas.")}
  </div>

  <div class="grid g2">
    {card("Monto oficial por categoría", barras_cat,
          "Importe licitado acumulado en cada categoría de obra.")}
    {card("Detalle por categoría", tabla_cat,
          "Cantidad, participación, montos y ahorro medio de cada categoría.")}
  </div>
  <div class="grid g2">
    {card("Inversión y mantenimiento por distrito", tabla_inv,
          "La inversión (obra nueva) no se mezcla con el mantenimiento (refuerzo o "
          "remodelación), las podas y las limpiezas de traza.")}
    {card("Todas las categorías por distrito", tabla_cat_dist,
          "Incluye también las obras mandatorias y las de la Secretaría de Energía.")}
  </div>

  <h2 class="sec">6 · Obras más relevantes por monto</h2>
  {card("Top 12 obras por monto oficial", tabla_top, "Ordenadas por importe oficial.")}

  <h2 class="sec">7 · Detalle completo</h2>
  {card("Listado de obras",
        f'<div class="filtros">'
        f'<input id="q" type="search" placeholder="Buscar expte, descripción, contratista…">'
        f'<select id="fd"><option value="">Todos los distritos</option>{distritos_opt}</select>'
        f'<select id="fe"><option value="">Todos los estados</option>{estados_opt}</select>'
        f'<button class="btn" id="csv">Exportar CSV</button>'
        f'<span class="contador" id="cnt"></span></div>{tabla_all}'.replace(
            '<table class="t-datos t-all comp"', '<table class="t-datos t-all comp" id="tall"'),
        "La tabla se puede filtrar por texto, distrito y estado. La columna «_estado» se oculta (sólo se usa para el filtro).")}

  <h2 class="sec">8 · Notas metodológicas</h2>
  {card("Cómo leer este informe", notas)}

  <footer>
    Informe generado automáticamente · Gerencia Zona Oeste · {now.strftime('%d/%m/%Y')}
  </footer>
</div>
<script>{js}</script>
</body>
</html>"""


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Genera el informe HTML de obras")
    ap.add_argument("-i", "--input", default="datos/obras.json")
    ap.add_argument("-o", "--output", default="informes/informe_zona_oeste.html")
    ap.add_argument("-t", "--titulo", default="Gerencia Zona Oeste · Informe de obras")
    args = ap.parse_args(argv)

    rows, meta = load(args.input)
    html = build_html(rows, meta, args.titulo)
    os.makedirs(os.path.dirname(args.output) or ".", exist_ok=True)
    with open(args.output, "w", encoding="utf-8") as fh:
        fh.write(html)
    print(f"Informe generado: {args.output}  ({len(html) / 1024:.0f} KB, {len(rows)} obras)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
