#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
informes_distrito.py  ·  Informes individuales por distrito (Gerencia Zona Oeste)

Toma los datos extraídos del PDF (datos/obras.json) y arma **un informe por
distrito**, filtrando por la columna «Distrito» del listado.

Regla del listado: las filas con la celda «Distrito» vacía son proyectos que
se devolvieron. No se le asignan a ningún distrito (no se heredan de la fila
anterior): van en un bloque aparte, «Devueltos sin distrito», para que no se
pierdan ni se sumen dos veces.

Uso:
    python informes_distrito.py                       # todos los distritos
    python informes_distrito.py --distrito Nogoyá
    python informes_distrito.py --formato html        # sólo HTML
    python informes_distrito.py --formato docx        # sólo Word
"""

from __future__ import annotations

import argparse
import os
import statistics
from collections import Counter
from datetime import datetime

import exportar_docx as D
import generar_informe as G
from generar_informe import card, esc, kpi, money, mm, pct, share, tabla

# Distritos del listado, en el orden de la planilla.
DISTRITOS = ["Paraná", "Nogoyá", "María Grande"]

# Etiqueta del bloque de filas con la celda de distrito vacía.
SIN_DISTRITO = "Devueltos sin distrito"


# ---------------------------------------------------------------------------
# Filtros
# ---------------------------------------------------------------------------
def clave(r: dict) -> str:
    """Distrito efectivo de una fila para el informe."""
    if r.get("distrito_vacio") or not (r.get("distrito") or "").strip():
        return SIN_DISTRITO
    return r["distrito"]


def distritos_de(rows: list[dict]) -> list[str]:
    """Distritos presentes en el listado (los del listado primero)."""
    presentes = {clave(r) for r in rows}
    orden = [d for d in DISTRITOS if d in presentes]
    orden += sorted(d for d in presentes if d not in DISTRITOS and d != SIN_DISTRITO)
    return orden


def filtrar(rows: list[dict], distrito: str) -> list[dict]:
    return [r for r in rows if clave(r) == distrito]


def slug(nombre: str) -> str:
    plano = "".join(c for c in G.norm_key(nombre) if c.isalnum() or c == " ")
    return plano.replace(" ", "_") or "distrito"


def sufijo_archivo(nombre: str) -> str:
    """«María Grande» → «maria_grande» (sin acentos, para el nombre del archivo)."""
    import unicodedata

    plano = unicodedata.normalize("NFD", nombre)
    plano = "".join(c for c in plano if unicodedata.category(c) != "Mn")
    return plano.lower().replace(" ", "_").replace(".", "")


# ---------------------------------------------------------------------------
# HTML por distrito
# ---------------------------------------------------------------------------
CSS_EXTRA = """
.nota-regla{border-left:4px solid #c2410c;background:#fff7ed;padding:10px 14px;
  border-radius:8px;font-size:13px;color:#7c2d12;margin:0 0 14px}
"""


NUM = {"Obras", "% obras", "Monto oficial", "% monto", "Monto adjudicado", "Ahorro",
       "Ahorro medio", "Oficial", "Adjudicado", "% del total"}


def _num(headers: list[str]) -> dict[int, str]:
    return {i: "num" for i, h in enumerate(headers) if h in NUM}


def _p(r: dict) -> str:
    return pct(r.get("ahorro_pct"))


def _estado(r: dict) -> str:
    return G.ETIQUETA_ESTADO.get(r["estado"], r["estado"])


def _segunda_parte(rows: list[dict], m: dict, color: str) -> str:
    """Secciones 5 a 8 del informe de un distrito (estado, categorías, obras)."""
    # ---------------- 5 · Estado de las obras ----------------
    est = sorted(m["por_estado"].items(), key=lambda kv: -kv[1]["n"])
    items_est = [(G.ETIQUETA_ESTADO.get(k, k), v["n"],
                  G.COLOR_ESTADO.get(k, G.PALETTE[i % len(G.PALETTE)]))
                 for i, (k, v) in enumerate(est)]
    donut_est = G.svg_donut(items_est, centro=pct(share(m["n_finalizadas"], m["n"]), 0),
                            sub="finalizadas")
    ley_est = G.leyenda([(c, l, f"{v} · {pct(share(v, m['n']))}")
                         for (l, v, c) in items_est])
    filas_est = [[
        f'<span class="chip" style="background:{G.COLOR_ESTADO.get(k, "#adb5bd")}">'
        f'{esc(G.ETIQUETA_ESTADO.get(k, k))}</span>',
        f"{v['n']}", pct(share(v["n"], m["n"])), money(v["of"]),
        money(v["adj"]) if v["adj"] else "—",
        money(v["of"] - v["adj"]) if v["adj"] else "—",
    ] for k, v in est]
    tabla_est = tabla(["Estado", "Obras", "% obras", "Monto oficial", "Monto adjudicado",
                       "Ahorro"], filas_est, "t-datos", {i: "num" for i in range(1, 6)})

    obs = Counter(G.motivo_corto(r.get("observacion")) for r in rows if r.get("observacion"))
    obs.pop("", None)
    obs_html = ("<ul class='lista-obs'>" + "".join(
        f"<li><strong>{esc(k)}</strong>: {v} {'obra' if v == 1 else 'obras'}</li>"
        for k, v in obs.most_common()) + "</ul>") if obs else "<p class='vacio'>Sin observaciones.</p>"

    avance = "".join([
        kpi("Finalizadas", f"{m['n_finalizadas']}",
            pct(share(m["n_finalizadas"], m["n"])) + " del distrito", "#198754"),
        kpi("En ejecución", f"{m['n_ejecucion']}",
            pct(share(m["n_ejecucion"], m["n"])) + " del distrito", "#0d6efd"),
        kpi("Devueltas", f"{m['n_devueltas']}", "concurso cerrado", "#fd7e14"),
        kpi("Sin adjudicar", f"{m['n_sin_adj']}", "pendientes", "#dc3545"),
    ])

    # ---------------- 6 · Composición ----------------
    cats = [(k, m["por_categoria"][k]) for k in G.CATEGORIAS if k in m["por_categoria"]]
    items_cat = [(k, v["n"], G.CATEGORIA_COLOR.get(k, "#adb5bd")) for k, v in cats]
    donut_cat = G.svg_donut(items_cat, centro=str(m["n"]), sub="sub-obras",
                            barras=True)
    ley_cat = G.leyenda([(c, k, f"{v['n']} obras · $ {mm(v['of'])}")
                         for (k, v), (_, _, c) in zip(cats, items_cat)])
    barras_cat = G.svg_barras(
        [(G.cat_label(k), v["of"], G.CATEGORIA_COLOR.get(k, "#6f42c1"), money(v["of"]))
         for k, v in sorted(cats, key=lambda kv: -kv[1]["of"])], ancho=560)
    filas_cat = [[
        esc(G.cat_label(k)), f'{v["n"]}', pct(share(v["n"], m["n"])), money(v["of"]),
        pct(share(v["of"], m["tot_of"])), money(v["adj"] or None),
        pct(statistics.mean(v["ahorros"]) if v["ahorros"] else None),
    ] for k, v in cats]
    tabla_cat = tabla(["Categoría", "Obras", "% obras", "Monto oficial", "% monto",
                       "Monto adjudicado", "Ahorro medio"], filas_cat, "t-datos",
                      {i: "num" for i in range(1, 7)})

    grupos = [(k, m["por_grupo"][k]) for k in G.GRUPOS if k in m["por_grupo"]]
    donut_grupo = G.svg_donut(
        [(k, v["n"], G.GRUPO_COLOR.get(k, "#adb5bd")) for k, v in grupos],
        centro=str(m["n"]), sub="obras")
    ley_grupo = G.leyenda([(G.GRUPO_COLOR.get(k, "#adb5bd"), k,
                            f"{v['n']} · {pct(share(v['n'], m['n']))}")
                           for k, v in grupos])
    filas_gru = [[
        f"<strong>{esc(k)}</strong>", str(v["n"]), pct(share(v["n"], m["n"])),
        money(v["of"]), pct(share(v["of"], m["tot_of"])), money(v["adj"] or None),
        pct(statistics.mean(v["ahorros"]) if v["ahorros"] else None),
    ] for k, v in grupos]
    tabla_gru = tabla(["Grupo", "Obras", "% obras", "Monto oficial", "% monto",
                       "Monto adjudicado", "Ahorro medio"], filas_gru, "t-datos",
                      {i: "num" for i in range(1, 7)})

    # ---------------- 7 · Obras más relevantes ----------------
    top = sorted([r for r in rows if r.get("monto_oficial")],
                 key=lambda r: -r["monto_oficial"])[:12]
    filas_top = [[
        esc(r["expte"]), esc(G.fecha_ar(r.get("fecha_carga"))),
        esc(G.corta(r.get("descripcion") or r.get("direccion") or "", 78)),
        money(r["monto_oficial"]),
        money(r["monto_adjudicado"]) if r.get("monto_adjudicado") else "—",
        pct(r.get("ahorro_pct")), esc(G.ETIQUETA_ESTADO.get(r["estado"], r["estado"])),
    ] for r in top]
    tabla_top = tabla(["Expte", "Carga", "Obra", "Oficial", "Adjudicado", "Ahorro",
                       "Estado"], filas_top, "t-datos",
                      _num(["Expte", "Carga", "Obra", "Oficial", "Adjudicado", "Ahorro",
                            "Estado"]))

    # ---------------- 8 · Notas ----------------
    notas = [
        f"Alcance: {m['n']} sub-obras de {m['n_expedientes']} expedientes con "
        f"«{esc(_d)}» en la columna «Distrito» del listado.",
        "Una misma obra de concurso puede tener varias sub-obras (una fila cada una); "
        "el conteo es por sub-obra, como en la planilla.",
        "Monto oficial y adjudicado: suma de los importes declarados. El ahorro es "
        "(oficial − adjudicado) / oficial y se calcula sólo sobre obras con adjudicación.",
        "La inversión (obra nueva) no se suma con el mantenimiento (refuerzo, podas y "
        "limpieza de traza): se informan por separado.",
        "Las filas con la celda «Distrito» vacía son proyectos devueltos: no se asignan "
        "a ningún distrito y se informan en el bloque «Devueltos sin distrito».",
    ]
    notas_html = "<ul class='lista-obs'>" + "".join(f"<li>{n}</li>" for n in notas) + "</ul>"

    return f"""
  <h2 class="sec">5 · Estado de las obras</h2>
  <div class="grid g2">
    {card("% de obras por estado", f'<div class="grid g-donut">{donut_est}{ley_est}</div>',
          "Situación de cada sub-obra del distrito según la columna «Estado».")}
    {card("Avance de gestión", f'<div class="grid g2" style="gap:12px">{avance}</div>',
          "Resumen de estados del distrito.")}
  </div>
  <div class="grid g2">
    {card("Detalle por estado", tabla_est)}
    {card("Motivos de devolución / cierre", obs_html,
          "Observaciones registradas en las obras devueltas del distrito.")}
  </div>

  <h2 class="sec">6 · Composición de las obras</h2>
  {card("Categoría de las obras", f'<div class="grid g-donut">{donut_cat}{ley_cat}</div>' +
        tabla_cat,
        "Mantenimiento (con podas y limpieza de traza), inversión, obras mandatorias y "
        "Secretaría de Energía, según el código y «Solicitado por» del listado.")}
  <div class="grid g2">
    {card("Monto oficial por categoría", barras_cat,
          "Importe licitado acumulado en cada categoría.")}
    {card("Grupos que no se mezclan",
          f'<div class="grid g-donut">{donut_grupo}{ley_grupo}</div>',
          "Mantenimiento, inversión, mandatorias y Secretaría de Energía.")}
  </div>
  {card("Detalle por grupo", tabla_gru,
        "Cantidad, participación, montos y ahorro medio de cada grupo.")}

  <h2 class="sec">7 · Obras más relevantes por monto</h2>
  {card("Top 12 obras del distrito por monto oficial", tabla_top,
        "Ordenadas por importe oficial.")}

  <h2 class="sec">8 · Notas metodológicas</h2>
  {card("Cómo leer este informe", notas_html)}
"""


_d = ""  # nombre del distrito en curso (lo usa _segunda_parte en las notas)


def build_html(rows: list[dict], meta: dict, distrito: str) -> str:
    """HTML autocontenido del informe de un distrito."""
    global _d
    _d = distrito
    m = G.metrics(rows)
    now = datetime.now()
    color = G.DISTRITO_COLOR.get(distrito, "#0d6efd")
    titulo = f"Gerencia Zona Oeste · Distrito {distrito}"

    kpis = "".join([
        kpi("Obras / sub-obras", f"{m['n']}",
            f"{m['n_expedientes']} expedientes", color),
        kpi("Monto oficial", f"$ {mm(m['tot_of'])}", f"{money(m['tot_of'])} licitados",
            "#6f42c1"),
        kpi("Monto adjudicado", f"$ {mm(m['tot_adj'])}",
            f"{m['n_con_adj']} obras con adjudicación", "#198754"),
        kpi("Ahorro total", f"$ {mm(m['dif_total'])}",
            f"{pct(m['dif_pct'])} del oficial", "#fd7e14"),
        kpi("Finalizadas", f"{m['n_finalizadas']}",
            pct(share(m["n_finalizadas"], m["n"])) + " del distrito", "#059669"),
    ])

    # 1 · Categorías (lo primero que se quiere ver en un distrito)
    cats = [(k, m["por_categoria"][k]) for k in G.CATEGORIAS if k in m["por_categoria"]]
    items_cat = [(k, v["n"], G.CATEGORIA_COLOR.get(k, "#adb5bd")) for k, v in cats]
    donut_cat = G.svg_donut(items_cat, centro=str(m["n"]), sub="sub-obras",
                                       barras=True)
    ley_cat = G.leyenda([(c, k, f"{v['n']} obras · $ {mm(v['of'])}")
                         for (k, v), (_, _, c) in zip(cats, items_cat)])
    filas_cat = [[
        f"<strong>{esc(G.cat_label(k))}</strong>", f'{v["n"]}', pct(share(v["n"], m["n"])),
        money(v["of"]), pct(share(v["of"], m["tot_of"])),
        money(v["adj"] or None),
        pct(statistics.mean(v["ahorros"]) if v["ahorros"] else None),
    ] for k, v in cats]
    tabla_cat = tabla(["Categoría", "Obras", "% obras", "Monto oficial", "% monto",
                       "Monto adjudicado", "Ahorro medio"], filas_cat, "t-datos",
                      {i: "num" for i in range(1, 7)})

    # 2 · Estados
    est = sorted(m["por_estado"].items(), key=lambda kv: -kv[1]["n"])
    items_est = [(G.ETIQUETA_ESTADO.get(k, k), v["n"],
                  G.COLOR_ESTADO.get(k, G.PALETTE[i % len(G.PALETTE)]))
                 for i, (k, v) in enumerate(est)]
    donut_est = G.svg_donut(items_est, centro=pct(share(m["n_finalizadas"], m["n"]), 0),
                            sub="finalizadas")
    ley_est = G.leyenda([(c, l, f"{v} · {pct(share(v, m['n']))}")
                         for (l, v, c) in items_est])
    filas_est = [[
        f'<span class="chip" style="background:{G.COLOR_ESTADO.get(k, "#adb5bd")}">'
        f'{esc(G.ETIQUETA_ESTADO.get(k, k))}</span>',
        f"{v['n']}", pct(share(v["n"], m["n"])), money(v["of"]),
        money(v["adj"]) if v["adj"] else "—",
        money(v["of"] - v["adj"]) if v["adj"] else "—",
    ] for k, v in est]
    tabla_est = tabla(["Estado", "Obras", "% obras", "Monto oficial", "Monto adjudicado",
                       "Ahorro"], filas_est, "t-datos", {i: "num" for i in range(1, 6)})

    # 3 · Ahorro
    con_adj = sorted([(r, r["ahorro_pct"]) for r in rows
                      if r.get("ahorro_pct") is not None], key=lambda x: x[1])
    filas_aho = [[
        esc(r["expte"]), esc(G.corta(r.get("contratista") or "—", 26)),
        money(r["monto_oficial"]), money(r["monto_adjudicado"]), pct(a),
        esc(G.ETIQUETA_ESTADO.get(r["estado"], r["estado"])),
    ] for r, a in con_adj[:10]]
    tabla_aho = tabla(["Expte", "Contratista", "Oficial", "Adjudicado", "Ahorro", "Estado"],
                      filas_aho, "t-datos",
                      _num(["Expte", "Contratista", "Oficial", "Adjudicado", "Ahorro",
                            "Estado"]))
    tramos = G.svg_barras_verticales(
        [(t["etiqueta"], t["n"], t["color"]) for t in m["tramos_ahorro"]],
        ancho=560, alto=200)

    # 4 · Contratistas
    por_monto = sorted(m["por_contratista"].items(), key=lambda kv: -kv[1]["adj"])[:10]
    barras_contr = G.svg_barras(
        [(k, v["adj"], G.PALETTE[i % len(G.PALETTE)], "$ " + mm(v["adj"]))
         for i, (k, v) in enumerate(por_monto)], ancho=560)
    filas_contr = []
    for k, v in por_monto:
        ah = statistics.mean(v["ahorros"]) if v["ahorros"] else None
        filas_contr.append([esc(G.corta(k, 30)), str(v["n"]), money(v["adj"]),
                            pct(share(v["adj"], m["tot_adj"])),
                            pct(ah) if ah is not None else "—"])
    tabla_contr = tabla(["Contratista", "Obras", "Monto adjudicado", "% del total",
                         "Ahorro medio"], filas_contr, "t-datos",
                        {i: "num" for i in range(1, 5)})

    # 5 · Evolución mensual
    items_mes = []
    for key in sorted(m["por_mes"]):
        y, mo = key.split("-")
        items_mes.append((f"{G.MESES[int(mo) - 1]}{y[2:]}", m["por_mes"][key]["n"], color))
    barras_mes = (G.svg_barras_verticales(items_mes, ancho=620, alto=220)
                  if items_mes else "<p class='vacio'>Sin fechas de carga.</p>")

    return f"""<!DOCTYPE html>
<html lang="es-AR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{esc(titulo)}</title>
<style>{G.CSS}{CSS_EXTRA}</style>
</head>
<body>
<header class="hero" style="--c:{color}">
  <div class="hero-in">
    <h1>{esc(titulo)}</h1>
    <p>Informe ejecutivo del distrito · {esc(meta.get('archivo', 'listado de obras'))}</p>
    <span class="badge">Generado el {now.strftime('%d/%m/%Y %H:%M')} · {m['n']} sub-obras · {m['n_expedientes']} expedientes</span>
  </div>
</header>

<div class="wrap">
  <p class="nota-regla"><strong>Cómo se armó este informe:</strong> se incluyen las
  {m['n']} sub-obras que tienen <strong>{esc(distrito)}</strong> en la columna
  «Distrito» del listado. Las filas con esa celda vacía son proyectos devueltos y no
  se le asignan a ningún distrito.</p>

  <div class="kpis">{kpis}</div>

  <h2 class="sec">1 · Categoría de las obras</h2>
  {card("Composición por categoría", f'<div class="grid g-donut">{donut_cat}{ley_cat}</div>{tabla_cat}',
        "El código manda: MMTO es mantenimiento (con podas y limpieza de traza cuando la "
        "descripción sólo habla de eso); un código de año pedido por la Distribución / "
        "ENERSA es inversión y mandatoria si lo pidió un cliente.")}
  <div class="grid g2">
    {card("Monto oficial por categoría",
          G.svg_barras([(G.cat_label(k), v["of"], G.CATEGORIA_COLOR.get(k, "#6f42c1"),
                         money(v["of"]))
                        for k, v in sorted(cats, key=lambda kv: -kv[1]["of"])], ancho=560),
          "Importe licitado acumulado en cada categoría del distrito.")}
    {card("Obras por mes de carga", barras_mes,
          "Cantidad de sub-obras del distrito según la fecha de carga del expediente.")}
  </div>

  <h2 class="sec">2 · Estado de las obras</h2>
  <div class="grid g2">
    {card("% de obras por estado", f'<div class="grid g-donut">{donut_est}{ley_est}</div>',
          "Situación de cada sub-obra según la columna «Estado».")}
    {card("Detalle por estado", tabla_est)}
  </div>

  <h2 class="sec">3 · Monto oficial vs. monto adjudicado</h2>
  {card("Cómo se reparte el ahorro entre las obras", tramos,
        f"{m['n_con_adj']} obras comparables · ahorro global {money(m['dif_total'])} "
        f"({pct(m['dif_pct'])} del oficial).")}
  {card("Mayores desvíos del distrito", tabla_aho,
        "Diez obras con la menor diferencia porcentual (negativa = se adjudicó por "
        "encima del oficial).")}

  <h2 class="sec">4 · Contratistas</h2>
  <div class="grid g2">
    {card("Top 10 por monto adjudicado", barras_contr,
          f"{m['n_contratistas']} contratistas en el distrito.")}
    {card("Ranking por monto", tabla_contr,
          "Participación sobre el monto adjudicado del distrito.")}
  </div>
{_segunda_parte(rows, m, color)}
  <footer>
    Informe generado automáticamente · Gerencia Zona Oeste · Distrito {esc(distrito)} ·
    {now.strftime('%d/%m/%Y')}
  </footer>
</div>
</body>
</html>"""


# ---------------------------------------------------------------------------
# DOCX por distrito
# ---------------------------------------------------------------------------
def _color(nombre: str) -> str:
    return G.DISTRITO_COLOR.get(nombre, "#0D6EFD")


def portada_distrito(doc, m: dict, anio: str, meta: dict, distrito: str) -> None:
    """Segunda página: dona de categorías del distrito + fichas de indicadores."""
    from docx.enum.table import WD_TABLE_ALIGNMENT
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.shared import Pt, RGBColor

    from docx import Document  # noqa: F401  (sólo para tipar)

    cats = [(k, m["por_categoria"][k]) for k in G.CATEGORIAS if k in m["por_categoria"]]
    for _ in range(2):
        doc.add_paragraph()

    def linea(texto: str, size: float, *, bold: bool = False, color=None,
              antes: float = 0, despues: float = 0) -> None:
        p = doc.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.space_before = Pt(antes)
        p.paragraph_format.space_after = Pt(despues)
        r = p.add_run(texto)
        r.font.size = Pt(size)
        r.font.bold = bold
        r.font.name = D.FUENTE
        r.font.color.rgb = color or RGBColor(0x1C, 0x23, 0x33)

    linea("ENERSA", 26, bold=True, color=D.AZUL)
    linea(f"Gerencia Zona Oeste ({anio})", 17, bold=True,
          color=RGBColor(0x0D, 0x6E, 0xFD))
    linea(f"Distrito {distrito} · categorías, estados y montos", 12,
          color=D.GRIS_TXT, antes=6)
    doc.add_paragraph()
    D.imagen(doc, D.graf_dona_referencias(
        [(k, v["n"], G.CATEGORIA_COLOR.get(k, "#ADB5BD")) for k, v in cats],
        sub="sub-obras", ancho=6.0, alto=2.15), 15.5)
    D.nota(doc, "Figura 0. Composición de las sub-obras del distrito por categoría.")

    fichas = [
        ("OBRAS / SUB-OBRAS", f"{m['n']}", f"{m['n_expedientes']} expedientes"),
        ("MONTO OFICIAL", money(m["tot_of"]), "valor de referencia licitado"),
        ("MONTO ADJUDICADO", money(m["tot_adj"]), f"{m['n_con_adj']} obras con adjudicación"),
        ("AHORRO TOTAL", money(m["dif_total"]), f"{pct(m['dif_pct'])} del monto oficial"),
        ("AHORRO MEDIO", pct(m["ahorro_medio"]), f"mediana {pct(m['ahorro_mediano'])} por obra"),
        ("PLAZO MEDIO", f"{m['plazo_medio']:.0f} días" if m["plazo_medio"] else "—",
         f"mediana {m['plazo_mediano']:.0f} días" if m["plazo_mediano"] else "sin datos"),
    ]
    t = doc.add_table(rows=3, cols=2)
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    D.sin_bordes(t)
    for i, (lab, val, det) in enumerate(fichas):
        c = t.cell(i // 2, i % 2)
        c.text = ""
        p = c.paragraphs[0]
        r = p.add_run(lab)
        r.font.size = Pt(7.5)
        r.font.bold = True
        r.font.name = D.FUENTE
        r.font.color.rgb = RGBColor(0x6B, 0x72, 0x80)
        p2 = c.add_paragraph()
        r = p2.add_run(val)
        r.font.size = Pt(15)
        r.font.bold = True
        r.font.name = D.FUENTE
        r.font.color.rgb = D.AZUL
        p3 = c.add_paragraph()
        r = p3.add_run(det)
        r.font.size = Pt(8)
        r.font.name = D.FUENTE
        r.font.color.rgb = D.GRIS_TXT


def construir_docx(rows: list[dict], meta: dict, distrito: str,
                   anio: str | None = None, anexo: bool = True):
    """Documento Word (A4) con el informe del distrito."""
    from collections import Counter as _C

    from docx import Document
    from docx.shared import Pt

    from docx.enum.section import WD_SECTION

    D.mmatplotlib_setup()
    m = G.metrics(rows)
    anio = D.detectar_anio(rows, meta, anio)
    color = _color(distrito)

    doc = Document()
    estilo = doc.styles["Normal"]
    estilo.font.name = D.FUENTE
    estilo.font.size = Pt(9.5)
    estilo.paragraph_format.space_after = Pt(4)

    encabezado = f"ENERSA - Gerencia Zona Oeste ({anio}) · Distrito {distrito}"
    pie_izq = f"Informe del distrito · {datetime.now():%d/%m/%Y}"
    D.configurar_seccion(doc.sections[0], encabezado, pie_izq)

    # --- carátula ---
    D.caratula(doc, m, anio, meta, f"Informe del Distrito {distrito}")
    D.salto(doc)

    # --- portada de indicadores ---
    portada_distrito(doc, m, anio, meta, distrito)
    doc.add_paragraph()
    doc.add_paragraph()

    # --- 1 · Resumen ejecutivo ---
    D.titulo_seccion(doc, "1", "Resumen ejecutivo")
    cats = [(k, m["por_categoria"][k]) for k in G.CATEGORIAS if k in m["por_categoria"]]
    top_cat = max(cats, key=lambda kv: kv[1]["n"]) if cats else ("—", {"n": 0,
                                                                      "of": 0.0})
    top_obra = max(rows, key=lambda r: r.get("monto_oficial") or 0, default=None)
    resumen = (
        f"El distrito {distrito} reúne {m['n']} sub-obras de {m['n_expedientes']} "
        f"expedientes del listado de obras de la Gerencia Zona Oeste. "
        f"El monto oficial asciende a {money(m['tot_of'])} y el adjudicado a "
        f"{money(m['tot_adj'])}, con un ahorro de {money(m['dif_total'])} "
        f"({pct(m['dif_pct'])} del oficial). "
    )
    if m["ahorro_medio"] is not None:
        resumen += (
            f"Sobre las {m['n_con_adj']} obras con adjudicación, el ahorro promedio es de "
            f"{pct(m['ahorro_medio'])} (mediana {pct(m['ahorro_mediano'])}). ")
    resumen += (
        f"La categoría con más sub-obras es {G.cat_label(top_cat[0])} "
        f"({top_cat[1]['n']}) y el avance muestra {m['n_finalizadas']} obras finalizadas "
        f"({pct(share(m['n_finalizadas'], m['n']))}), {m['n_ejecucion']} en ejecución, "
        f"{m['n_devueltas']} devueltas y {m['n_sin_adj']} sin adjudicar."
    )
    if top_obra and top_obra.get("monto_oficial"):
        resumen += (f" La obra de mayor monto oficial es la del expediente "
                    f"{top_obra['expte']} ({money(top_obra['monto_oficial'])}).")
    p = doc.add_paragraph(resumen)
    p.paragraph_format.space_after = Pt(8)
    for run in p.runs:
        run.font.size = Pt(9.5)
        run.font.name = D.FUENTE

    filas = [
        ["Obras / sub-obras", str(m["n"]), f"{m['n_expedientes']} expedientes"],
        ["Monto oficial", money(m["tot_of"]), "presupuesto de referencia"],
        ["Monto adjudicado", money(m["tot_adj"]), f"{m['n_con_adj']} obras con adjudicación"],
        ["Ahorro total", money(m["dif_total"]), f"{pct(m['dif_pct'])} del monto oficial"],
        ["Ahorro medio por obra", pct(m["ahorro_medio"]),
         f"mediana {pct(m['ahorro_mediano'])} · {m['n_con_adj']} obras"],
        ["Obras finalizadas", str(m["n_finalizadas"]),
         pct(share(m["n_finalizadas"], m["n"]))],
        ["Plazo medio de ejecución", f"{m['plazo_medio']:.0f} días" if m["plazo_medio"] else "—",
         f"mediana {m['plazo_mediano']:.0f} días · {len(m['plazos'])} obras"
         if m["plazo_mediano"] else "sin datos"],
    ]
    D.tabla_datos(doc, ["Indicador", "Valor", "Detalle"], filas, anchos=[4.8, 3.7, 8.5],
                  alinear=("left", "right", "left"), limite_texto=52)

    # --- filas con la celda vacía que no figuran como devueltas ---
    raras = [r_ for r_ in rows if r_.get("estado") != "DEVUELTO"] \
        if distrito == SIN_DISTRITO else []
    if raras:
        D.subtitulo(doc, "Para revisar: celdas de distrito vacías que no figuran como devueltas")
        D.nota(doc, f"{len(raras)} filas tienen la celda «Distrito» en blanco pero el estado "
                    f"del listado no es DEVUELTO. Se incluyen acá porque la celda está vacía; "
                    f"conviene confirmar si corresponden a un distrito.", size=8.5)
        D.tabla_datos(doc, ["Expte", "Código", "Estado", "Descripción", "Monto oficial"],
                      [[r_["expte"], r_["codigo"], r_.get("estado", ""),
                        G.corta(r_.get("descripcion") or "", 60),
                        money(r_.get("monto_oficial"))] for r_ in raras],
                      anchos=[1.9, 2.2, 2.6, 7.0, 3.3],
                      alinear=("left", "left", "left", "left", "right"),
                      size=8, limite_texto=[12, 14, 16, 58, 16])

    # --- 2 · Categorías ---
    D.titulo_seccion(doc, "2", "Categoría de las obras")
    p = doc.add_paragraph()
    r = p.add_run("El código de la planilla manda: MMTO es mantenimiento (refuerzo, "
                  "remodelación, reemplazo, postes, columnas, bases, fundaciones…); si "
                  "en la descripción sólo aparecen poda/árboles son podas y si sólo "
                  "aparecen limpieza, traza o «liberar espacio» es limpieza de traza. Un "
                  "código de año (25…, 26…) es inversión si lo pidió la Distribución / "
                  "ENERSA y mandatoria si lo pidió un cliente. La inversión no se mezcla "
                  "con el mantenimiento y la Secretaría de Energía se informa aparte.")
    r.font.size = Pt(9.5)
    r.font.name = D.FUENTE
    D.imagen(doc, D.graf_dona_referencias(
        [(k, v["n"], G.CATEGORIA_COLOR.get(k, "#ADB5BD")) for k, v in cats],
        centro=str(sum(v["n"] for k, v in cats if k in G.CATEGORIAS_MANTENIMIENTO)),
        sub="de mantenimiento", ancho=6.5, alto=2.35), 16.0)
    D.nota(doc, "Figura 1. Composición de las obras del distrito por categoría.")
    D.imagen(doc, D.graf_barras_h(
        [(G.cat_label(k), v["of"], G.CATEGORIA_COLOR.get(k, "#6F42C1"), money(v["of"]))
         for k, v in cats], "", 17.0), 17.0)
    D.nota(doc, "Figura 2. Monto oficial por categoría de obra.")

    filas_cat = [[
        G.cat_label(k), str(v["n"]), pct(share(v["n"], m["n"])), money(v["of"]),
        pct(share(v["of"], m["tot_of"])), money(v["adj"] or None),
        pct(statistics.mean(v["ahorros"]) if v["ahorros"] else None),
    ] for k, v in cats]
    D.tabla_datos(doc, ["Categoría", "Obras", "% obras", "Monto oficial", "% monto",
                        "Monto adjudicado", "Ahorro medio"], filas_cat,
                  anchos=[3.2, 1.5, 1.5, 3.2, 1.5, 3.1, 1.9],
                  alinear=("left", "right", "right", "right", "right", "right", "right"),
                  limite_texto=[26])

    # --- 3 · Estados ---
    D.titulo_seccion(doc, "3", "Estado de las obras")
    est = sorted(m["por_estado"].items(), key=lambda kv: -kv[1]["n"])
    D.imagen(doc, D.graf_dona(
        [(G.ETIQUETA_ESTADO.get(k, k), v["n"],
          G.COLOR_ESTADO.get(k, G.PALETTE[i % len(G.PALETTE)]))
         for i, (k, v) in enumerate(est)],
        pct(share(m["n_finalizadas"], m["n"]), 0), "finalizadas", ancho=8.0), 12.5)
    D.nota(doc, "Figura 3. Distribución de las sub-obras según el estado informado.")
    filas = [[G.ETIQUETA_ESTADO.get(k, k), str(v["n"]), pct(share(v["n"], m["n"])),
              money(v["of"]), money(v["adj"]) if v["adj"] else "—",
              money(v["of"] - v["adj"]) if v["adj"] else "—"] for k, v in est]
    D.tabla_datos(doc, ["Estado", "Obras", "% obras", "Monto oficial",
                        "Monto adjudicado", "Ahorro"], filas,
                  anchos=[3.6, 1.7, 1.9, 3.4, 3.4, 3.0],
                  alinear=("left", "right", "right", "right", "right", "right"),
                  limite_texto=24)

    obs = _C(G.motivo_corto(r.get("observacion")) for r in rows if r.get("observacion"))
    obs.pop("", None)
    if obs:
        D.subtitulo(doc, "Motivos de devolución / cierre de concurso")
        for k, v in obs.most_common():
            p = doc.add_paragraph(style="List Bullet")
            p.paragraph_format.space_after = Pt(1)
            r = p.add_run(f"{k}: ")
            r.font.size = Pt(9)
            r.font.name = D.FUENTE
            r = p.add_run(f"{v} {'obra' if v == 1 else 'obras'}")
            r.font.size = Pt(9)
            r.font.bold = True
            r.font.name = D.FUENTE

    # --- 4 · Montos y ahorro ---
    D.titulo_seccion(doc, "4", "Monto oficial vs. monto adjudicado")
    p = doc.add_paragraph()
    r = p.add_run(
        f"La diferencia entre el monto oficial y el adjudicado alcanza "
        f"{money(m['dif_total'])}, equivalente al {pct(m['dif_pct'])} del monto oficial. "
        f"De las {m['n_con_adj']} obras comparables, {m['n_bajo']} se adjudicaron por "
        f"debajo del presupuesto oficial, {m['n_sobre']} por encima y {m['n_igual']} sin "
        f"diferencia.")
    r.font.size = Pt(9.5)
    r.font.name = D.FUENTE
    D.imagen(doc, D.graf_barras_v(
        [(t["etiqueta"], t["n"], t["color"]) for t in m["tramos_ahorro"]],
        ancho=6.6, alto=2.5, tam=8), 15.5)
    D.nota(doc, "Figura 4. Cantidad de obras según el porcentaje de ahorro sobre el oficial.")

    desvios = sorted([(r_, r_["ahorro_pct"]) for r_ in rows
                      if r_.get("ahorro_pct") is not None], key=lambda x: x[1])[:10]
    if desvios:
        D.subtitulo(doc, "Mayores desvíos del distrito")
        D.tabla_datos(doc, ["Expte", "Contratista", "Monto oficial", "Monto adjudicado",
                            "Desvío"],
                      [[r_["expte"], G.corta(r_.get("contratista") or "—", 32),
                        money(r_["monto_oficial"]), money(r_["monto_adjudicado"]), pct(a)]
                       for r_, a in desvios],
                      anchos=[1.9, 5.6, 3.0, 3.0, 2.3],
                      alinear=("left", "left", "right", "right", "right"),
                      limite_texto=[12, 28, 12, 12, 8])

    # --- 5 · Contratistas ---
    D.titulo_seccion(doc, "5", "Contratistas del distrito")
    por_monto = sorted(m["por_contratista"].items(), key=lambda kv: -kv[1]["adj"])[:10]
    D.imagen(doc, D.graf_barras_h(
        [(k, v["adj"], G.PALETTE[i % len(G.PALETTE)], "$ " + mm(v["adj"]))
         for i, (k, v) in enumerate(por_monto)], ""), 17.0)
    D.nota(doc, f"Figura 5. {m['n_contratistas']} contratistas identificados en el distrito.")
    filas = []
    for k, v in por_monto:
        ah = statistics.mean(v["ahorros"]) if v["ahorros"] else None
        filas.append([G.corta(k, 30), str(v["n"]), money(v["adj"]),
                      pct(share(v["adj"], m["tot_adj"])), pct(ah) if ah is not None else "—"])
    D.tabla_datos(doc, ["Contratista", "Obras", "Monto adjudicado", "% del total",
                        "Ahorro medio"], filas, anchos=[6.4, 1.6, 3.5, 2.3, 2.2],
                  alinear=("left", "right", "right", "right", "right"), limite_texto=30)

    # --- 6 · Evolución ---
    D.titulo_seccion(doc, "6", "Evolución de la carga")
    items = []
    for k in sorted(m["por_mes"]):
        y, mo = k.split("-")
        items.append((f"{G.MESES[int(mo) - 1]}{y[2:]}", m["por_mes"][k]["n"], color))
    if items:
        D.imagen(doc, D.graf_barras_v(items), 17.0)
        D.nota(doc, "Figura 6. Sub-obras del distrito según la fecha de carga del expediente.")

    # --- 7 · Obras más relevantes ---
    D.titulo_seccion(doc, "7", "Obras más relevantes por monto")
    top = sorted([r_ for r_ in rows if r_.get("monto_oficial")],
                 key=lambda r_: -r_["monto_oficial"])[:12]
    D.tabla_datos(doc, ["Expte", "Carga", "Obra", "Oficial", "Adjudicado", "Ahorro",
                        "Estado"],
                  [[r_["expte"], G.fecha_ar(r_.get("fecha_carga")),
                    G.corta(r_.get("descripcion") or r_.get("direccion") or "", 62),
                    money(r_["monto_oficial"]),
                    money(r_["monto_adjudicado"]) if r_.get("monto_adjudicado") else "—",
                    pct(r_["ahorro_pct"]),
                    G.ETIQUETA_ESTADO.get(r_["estado"], r_["estado"])]
                   for r_ in top],
                  anchos=[1.5, 2.0, 6.1, 2.6, 2.6, 1.3, 1.9],
                  alinear=("left", "left", "left", "right", "right", "right", "left"),
                  size=7.5, limite_texto=60)

    # --- 8 · Notas ---
    D.titulo_seccion(doc, "8", "Notas metodológicas")
    notas = [
        f"Fuente: {meta.get('archivo', 'listado de obras')} "
        f"({meta.get('paginas', '?')} páginas). Extracción automática por coordenadas del PDF.",
        f"Alcance: las {m['n']} sub-obras que tienen «{distrito}» en la columna «Distrito» "
        f"del listado ({m['n_expedientes']} expedientes).",
        "Las filas con la celda «Distrito» vacía son proyectos devueltos: no se asignan "
        "a ningún distrito.",
        "Unidad de análisis: sub-obra (una fila del listado). Un expediente puede contener "
        "varias sub-obras.",
        "Monto oficial y adjudicado: suma de los importes declarados. El ahorro se calcula "
        "como oficial − adjudicado; un valor negativo indica adjudicación por encima del "
        "presupuesto oficial.",
        f"Cobertura de la comparación: {m['n_con_adj']} de {m['n']} sub-obras tienen ambos "
        f"montos; las restantes no tienen adjudicación y quedan fuera de los porcentajes "
        f"de ahorro.",
        "Mantenimiento, inversión, obras mandatorias y Secretaría de Energía son grupos que "
        "no se mezclan: la inversión nunca se suma con el mantenimiento.",
    ]
    for n in notas:
        p = doc.add_paragraph(style="List Bullet")
        p.paragraph_format.space_after = Pt(2)
        r = p.add_run(n)
        r.font.size = Pt(9)
        r.font.name = D.FUENTE

    # --- Anexo horizontal con el detalle del distrito ---
    if not anexo:
        return doc
    sec = doc.add_section(WD_SECTION.NEW_PAGE)
    D.configurar_seccion(sec, encabezado, pie_izq, horizontal=True)
    D.titulo_seccion(doc, "A", f"Anexo · detalle de las obras del distrito {distrito}")
    D.nota(doc, f"{m['n']} sub-obras ordenadas por expediente. Importes en pesos.", size=8.5)
    filas = [[r_["expte"], r_.get("concurso_compras") or "—",
              G.fecha_ar(r_.get("fecha_carga")), G.cat_label(G.categoria(r_)),
              G.ETIQUETA_ESTADO.get(r_["estado"], r_["estado"]),
              G.corta(r_.get("descripcion") or "", 95),
              money(r_.get("monto_oficial")),
              money(r_.get("monto_adjudicado")) if r_.get("monto_adjudicado") else "—",
              pct(r_.get("ahorro_pct")), G.corta(r_.get("contratista") or "—", 24)]
             for r_ in rows]
    D.tabla_datos(doc, ["Expte", "Concurso", "Carga", "Categoría", "Estado", "Descripción",
                        "Oficial", "Adjudicado", "Ahorro", "Contratista"], filas,
                  anchos=[1.4, 2.4, 1.9, 2.7, 1.9, 7.4, 2.3, 2.3, 1.4, 2.9],
                  alinear=("left", "left", "left", "left", "left", "left", "right",
                           "right", "right", "left"), size=6.4, limite_texto=100)
    return doc


def generar_docx(rows: list[dict], meta: dict, distrito: str, anio: str | None = None,
                 anexo: bool = True):
    """Devuelve el .docx del distrito en memoria."""
    import io

    doc = construir_docx(rows, meta, distrito, anio=anio, anexo=anexo)
    D.limpiar(doc)
    buf = io.BytesIO()
    doc.save(buf)
    buf.seek(0)
    return buf


# ---------------------------------------------------------------------------
# Bloque de devueltos sin distrito
# ---------------------------------------------------------------------------
def build_html_devueltos(rows: list[dict], meta: dict) -> str:
    """Ficha breve con las sub-obras devueltas que no tienen distrito."""
    m = G.metrics(rows)
    # La regla del listado dice que la celda vacía es un devuelto, pero hay
    # filas que la tienen vacía y figuran como FINALIZADA: se muestran aparte.
    raras = [r for r in rows if r.get("estado") != "DEVUELTO"]
    aviso = ""
    if raras:
        filas_r = [[esc(r["expte"]), esc(r["codigo"]), esc(r.get("estado", "")),
                    esc(G.corta(r.get("descripcion") or "", 70)),
                    money(r.get("monto_oficial"))] for r in raras]
        aviso = f"""
  <h2 class="sec">Para revisar</h2>
  <p class="nota-regla"><strong>{len(raras)} filas con la celda «Distrito» vacía no
  figuran como devueltas.</strong> Tienen el estado del listado y se incluyen acá porque
  la celda de distrito está en blanco; conviene confirmar si corresponden a un distrito.</p>
  {tabla(["Expte", "Código", "Estado", "Descripción", "Monto oficial"], filas_r,
         "t-datos", {4: "num"})}"""
    filas = [[esc(r["expte"]), esc(r["codigo"]), esc(G.fecha_ar(r.get("fecha_carga"))),
              esc(G.corta(r.get("descripcion") or r.get("direccion") or "", 90)),
              money(r.get("monto_oficial")),
              esc(G.motivo_corto(r.get("observacion")) or "—")]
             for r in rows]
    return f"""<!DOCTYPE html>
<html lang="es-AR">
<head>
<meta charset="utf-8"><title>Devueltos sin distrito</title>
<style>{G.CSS}{CSS_EXTRA}</style>
</head>
<body>
<header class="hero" style="--c:#c2410c">
  <div class="hero-in">
    <h1>Obras devueltas sin distrito</h1>
    <p>Filas con la celda «Distrito» vacía en el listado · Gerencia Zona Oeste</p>
    <span class="badge">{m['n']} sub-obras · {m['n_expedientes']} expedientes · {money(m['tot_of'])}</span>
  </div>
</header>
<div class="wrap">
  <p class="nota-regla"><strong>Regla:</strong> en el listado, la celda «Distrito» vacía
  corresponde a proyectos devueltos. Estas {m['n']} sub-obras no se incluyen en el
  informe de ningún distrito; se listan acá para que no se pierdan ni se cuenten dos veces.</p>
  {tabla(["Expte", "Código", "Carga", "Descripción", "Monto oficial", "Motivo"],
         filas, "t-datos", {4: "num"})}
  {aviso}
</div>
</body>
</html>"""


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------
def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Genera un informe por distrito")
    ap.add_argument("-i", "--input", default="datos/obras.json")
    ap.add_argument("-d", "--dir", default="informes/distritos")
    ap.add_argument("--distrito", action="append",
                    help="distrito a informar (se puede repetir); por defecto, todos")
    ap.add_argument("--formato", choices=["html", "docx", "ambos"], default="ambos")
    ap.add_argument("--sin-anexo", action="store_true")
    ap.add_argument("--anio", default=None)
    args = ap.parse_args(argv)

    import json

    with open(args.input, encoding="utf-8") as fh:
        data = json.load(fh)
    rows, meta = data["obras"], data.get("meta", {})

    os.makedirs(args.dir, exist_ok=True)
    elegidos = args.distrito or distritos_de(rows)
    salida = []
    for d in elegidos:
        sub = filtrar(rows, d)
        if not sub:
            print(f"  (sin obras en «{d}», se omite)")
            continue
        base = os.path.join(args.dir, f"informe_distrito_{sufijo_archivo(d)}")
        if args.formato in ("html", "ambos"):
            with open(base + ".html", "w", encoding="utf-8") as fh:
                fh.write(build_html(sub, meta, d))
            salida.append(base + ".html")
        if args.formato in ("docx", "ambos"):
            buf = generar_docx(sub, meta, d, anio=args.anio, anexo=not args.sin_anexo)
            with open(base + ".docx", "wb") as fh:
                fh.write(buf.getvalue())
            salida.append(base + ".docx")
        print(f"  {d}: {len(sub)} sub-obras")

    # Bloque de devueltos sin distrito (si hay).
    dev = filtrar(rows, SIN_DISTRITO)
    if dev:
        base = os.path.join(args.dir, "informe_devueltos_sin_distrito")
        if args.formato in ("html", "ambos"):
            with open(base + ".html", "w", encoding="utf-8") as fh:
                fh.write(build_html_devueltos(dev, meta))
            salida.append(base + ".html")
        if args.formato in ("docx", "ambos"):
            buf = generar_docx(dev, meta, "Devueltos sin distrito", anio=args.anio,
                               anexo=not args.sin_anexo)
            with open(base + ".docx", "wb") as fh:
                fh.write(buf.getvalue())
            salida.append(base + ".docx")
        print(f"  {SIN_DISTRITO}: {len(dev)} sub-obras")
        for r in dev:
            if r.get("estado") != "DEVUELTO":
                print(f"    ! {r['expte']} {r['codigo']} figura {r['estado']} "
                      f"(celda de distrito vacía)")

    print(f"Listo: {len(salida)} archivos en {args.dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
