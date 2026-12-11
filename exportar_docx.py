#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
exportar_docx.py  ·  Informe de obras en Word (.docx), formato A4

Genera el mismo informe que la versión HTML pero como documento Word listo
para imprimir o enviar:

  · Hoja A4, márgenes de 2 cm
  · Encabezado: «ENERSA - Gerencia Zona Oeste (año)»
  · Pie de página: «Página X de Y»
  · Portada con los indicadores principales
  · Gráficos (matplotlib) + tablas formateadas en cada sección
  · Anexo con el detalle completo de las obras (orientación horizontal)

Uso:
    python3 exportar_docx.py                                  # datos/obras.json
    python3 exportar_docx.py -i datos/obras.json -o informes/informe.docx
    python3 exportar_docx.py --anio 2027
"""

from __future__ import annotations

import argparse
import io
import json
import os
import statistics
from collections import Counter
from datetime import datetime
from typing import Any, Iterable

import matplotlib

matplotlib.use("Agg")  # sin pantalla
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib.ticker import FuncFormatter  # noqa: E402

from docx import Document  # noqa: E402
from docx.enum.section import WD_ORIENT, WD_SECTION  # noqa: E402
from docx.enum.table import WD_TABLE_ALIGNMENT  # noqa: E402
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK  # noqa: E402
from docx.oxml import OxmlElement  # noqa: E402
from docx.oxml.ns import qn  # noqa: E402
from docx.shared import Cm, Emu, Pt, RGBColor  # noqa: E402

import generar_informe as G  # noqa: E402  (métricas y formateo ya existentes)

# ---------------------------------------------------------------------------
# Constantes de estilo
# ---------------------------------------------------------------------------
AZUL = RGBColor(0x0B, 0x2A, 0x5B)
AZUL_CLARO = "DCE8FA"
GRIS_TXT = RGBColor(0x4B, 0x55, 0x63)
GRIS_FILA = "F5F7FB"
BORDE = "D6DEEA"
FUENTE = "Calibri"

PALETA = G.PALETTE
COLOR_ESTADO = G.COLOR_ESTADO
ETIQUETA_ESTADO = G.ETIQUETA_ESTADO
MESES = G.MESES
CATEGORIAS = G.CATEGORIAS
CATEGORIAS_MANTENIMIENTO = G.CATEGORIAS_MANTENIMIENTO
CATEGORIAS_DISTRIBUCION = G.CATEGORIAS_DISTRIBUCION
GRUPOS = G.GRUPOS
GRUPO_COLOR = G.GRUPO_COLOR
CATEGORIA_COLOR = G.CATEGORIA_COLOR
cat_label = G.cat_label
inv_label = G.inv_label
categoria = G.categoria
grupo = G.grupo
motivo_corto = G.motivo_corto
share = G.share


# ---------------------------------------------------------------------------
# Utilidades de formato (delegadas en generar_informe)
# ---------------------------------------------------------------------------
money = G.money
mm = G.mm
pct = G.pct


def mmatplotlib_setup() -> None:
    """Fuente y estilo comunes para todos los gráficos."""
    os.environ.setdefault("MPLCONFIGDIR", "/tmp/mplcache")
    plt.rcParams.update({
        "font.family": "DejaVu Sans",
        "font.size": 11,
        "axes.edgecolor": "#D6DEEA",
        "axes.labelcolor": "#4B5563",
        "text.color": "#1C2333",
        "xtick.color": "#6B7280",
        "ytick.color": "#6B7280",
        "axes.grid": False,
        "figure.dpi": 200,
    })


def _buf() -> io.BytesIO:
    b = io.BytesIO()
    b.seek(0)
    return b


def _guardar(fig) -> io.BytesIO:
    b = io.BytesIO()
    fig.savefig(b, format="png", bbox_inches="tight", facecolor="white")
    plt.close(fig)
    b.seek(0)
    return b


# ---------------------------------------------------------------------------
# Gráficos
# ---------------------------------------------------------------------------
def graf_dona(items: list[tuple[str, float, str]], centro: str = "", sub: str = "",
              ancho: float = 7.4, leyenda: bool = True, alto: float | None = None) -> io.BytesIO:
    """Dona con el porcentaje y el valor dentro de cada porción.

    El lienzo es cuadrado (ancho × alto proporcional) para que la figura quede
    siempre encuadrada en la página, sin franjas vacías arriba ni abajo.
    """
    items = [i for i in items if i[1] > 0]
    if not items:
        return _vacio()
    alto = alto if alto is not None else ancho * 0.78
    fig, ax = plt.subplots(figsize=(ancho, alto))
    vals = [v for _, v, _ in items]
    cols = [c for _, _, c in items]
    total = sum(vals) or 1

    wedges, _ = ax.pie(
        vals, colors=cols, startangle=90, counterclock=False,
        wedgeprops=dict(width=0.44, edgecolor="white", linewidth=1.4))

    # Valor y porcentaje siempre DENTRO del anillo; la fuente se achica en las
    # porciones angostas para que no se salga. Las que no entran van a la leyenda.
    import math
    fuera = set()   # porciones angostas: su texto va a la leyenda
    for i, w in enumerate(wedges):
        sh = vals[i] / total * 100
        ang = math.radians((w.theta1 + w.theta2) / 2)
        rx, ry = 0.78 * math.cos(ang), 0.78 * math.sin(ang)
        # ancho del arco en radios de la porción (0,78 es el radio medio)
        ancho_porcion = math.radians(abs(w.theta2 - w.theta1)) * 0.78
        tam = max(6.0, min(11.0, ancho_porcion * 26))
        etiqueta = f"{sh:.1f} %".replace(".", ",")
        if tam >= 7.2:
            ax.text(rx, ry + tam * 0.0075, f"{vals[i]:.0f}".replace(".", ","), ha="center",
                    va="center", fontsize=tam, fontweight="bold", color="white")
            ax.text(rx, ry - tam * 0.0105, etiqueta, ha="center",
                    va="center", fontsize=tam * 0.78, color="white")
        elif ancho_porcion * 26 >= 7.2:
            # porción fina: sólo el porcentaje
            ax.text(rx, ry, etiqueta, ha="center", va="center",
                    fontsize=7.5, fontweight="bold", color="white")
        else:
            # Las porciones más angostas no llevan texto adentro (se encimaría):
            # el porcentaje pasa a la leyenda.
            fuera.add(i)

    if centro:
        ax.text(0, 0.06, centro, ha="center", va="center", fontsize=17, fontweight="bold",
                color="#1C2333")
    if sub:
        ax.text(0, -0.14, sub, ha="center", va="center", fontsize=8, color="#6B7280")
    if leyenda:
        ax.legend(wedges,
                  [f"{lab}  ·  {v:.0f}".replace(".", ",")
                   + (f"  ·  {v / total * 100:.1f} %".replace(".", ",") if i in fuera else "")
                   for i, (lab, v, _) in enumerate(items)],
                  loc="center left", bbox_to_anchor=(1.0, 0.5), frameon=False,
                  fontsize=11, labelspacing=1.0, handlelength=1.1, handleheight=1.1)
    ax.set_aspect("equal")
    fig.tight_layout(pad=0.3)
    return _guardar(fig)


def graf_barras_h(items: list[tuple[str, float, str, str]], titulo: str = "",
                  ancho: float = 7.2, alto: float | None = None) -> io.BytesIO:
    """items = [(etiqueta, valor, color, texto)]"""
    if not items:
        return _vacio()
    labels = [G.corta(l, 30) for l, _, _, _ in items]
    vals = [v for _, v, _, _ in items]
    cols = [c for _, _, c, _ in items]
    textos = [t for _, _, _, t in items]
    # alto explícito cuando la figura se inserta grande (una barra fina por
    # categoría se ve aplastada); si no, escala con la cantidad de barras
    alto = alto or max(2.4, 0.62 * len(items) + 1.1)
    fig, ax = plt.subplots(figsize=(ancho, alto))
    y = range(len(items))
    ax.barh(list(y), vals, color=cols, height=0.62, zorder=3)
    ax.invert_yaxis()
    ax.set_yticks(list(y))
    ax.set_yticklabels(labels, fontsize=12.5)
    # sin eje: el gráfico no gasta alto en una escala que nadie usa
    ax.set_xticks([])
    ax.tick_params(axis="y", length=0)
    for sp in ("top", "right", "bottom", "left"):
        ax.spines[sp].set_visible(False)
    vmax = max(vals) or 1
    for i, (v, t) in enumerate(zip(vals, textos)):
        ax.text(v + vmax * 0.02, i, t, va="center", fontsize=12, fontweight="bold",
                color="#1C2333")
    ax.set_xlim(0, vmax * 1.42)
    if titulo:
        ax.set_title(titulo, loc="left", fontsize=10, fontweight="bold", color="#1C2333")
    return _guardar(fig)


def graf_barras_v(items: list[tuple[str, float, str]], titulo: str = "",
                  ancho: float = 7.2, sufijo: str = "",
                  alto: float = 2.9, tam: float = 10.5) -> io.BytesIO:
    if not items:
        return _vacio()
    fig, ax = plt.subplots(figsize=(ancho, alto))
    labels = [l for l, _, _ in items]
    vals = [v for _, v, _ in items]
    cols = [c for _, _, c in items]
    ax.bar(labels, vals, color=cols, width=0.62, zorder=3)
    ax.set_ylim(0, max(vals) * 1.26 if max(vals) else 1)
    ax.tick_params(axis="x", labelsize=tam)
    # con muchas etiquetas (o textos largos) se inclinan para que no se pisen
    if len(labels) > 8:
        plt.setp(ax.get_xticklabels(), rotation=35, ha="right")
    elif len(labels) > 3 and max(len(str(l)) for l in labels) > 6:
        plt.setp(ax.get_xticklabels(), rotation=22, ha="right", rotation_mode="anchor")
    ax.yaxis.grid(True, color="#EEF1F6", zorder=0)
    ax.set_axisbelow(True)
    for sp in ("top", "right", "left"):
        ax.spines[sp].set_visible(False)
    ax.spines["bottom"].set_color("#D6DEEA")
    ax.tick_params(axis="both", length=0)
    ax.yaxis.set_major_formatter(FuncFormatter(lambda v, _: f"{v:,.0f}".replace(",", ".")))
    ax.tick_params(axis="y", labelsize=tam)
    for i, v in enumerate(vals):
        ax.text(i, v, f"{v:,.0f}".replace(",", ".") + sufijo, ha="center",
                va="bottom", fontsize=tam + 0.5, fontweight="bold", color="#1C2333")
    if titulo:
        ax.set_title(titulo, loc="left", fontsize=10, fontweight="bold", color="#1C2333")
    return _guardar(fig)


def graf_comparacion(oficial: float, adjudicado: float, ancho: float = 7.0) -> io.BytesIO:
    fig, ax = plt.subplots(figsize=(ancho, 2.7))
    labels = ["Monto oficial", "Monto adjudicado", "Ahorro"]
    vals = [oficial, adjudicado, oficial - adjudicado]
    cols = ["#6F42C1", "#198754", "#FD7E14"]
    bars = ax.barh(labels, vals, color=cols, height=0.55, zorder=3)
    ax.invert_yaxis()
    ax.set_xticks([])
    ax.tick_params(axis="y", length=0, labelsize=10)
    for sp in ("top", "right", "bottom", "left"):
        ax.spines[sp].set_visible(False)
    for b, v in zip(bars, vals):
        ax.text(v, b.get_y() + b.get_height() / 2, "  $" + mm(v), va="center",
                fontsize=10, fontweight="bold", color="#1C2333")
    ax.set_xlim(0, max(vals) * 1.22)
    return _guardar(fig)


def _vacio() -> io.BytesIO:
    fig, ax = plt.subplots(figsize=(6, 1.2))
    ax.text(0.5, 0.5, "Sin datos", ha="center", va="center", color="#9AA3B2")
    ax.axis("off")
    return _guardar(fig)


# ---------------------------------------------------------------------------
# Helpers de Word
# ---------------------------------------------------------------------------
def sombrear(celda, color_hex: str) -> None:
    tcPr = celda._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), color_hex)
    tcPr.append(shd)


def bordes_tabla(tabla, color: str = BORDE) -> None:
    tbl = tabla._tbl
    tblPr = tbl.tblPr
    borders = OxmlElement("w:tblBorders")
    for lado in ("top", "left", "bottom", "right", "insideH", "insideV"):
        el = OxmlElement(f"w:{lado}")
        el.set(qn("w:val"), "single")
        el.set(qn("w:sz"), "4")
        el.set(qn("w:space"), "0")
        el.set(qn("w:color"), color)
        borders.append(el)
    tblPr.append(borders)


def sin_bordes(tabla) -> None:
    tblPr = tabla._tbl.tblPr
    borders = OxmlElement("w:tblBorders")
    for lado in ("top", "left", "bottom", "right", "insideH", "insideV"):
        el = OxmlElement(f"w:{lado}")
        el.set(qn("w:val"), "none")
        el.set(qn("w:sz"), "0")
        borders.append(el)
    tblPr.append(borders)


def ancho_columnas(tabla, anchos_cm: list[float]) -> None:
    """Fija el ancho de columnas en la grilla (lo respetan Word y LibreOffice)."""
    tabla.autofit = False
    # w:tblLayout fixed
    tblPr = tabla._tbl.tblPr
    layout = OxmlElement("w:tblLayout")
    layout.set(qn("w:type"), "fixed")
    tblPr.append(layout)
    # grilla
    grid = tabla._tbl.tblGrid
    cols = grid.findall(qn("w:gridCol"))
    for i, w in enumerate(anchos_cm):
        if i < len(cols):
            cols[i].set(qn("w:w"), str(int(w * 567)))
    # celdas
    for fila in tabla.rows:
        for i, w in enumerate(anchos_cm):
            if i < len(fila.cells):
                fila.cells[i].width = Cm(w)


def celda_texto(celda, texto: str, *, bold: bool = False, size: float = 8.5,
                color: RGBColor | None = None, align: str = "left") -> None:
    celda.text = ""
    p = celda.paragraphs[0]
    p.paragraph_format.space_before = Pt(1)
    p.paragraph_format.space_after = Pt(1)
    p.paragraph_format.line_spacing = 1.0
    p.alignment = {"left": WD_ALIGN_PARAGRAPH.LEFT,
                   "right": WD_ALIGN_PARAGRAPH.RIGHT,
                   "center": WD_ALIGN_PARAGRAPH.CENTER}[align]
    run = p.add_run(str(texto))
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.name = FUENTE
    if color is not None:
        run.font.color.rgb = color


def tabla_datos(doc, headers: list[str], filas: list[list[Any]],
                anchos: list[float] | None = None, size: float = 8.5,
                alinear: tuple[str, ...] | None = None, resaltar: bool = True,
                limite_texto: int = 38):
    """Tabla formateada: encabezado azul, filas alternadas, bordes suaves.

    El total de `anchos` no debe superar el ancho útil de la hoja (17 cm en
    vertical, 25,7 cm en horizontal)."""
    t = doc.add_table(rows=1, cols=len(headers))
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    bordes_tabla(t)
    alinear = alinear or tuple("left" for _ in headers)

    hdr = t.rows[0]
    hdr.cells[0].paragraphs[0].paragraph_format.keep_with_next = True
    # repetir el encabezado en cada página
    trPr = hdr._tr.get_or_add_trPr()
    tblHeader = OxmlElement("w:tblHeader")
    tblHeader.set(qn("w:val"), "true")
    trPr.append(tblHeader)
    cantSplit = OxmlElement("w:cantSplit")
    trPr.append(cantSplit)
    for i, h in enumerate(headers):
        c = hdr.cells[i]
        sombrear(c, AZUL_CLARO)
        celda_texto(c, h, bold=True, size=size - 0.5, color=AZUL,
                    align="right" if alinear[i] == "right" else "left")

    for n, fila in enumerate(filas):
        row = t.add_row()
        trPrRow = row._tr.get_or_add_trPr()
        trPrRow.append(OxmlElement("w:cantSplit"))
        cells = row.cells
        for i, val in enumerate(fila):
            texto = val
            lim = (limite_texto[i] if i < len(limite_texto) else limite_texto[-1]) \
                if isinstance(limite_texto, (list, tuple)) else limite_texto
            if isinstance(val, str) and lim:
                texto = G.corta(val, lim)
            celda_texto(cells[i], texto, size=size,
                        align="right" if alinear[i] == "right" else "left")
            if resaltar and n % 2 == 1:
                sombrear(cells[i], GRIS_FILA)

    if anchos:
        ancho_columnas(t, anchos)
    return t


def titulo_seccion(doc, numero: str, texto: str) -> None:
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(14)
    p.paragraph_format.space_after = Pt(2)
    p.paragraph_format.keep_with_next = True
    r = p.add_run(f"{numero} · {texto}".upper())
    r.font.size = Pt(11)
    r.font.bold = True
    r.font.name = FUENTE
    r.font.color.rgb = AZUL
    # línea inferior
    pPr = p._p.get_or_add_pPr()
    pbdr = OxmlElement("w:pBdr")
    bottom = OxmlElement("w:bottom")
    bottom.set(qn("w:val"), "single")
    bottom.set(qn("w:sz"), "8")
    bottom.set(qn("w:space"), "2")
    bottom.set(qn("w:color"), "0D6EFD")
    pbdr.append(bottom)
    pPr.append(pbdr)


def subtitulo(doc, texto: str) -> None:
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(6)
    p.paragraph_format.space_after = Pt(3)
    p.paragraph_format.keep_with_next = True
    r = p.add_run(texto)
    r.font.size = Pt(10)
    r.font.bold = True
    r.font.name = FUENTE
    r.font.color.rgb = RGBColor(0x1C, 0x23, 0x33)


def nota(doc, texto: str, size: float = 8) -> None:
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(2)
    p.paragraph_format.space_after = Pt(8)
    r = p.add_run(texto)
    r.font.size = Pt(size)
    r.font.italic = True
    r.font.name = FUENTE
    r.font.color.rgb = GRIS_TXT


def limpiar(doc) -> None:
    """Elimina párrafos vacíos consecutivos (evita páginas en blanco).

    No toca los párrafos que contienen imágenes ni saltos de página."""
    prev_vacio = False
    for p in list(doc.paragraphs):
        tiene_objeto = bool(p._p.findall(".//" + qn("w:drawing"))
                            or p._p.findall(".//" + qn("w:br")))
        vacio = not p.text.strip() and not tiene_objeto
        if vacio and prev_vacio:
            p._element.getparent().remove(p._element)
            continue
        prev_vacio = vacio


def salto(doc) -> None:
    """Salto de página sin generar páginas en blanco."""
    ultimo = doc.paragraphs[-1] if doc.paragraphs else None
    if ultimo is not None and not ultimo.text.strip():
        ultimo.add_run().add_break(WD_BREAK.PAGE)
    else:
        p = doc.add_paragraph()
        p.paragraph_format.space_after = Pt(0)
        p.add_run().add_break(WD_BREAK.PAGE)


def imagen(doc, buf: io.BytesIO, ancho_cm: float = 17.0) -> None:
    buf.seek(0)
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(4)
    p.paragraph_format.space_after = Pt(4)
    p.add_run().add_picture(buf, width=Cm(ancho_cm))


# ---------------------------------------------------------------------------
# Encabezado, pie y número de página
# ---------------------------------------------------------------------------
def _campo(parrafo, instr: str) -> None:
    """Inserta un campo de Word (por ejemplo PAGE o NUMPAGES)."""
    run = parrafo.add_run()
    fld_begin = OxmlElement("w:fldChar")
    fld_begin.set(qn("w:fldCharType"), "begin")
    instr_el = OxmlElement("w:instrText")
    instr_el.set(qn("xml:space"), "preserve")
    instr_el.text = instr
    fld_sep = OxmlElement("w:fldChar")
    fld_sep.set(qn("w:fldCharType"), "separate")
    txt = OxmlElement("w:t")
    txt.text = "1"
    fld_end = OxmlElement("w:fldChar")
    fld_end.set(qn("w:fldCharType"), "end")
    run._r.append(fld_begin)
    run._r.append(instr_el)
    run._r.append(fld_sep)
    run._r.append(txt)
    run._r.append(fld_end)


def configurar_seccion(seccion, encabezado: str, pie_izq: str,
                       horizontal: bool = False) -> None:
    """A4 + encabezado + pie con «Página X de Y»."""
    if horizontal:
        seccion.orientation = WD_ORIENT.LANDSCAPE
        seccion.page_width, seccion.page_height = Cm(29.7), Cm(21.0)
    else:
        seccion.orientation = WD_ORIENT.PORTRAIT
        seccion.page_width, seccion.page_height = Cm(21.0), Cm(29.7)
    seccion.top_margin = Cm(2.0)
    seccion.bottom_margin = Cm(1.8)
    seccion.left_margin = Cm(2.0)
    seccion.right_margin = Cm(2.0)
    seccion.header_distance = Cm(1.0)
    seccion.footer_distance = Cm(0.9)

    # --- encabezado ---
    hp = seccion.header.paragraphs[0]
    hp.text = ""
    hp.alignment = WD_ALIGN_PARAGRAPH.LEFT
    r = hp.add_run(encabezado)
    r.font.size = Pt(9)
    r.font.bold = True
    r.font.name = FUENTE
    r.font.color.rgb = AZUL
    # línea inferior del encabezado
    pPr = hp._p.get_or_add_pPr()
    pbdr = OxmlElement("w:pBdr")
    bottom = OxmlElement("w:bottom")
    bottom.set(qn("w:val"), "single")
    bottom.set(qn("w:sz"), "6")
    bottom.set(qn("w:space"), "3")
    bottom.set(qn("w:color"), "0D6EFD")
    pbdr.append(bottom)
    pPr.append(pbdr)

    # --- pie: izquierda (texto) / derecha (Página X de Y) ---
    pie = seccion.footer
    pie.is_linked_to_previous = False
    tabla_pie = pie.add_table(rows=1, cols=2, width=seccion.page_width
                              - seccion.left_margin - seccion.right_margin)
    ancho_util = Emu(seccion.page_width - seccion.left_margin
                     - seccion.right_margin).cm
    sin_bordes(tabla_pie)
    tabla_pie.autofit = False
    c_izq, c_der = tabla_pie.rows[0].cells
    c_izq.width = Cm(ancho_util * 0.6)
    c_der.width = Cm(ancho_util * 0.4)

    p_der = c_der.paragraphs[0]
    p_der.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    p_der.paragraph_format.space_after = Pt(0)
    r = p_der.add_run("Página ")
    _campo(p_der, "PAGE")
    p_der.add_run(" de ")
    _campo(p_der, "NUMPAGES")
    for run in p_der.runs:
        run.font.size = Pt(8)
        run.font.name = FUENTE
        run.font.color.rgb = GRIS_TXT

    p_izq = c_izq.paragraphs[0]
    p_izq.alignment = WD_ALIGN_PARAGRAPH.LEFT
    p_izq.paragraph_format.space_after = Pt(0)
    r = p_izq.add_run(pie_izq)
    r.font.size = Pt(8)
    r.font.name = FUENTE
    r.font.color.rgb = GRIS_TXT

    # el párrafo vacío que trae el pie por defecto se elimina visualmente
    for parrafo in pie.paragraphs:
        if not parrafo.text.strip():
            parrafo.paragraph_format.space_before = Pt(0)
            parrafo.paragraph_format.space_after = Pt(0)
            parrafo.paragraph_format.line_spacing = Pt(1)


# ---------------------------------------------------------------------------
# Documento
# ---------------------------------------------------------------------------
def detectar_anio(rows: list[dict], meta: dict, forzado: str | None = None) -> str:
    if forzado:
        return str(forzado)
    anios = Counter(r.get("anio_carga") for r in rows if r.get("anio_carga"))
    if anios:
        return anios.most_common(1)[0][0]
    m = None
    import re
    m = re.search(r"(20\d{2})", meta.get("archivo", ""))
    return m.group(1) if m else str(datetime.now().year)


def caratula(doc, m: dict, anio: str, meta: dict, titulo: str = "Informe de obras") -> None:
    """Primera página: ENERSA - Gerencia Zona Oeste - Informe (tipo de informe).

    Se usa espaciado real (space_before) y no párrafos vacíos, porque la
    limpieza final del documento elimina los párrafos en blanco.
    """
    def linea(texto: str, size: float, *, bold: bool = False, color=None,
              antes: float = 0, despues: float = 0, espaciado: float = 26.0) -> None:
        p = doc.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.space_before = Pt(antes)
        p.paragraph_format.space_after = Pt(despues)
        p.paragraph_format.line_spacing = Pt(espaciado)
        r = p.add_run(texto)
        r.font.size = Pt(size)
        r.font.bold = bold
        r.font.name = FUENTE
        r.font.color.rgb = color or RGBColor(0x1C, 0x23, 0x33)

    # Los espacios grandes se aplican de a poco: `limpiar()` recorta los
    # párrafos vacíos, así que el aire se reparte entre varios párrafos.
    linea("ENERSA", 34, bold=True, color=AZUL, antes=120)
    linea("Gerencia Zona Oeste", 22, bold=True, color=RGBColor(0x0D, 0x6E, 0xFD), despues=16)
    linea(titulo.upper(), 24, bold=True, antes=24)
    linea(f"Ejercicio {anio}", 14, color=GRIS_TXT, antes=6, despues=0)
    linea("Distritos, estados, montos oficiales y adjudicados, contratistas y plazos",
          10.5, color=GRIS_TXT, antes=120)
    linea(f"{m['n']} obras · {m['n_expedientes']} expedientes",
          11, bold=True, color=AZUL, antes=8)
    linea(f"Fuente: {meta.get('archivo', 'listado de obras')}",
          8.5, color=GRIS_TXT, antes=110)
    linea(f"Generado el {datetime.now():%d/%m/%Y}", 8.5, color=GRIS_TXT, antes=4)


def portada(doc, m: dict, anio: str, meta: dict) -> None:
    for _ in range(2):
        doc.add_paragraph()

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = p.add_run("ENERSA")
    r.font.size = Pt(26)
    r.font.bold = True
    r.font.name = FUENTE
    r.font.color.rgb = AZUL

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = p.add_run(f"Gerencia Zona Oeste ({anio})")
    r.font.size = Pt(17)
    r.font.bold = True
    r.font.name = FUENTE
    r.font.color.rgb = RGBColor(0x0D, 0x6E, 0xFD)

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(6)
    r = p.add_run("Informe de obras · distritos, estados y montos")
    r.font.size = Pt(12)
    r.font.name = FUENTE
    r.font.color.rgb = GRIS_TXT

    doc.add_paragraph()
    imagen(doc, _portada_grafico(m), 16.5)
    nota(doc, "Composición de las obras por distrito: cantidad y porcentaje de cada "
              "porción, con la referencia al costado.")
    doc.add_paragraph()

    # --- fichas de indicadores (3 x 2) ---
    fichas = [
        ("OBRAS", f"{m['n']}", f"{m['n_expedientes']} expedientes · {m['n_localidades']} distritos"),
        ("MONTO OFICIAL", money(m["tot_of"]), "valor de referencia licitado"),
        ("MONTO ADJUDICADO", money(m["tot_adj"]), f"{m['n_con_adj']} obras con adjudicación"),
        ("AHORRO TOTAL", money(m["dif_total"]), f"{pct(m['dif_pct'])} del monto oficial"),
        ("AHORRO MEDIO", pct(m["ahorro_medio"]), f"mediana {pct(m['ahorro_mediano'])} por obra"),
        ("PLAZO MEDIO", f"{m['plazo_medio']:.0f} días" if m["plazo_medio"] else "—",
         f"mediana {m['plazo_mediano']:.0f} días" if m["plazo_mediano"] else "sin datos"),
    ]
    t = doc.add_table(rows=3, cols=2)
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    sin_bordes(t)
    for i, (lab, val, det) in enumerate(fichas):
        c = t.cell(i // 2, i % 2)
        c.text = ""
        sombrear(c, "F7FAFF")
        p1 = c.paragraphs[0]
        p1.paragraph_format.space_before = Pt(5)
        p1.paragraph_format.space_after = Pt(0)
        r = p1.add_run(lab)
        r.font.size = Pt(7.5)
        r.font.bold = True
        r.font.name = FUENTE
        r.font.color.rgb = GRIS_TXT
        p2 = c.add_paragraph()
        p2.paragraph_format.space_before = Pt(1)
        p2.paragraph_format.space_after = Pt(0)
        r = p2.add_run(val)
        r.font.size = Pt(13)
        r.font.bold = True
        r.font.name = FUENTE
        r.font.color.rgb = RGBColor(0x1C, 0x23, 0x33)
        p3 = c.add_paragraph()
        p3.paragraph_format.space_before = Pt(0)
        p3.paragraph_format.space_after = Pt(6)
        r = p3.add_run(det)
        r.font.size = Pt(7.5)
        r.font.name = FUENTE
        r.font.color.rgb = GRIS_TXT
    ancho_columnas(t, [8.5, 8.5])

    doc.add_paragraph()
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = p.add_run(f"Fuente: {meta.get('archivo', 'listado de obras')} · "
                  f"generado el {datetime.now():%d/%m/%Y %H:%M}")
    r.font.size = Pt(8.5)
    r.font.name = FUENTE
    r.font.color.rgb = GRIS_TXT


DISTRITO_COLOR = {"Paraná": "#0D6EFD", "Nogoyá": "#C2410C", "María Grande": "#059669"}


def _color_distrito(nombre: str, i: int = 0) -> str:
    return DISTRITO_COLOR.get(nombre, PALETA[i % len(PALETA)])


def graf_dona_referencias(items: list[tuple[str, float, str]], centro: str = "",
                          sub: str = "", ancho: float = 6.5,
                          alto: float = 2.55) -> io.BytesIO:
    """ancho y alto están en pulgadas: la figura se inserta a ~16,5 cm de ancho,
    así que 6,5 pulgadas de lienzo dejan el texto a tamaño legible en A4."""
    """Dona con las referencias de cada distrito alrededor del anillo.

    Cada porción sale con una línea guía hasta su nombre, la cantidad de obras y
    el porcentaje, repartidas a izquierda y derecha para que no se pisen y
    siempre dentro de los márgenes de la hoja A4.
    """
    items = [i for i in items if i[1] > 0]
    if not items:
        return _vacio()
    total = sum(v for _, v, _ in items) or 1
    fig, ax = plt.subplots(figsize=(ancho, alto))
    vals = [v for _, v, _ in items]
    cols = [c for _, _, c in items]
    wedges, _ = ax.pie(vals, colors=cols, startangle=90, counterclock=False,
                       radius=1.0, wedgeprops=dict(width=0.46, edgecolor="white",
                                                   linewidth=2.0))
    ax.text(0, 0.07, (centro or f"{total:,.0f}").replace(",", "."), ha="center",
            va="center", fontsize=13, fontweight="bold", color="#1C2333")
    ax.text(0, -0.17, sub, ha="center", va="center", fontsize=7.5, color="#6B7280")

    import math
    izq, der = [], []
    for w, (lab, v, c) in zip(wedges, items):
        ang = math.radians((w.theta1 + w.theta2) / 2)
        fila = (math.sin(ang) * 1.03, ang, lab, v, c)
        (der if math.cos(ang) >= 0 else izq).append(fila)
    sep = 0.22
    for lista, x_txt, ha in ((der, 1.50, "left"), (izq, -1.50, "right")):
        lista.sort(key=lambda t: t[0])
        ys, prev = [], -1.0
        for y, *_ in lista:
            y = max(y, prev + sep)
            prev = y
            ys.append(y)
        if ys and ys[-1] > 1.0:
            ys = [y - (ys[-1] - 1.0) for y in ys]
        for (y0, ang, lab, v, c), y in zip(lista, ys):
            x0, yy0 = math.cos(ang) * 0.99, math.sin(ang) * 0.99
            signo = 1 if x_txt > 0 else -1
            x_codo = 1.14 * signo
            ax.plot([x0, x_codo, x_txt - 0.10 * signo], [yy0, y, y],
                    color=c, lw=1.3, solid_capstyle="round", zorder=1)
            ax.plot([x_txt - 0.10 * signo], [y], "o", ms=3.0, color=c, zorder=2)
            texto = f"{lab} · {v:,.0f} ({v / total * 100:.1f} %)"
            texto = texto.replace(",", "X").replace(".", ",").replace("X", ".")
            ax.text(x_txt, y, texto, ha=ha, va="center", fontsize=8.2,
                    color="#334155", fontweight="bold")
    ax.set_xlim(-3.05, 3.05)
    ax.set_ylim(-1.12, 1.12)
    ax.set_aspect("equal")
    ax.axis("off")
    fig.subplots_adjust(left=0.01, right=0.99, top=0.99, bottom=0.01)
    return _guardar(fig)


def _portada_grafico(m: dict) -> io.BytesIO:
    dist = sorted(m["por_distrito"].items(), key=lambda kv: -kv[1]["n"])
    items = [(k, v["n"], _color_distrito(k, i)) for i, (k, v) in enumerate(dist)]
    return graf_dona_referencias(items, sub="obras")


def construir(rows: list[dict], meta: dict, anio: str | None = None,
              titulo: str | None = None, anexo: bool = True) -> Document:
    mmatplotlib_setup()
    m = G.metrics(rows)
    anio = detectar_anio(rows, meta, anio)
    encabezado = f"ENERSA - Gerencia Zona Oeste ({anio})"
    pie_izq = f"Informe de obras · {datetime.now():%d/%m/%Y}"

    doc = Document()

    # estilo base
    estilo = doc.styles["Normal"]
    estilo.font.name = FUENTE
    estilo.font.size = Pt(9.5)
    estilo.paragraph_format.space_after = Pt(4)

    configurar_seccion(doc.sections[0], encabezado, pie_izq)

    # ------------------------------------------------------------------
    # Carátula + portada de indicadores
    # ------------------------------------------------------------------
    caratula(doc, m, anio, meta, titulo or "Informe de obras")
    salto(doc)
    portada(doc, m, anio, meta)
    salto(doc)

    # ------------------------------------------------------------------
    # Resumen ejecutivo
    # ------------------------------------------------------------------
    titulo_seccion(doc, "1", "Resumen ejecutivo")
    dist = sorted(m["por_distrito"].items(), key=lambda kv: -kv[1]["n"])
    top = dist[0] if dist else ("—", {"n": 0})
    resumen = (
        f"El listado reúne {m['n']} obras correspondientes a {m['n_expedientes']} "
        f"expedientes: {m['n_distritos']} obras en {m['n_localidades']} distritos de la "
        f"Gerencia Zona Oeste"
        + (f" y {m['devueltas_n']} obras devueltas sin distrito asignado. " if m['devueltas_n'] else ". ") +
        f"El monto oficial total asciende a {money(m['tot_of'])} y el monto adjudicado a "
        f"{money(m['tot_adj'])}, con un ahorro global de {money(m['dif_total'])} "
        f"({pct(m['dif_pct'])} del presupuesto oficial). "
        f"El distrito con mayor cantidad de obras es {top[0]} con {top[1]['n']} obras "
        f"({pct(top[1]['n'] / m['n_distritos'] * 100 if m['n_distritos'] else 0)}). "

    )
    if m["ahorro_medio"] is not None:
        resumen += (
            f"Sobre las {m['n_con_adj']} obras con adjudicación, el ahorro promedio por obra "
            f"es de {pct(m['ahorro_medio'])} (mediana {pct(m['ahorro_mediano'])}): "
            f"{m['n_bajo']} se adjudicaron por debajo del oficial y {m['n_sobre']} por encima. "
        )
    resumen += (
        f"En cuanto al avance, {m['n_finalizadas']} obras están finalizadas "
        f"({pct(m['n_finalizadas'] / m['n'] * 100 if m['n'] else 0)}), "
        f"{m['n_ejecucion']} en ejecución, {m['n_devueltas']} devueltas por ofertas elevadas "
        f"y {m['n_sin_adj']} sin adjudicar."
    )
    p = doc.add_paragraph(resumen)
    p.paragraph_format.space_after = Pt(8)
    for run in p.runs:
        run.font.size = Pt(9.5)
        run.font.name = FUENTE

    hdr = ["Indicador", "Valor", "Detalle"]
    filas = [
        ["Obras", str(m["n"]),
         f"{m['n_expedientes']} expedientes · {m['n_localidades']} distritos"
         + (f" · {m['devueltas_n']} devueltas" if m['devueltas_n'] else "")],
        ["Monto oficial", money(m["tot_of"]), "presupuesto de referencia"],
        ["Monto adjudicado", money(m["tot_adj"]), f"{m['n_con_adj']} obras con adjudicación"],
        ["Ahorro total", money(m["dif_total"]), f"{pct(m['dif_pct'])} del monto oficial"],
        ["Ahorro medio por obra", pct(m["ahorro_medio"]),
         f"mediana {pct(m['ahorro_mediano'])} · {m['n_con_adj']} obras"],
        ["Obras finalizadas", str(m["n_finalizadas"]),
         pct(m["n_finalizadas"] / m["n"] * 100 if m["n"] else 0)],
        ["Plazo medio de ejecución", f"{m['plazo_medio']:.0f} días" if m["plazo_medio"] else "—",
         f"mediana {m['plazo_mediano']:.0f} días · {len(m['plazos'])} obras"
         if m["plazo_mediano"] else "sin datos"],
    ]
    tabla_datos(doc, hdr, filas, anchos=[4.8, 3.7, 8.5],
                alinear=("left", "right", "left"), limite_texto=52)

    # ------------------------------------------------------------------
    # 2 · Distritos
    # ------------------------------------------------------------------
    titulo_seccion(doc, "2", "Obras por distrito")
    items = [(k, v["n"], _color_distrito(k, i)) for i, (k, v) in enumerate(dist)]
    if items:
        imagen(doc, graf_dona_referencias(items, centro=str(m["n_distritos"]), sub="obras",
                                         ancho=7.0, alto=2.5), 16.5)
    nota(doc, "Figura 1. Participación de cada distrito sobre el total de obras.")

    subtitulo(doc, "Detalle por distrito")
    filas = []
    for k, v in dist:
        ah = statistics.mean(v["ahorros"]) if v["ahorros"] else None
        filas.append([
            G.distrito_label(k), str(v["n"]), pct(v["n"] / m["n_distritos"] * 100 if m["n_distritos"] else 0),
            money(v["of"]), pct(v["of"] / m["tot_of"] * 100 if m["tot_of"] else 0),
            money(v["adj"]) if v["adj"] else "—",
            pct(ah) if ah is not None else "—",
            pct(v["n_fin"] / v["n"] * 100 if v["n"] else 0),
        ])
    tabla_datos(doc,
                ["Distrito", "Obras", "% obras", "Monto oficial", "% monto",
                 "Monto adjudicado", "Ahorro", "% final."],
                filas, anchos=[3.0, 1.4, 1.6, 2.9, 1.5, 2.9, 2.0, 1.7],
                alinear=("left", "right", "right", "right", "right", "right",
                         "right", "right"), size=8)
    nota(doc, "Los porcentajes de ahorro se calculan sólo sobre obras con monto adjudicado.")

    por_of = sorted(m["por_distrito"].items(), key=lambda kv: -kv[1]["of"])
    if por_of:
        imagen(doc, graf_barras_h(
            [(k, v["of"], _color_distrito(k, i), "$ " + mm(v["of"]))
             for i, (k, v) in enumerate(por_of)],
            "", 6.7, alto=0.62 * len(por_of) + 1.0), 17.0)
    nota(doc, "Figura 2. Importe licitado acumulado en cada distrito.")

    # ------------------------------------------------------------------
    # 3 · Estados
    # ------------------------------------------------------------------
    titulo_seccion(doc, "3", "Estado de las obras")
    est = sorted([(k, v) for k, v in m["por_estado"].items() if v["n"]],
                 key=lambda kv: -kv[1]["n"])
    items = [(ETIQUETA_ESTADO.get(k, k), v["n"], COLOR_ESTADO.get(k, PALETA[i % len(PALETA)]))
             for i, (k, v) in enumerate(est)]
    imagen(doc, graf_dona(items, pct(m["n_finalizadas"] / m["n"] * 100 if m["n"] else 0, 0),
                          "finalizadas", ancho=6.7, alto=2.6), 15.5)
    nota(doc, "Figura 3. Distribución de las obras según el estado informado: "
              "cantidad y porcentaje dentro de cada porción, con la referencia al costado.")

    filas = [[ETIQUETA_ESTADO.get(k, k), str(v["n"]),
              pct(v["n"] / m["n_distritos"] * 100 if m["n_distritos"] else 0), money(v["of"]),
              money(v["adj"]) if v["adj"] else "—",
              money(v["of"] - v["adj"]) if v["adj"] else "—"]
             for k, v in est]
    # Las obras devueltas sin distrito no son un distrito: fila aparte, fuera de
    # los porcentajes por distrito.
    if m["devueltas_n"] and sum(1 for r in m["devueltas"] if r["estado"] == "DEVUELTO"):
        filas.append([G.DEVUELTAS, str(m["devueltas_n"]), "—",
                      money(sum(r["monto_oficial"] or 0 for r in m["devueltas"])), "—", "—"])
    tabla_datos(doc, ["Estado", "Obras", "% obras", "Monto oficial", "Monto adjudicado", "Ahorro"],
                filas, anchos=[3.6, 1.7, 1.9, 3.4, 3.4, 3.0],
                alinear=("left", "right", "right", "right", "right", "right"),
                limite_texto=24)
    if m["devueltas_n"]:
        nota(doc, f"Las {m['devueltas_n']} obras devueltas sin distrito asignado se "
                  "informan aparte: no forman parte de ningún distrito y no inciden en "
                  "los porcentajes por distrito.")

    obs = Counter(motivo_corto(r["observacion"]) for r in rows if r.get("observacion"))
    obs.pop("", None)
    if obs:
        subtitulo(doc, "Motivos de devolución / cierre de concurso")
        for k, v in obs.most_common():
            p = doc.add_paragraph(style="List Bullet")
            p.paragraph_format.space_after = Pt(1)
            r = p.add_run(f"{k}: ")
            r.font.size = Pt(9)
            r.font.name = FUENTE
            r = p.add_run(f"{v} {'obra' if v == 1 else 'obras'}")
            r.font.size = Pt(9)
            r.font.bold = True
            r.font.name = FUENTE

    subtitulo(doc, "Matriz distrito × estado (cantidad de obras)")
    cols = [ETIQUETA_ESTADO.get(k, k) for k, _ in est]
    datos = {}
    for k, v in m["por_distrito"].items():
        for ek, ev in v["estados"].items():
            datos[(k, ETIQUETA_ESTADO.get(ek, ek))] = ev
    filas = [[G.distrito_label(k)] + [str(datos.get((k, c), 0)) for c in cols] for k, _ in dist]
    # Fila aparte con las obras devueltas (celda de distrito vacía).
    if m["devueltas_n"]:
        dev_est = Counter(r["estado"] for r in m["devueltas"])
        filas.append([G.DEVUELTAS] + [str(dev_est.get(k, 0)) for k, _ in est])
    tabla_datos(doc, ["Distrito"] + cols, filas,
                anchos=[3.4] + [round(13.6 / max(1, len(cols)), 2)] * len(cols),
                alinear=("left",) + tuple("right" for _ in cols))

    # ------------------------------------------------------------------
    # 4 · Oficial vs adjudicado
    # ------------------------------------------------------------------
    titulo_seccion(doc, "4", "Monto oficial vs. monto adjudicado")
    p = doc.add_paragraph()
    r = p.add_run(
        f"La diferencia entre el monto oficial y el adjudicado alcanza "
        f"{money(m['dif_total'])}, equivalente al {pct(m['dif_pct'])} del monto oficial "
        f"total. De las {m['n_con_adj']} obras comparables, {m['n_bajo']} se adjudicaron "
        f"por debajo del presupuesto oficial, {m['n_sobre']} por encima y {m['n_igual']} "
        f"sin diferencia.")
    r.font.size = Pt(9.5)
    r.font.name = FUENTE

    imagen(doc, graf_barras_h(
        [(k, abs(statistics.mean(v["ahorros"])) if v["ahorros"] else 0,
          "#198754", pct(statistics.mean(v["ahorros"])) if v["ahorros"] else "—")
         for k, v in sorted(m["por_distrito"].items(),
                            key=lambda kv: -(statistics.mean(kv[1]["ahorros"])
                                             if kv[1]["ahorros"] else 0)) if v["ahorros"]],
        "", 6.7, alto=0.62 * len(m["por_distrito"]) + 1.0), 17.0)
    nota(doc, "Figura 4. Promedio de (oficial − adjudicado) / oficial por distrito; "
              "cada barra lleva el porcentaje.")

    # Cómo se reparte el ahorro (reemplaza al gráfico de dispersión)
    subtitulo(doc, "Cómo se reparte el ahorro entre las obras")
    p = doc.add_paragraph()
    r = p.add_run(
        f"De las {m['n_con_adj']} obras comparables, {m['n_bajo']} se adjudicaron por debajo "
        f"del presupuesto oficial, {m['n_sobre']} por encima y {m['n_igual']} sin diferencia. "
        f"El gráfico agrupa las obras según el porcentaje de ahorro obtenido.")
    r.font.size = Pt(9.5)
    r.font.name = FUENTE
    imagen(doc, graf_barras_v(
        [(t["etiqueta"], t["n"], t["color"]) for t in m["tramos_ahorro"]],
        ancho=6.7, alto=2.6, tam=10), 16.5)
    nota(doc, "Figura 5. Cantidad de obras según el porcentaje de ahorro sobre el monto "
              "oficial (eje horizontal: tramo de ahorro; barra: cantidad de obras).")

    # Ranking de empresas con mejor ahorro
    subtitulo(doc, "Ranking de empresas con mejor ahorro")
    ranking = m["ranking_ahorro"]
    p = doc.add_paragraph()
    r = p.add_run(
        f"Empresas con {m['min_obras_ranking']} o más obras comparables, ordenadas por el "
        f"ahorro promedio respecto del precio oficial "
        f"({len(ranking)} empresas calificadas).")
    r.font.size = Pt(9.5)
    r.font.name = FUENTE
    if ranking:
        tabla_datos(doc, ["#", "Empresa", "Obras", "Ahorro medio", "Ahorro acumulado",
                          "Monto adjudicado"],
                    [[str(i + 1), G.corta(r_["contratista"], 30), str(r_["n"]),
                      pct(r_["ahorro"]), money(r_["ahorro_total"]), money(r_["adj"])]
                     for i, r_ in enumerate(ranking[:10])],
                    anchos=[0.9, 6.2, 1.7, 2.8, 3.4, 3.4],
                    alinear=("right", "left", "right", "right", "right", "right"),
                    size=8.5, limite_texto=40)
        nota(doc, "El ahorro acumulado es la suma de (oficial − adjudicado) de las obras "
                  "de la empresa.")
        imagen(doc, graf_barras_h(
            [(r_["contratista"], abs(r_["ahorro"]), PALETA[i % len(PALETA)], pct(r_["ahorro"]))
             for i, r_ in enumerate(ranking[:10])], "", 6.7,
            alto=0.5 * len(ranking[:10]) + 0.8), 16.5)
        nota(doc, "Figura 5b. Ahorro promedio por empresa respecto del precio oficial; "
                  "cada barra lleva el porcentaje.")
    else:
        p = doc.add_paragraph()
        r = p.add_run("No hay empresas con suficientes obras comparables para armar el ranking.")
        r.font.size = Pt(9.5)
        r.italic = True
        r.font.name = FUENTE

    subtitulo(doc, "Mayores desvíos (negativo = adjudicado por encima del oficial)")
    desvios = sorted([(r, r["ahorro_pct"]) for r in rows
                      if r.get("ahorro_pct") is not None], key=lambda x: x[1])[:10]
    filas = [[r["expte"], r["distrito"], G.corta(r.get("contratista") or "—", 26),
              money(r["monto_oficial"]), money(r["monto_adjudicado"]), pct(a)]
             for r, a in desvios]
    tabla_datos(doc, ["Expte", "Distrito", "Contratista", "Monto oficial",
                      "Monto adjudicado", "Desvío"],
                filas, anchos=[1.6, 2.3, 4.6, 2.9, 2.9, 1.7],
                alinear=("left", "left", "left", "right", "right", "right"),
                size=7.8, limite_texto=24)

    # ------------------------------------------------------------------
    # 5 · Contratistas
    # ------------------------------------------------------------------
    titulo_seccion(doc, "5", "Contratistas")
    por_monto = sorted(m["por_contratista"].items(), key=lambda kv: -kv[1]["adj"])[:10]
    imagen(doc, graf_barras_h(
        [(G.corta(k, 26), v["adj"], PALETA[i % len(PALETA)], "$ " + mm(v["adj"]))
         for i, (k, v) in enumerate(por_monto)],
        "", 6.7, alto=0.5 * len(por_monto) + 0.8), 17.0)
    nota(doc, f"Figura 6. Monto adjudicado por contratista (top 10 de "
              f"{m['n_contratistas']} identificados); cada barra lleva el importe en millones.")

    filas = []
    for k, v in por_monto:
        ah = statistics.mean(v["ahorros"]) if v["ahorros"] else None
        filas.append([G.corta(k, 30), str(v["n"]), money(v["adj"]),
                      pct(v["adj"] / m["tot_adj"] * 100 if m["tot_adj"] else 0),
                      pct(ah) if ah is not None else "—"])
    tabla_datos(doc, ["Contratista", "Obras", "Monto adjudicado", "% del total",
                      "Ahorro medio"],
                filas, anchos=[6.4, 1.6, 3.5, 2.3, 2.2],
                alinear=("left", "right", "right", "right", "right"),
                limite_texto=30)

    # ------------------------------------------------------------------
    # 6 · Evolución y composición
    # ------------------------------------------------------------------
    titulo_seccion(doc, "6", "Evolución y composición")
    subtitulo(doc, "Obras cargadas por mes")
    items = []
    for key in sorted(m["por_mes"]):
        y, mo = key.split("-")
        items.append((f"{MESES[int(mo) - 1]}{y[2:]}", m["por_mes"][key]["n"], "#0D6EFD"))
    imagen(doc, graf_barras_v(items, ancho=6.7, alto=2.6, tam=10), 17.0)
    nota(doc, "Figura 7. Cantidad de obras según el mes de carga del expediente.")

    # Categorías de obra: inversión (limpieza de traza, podas, mantenimiento),
    # mandatorias y Secretaría de Energía.
    cats = [(k, m["por_categoria"][k]) for k in CATEGORIAS if k in m["por_categoria"]]
    subtitulo(doc, "Categoría de las obras")
    p = doc.add_paragraph()
    r = p.add_run(
        "El código de la planilla manda: MMTO es mantenimiento (refuerzo, remodelación, "
        "reemplazo, postes, columnas, bases, fundaciones…); si en la descripción sólo "
        "aparecen poda/árboles son podas y si sólo aparecen limpieza, traza o «liberar "
        "espacio» es limpieza de traza. Un código de año (25…, 26…) es inversión si lo "
        "pidió la Distribución / ENERSA y mandatoria si lo pidió un cliente. La inversión "
        "no se mezcla con el mantenimiento y la Secretaría de Energía se informa aparte.")
    r.font.size = Pt(9.5)
    r.font.name = FUENTE
    imagen(doc, graf_dona_referencias(
        [(cat_label(k), v["n"], CATEGORIA_COLOR.get(k, "#ADB5BD")) for k, v in cats],
        centro=str(m["n"]), sub="obras", ancho=6.9, alto=2.9), 16.5)
    nota(doc, "Figura 8. Composición de las obras por categoría: cantidad y porcentaje "
              "dentro de cada porción, con la referencia al costado.")

    imagen(doc, graf_barras_h(
        [(cat_label(k), v["of"], CATEGORIA_COLOR.get(k, "#6F42C1"), money(v["of"]))
         for k, v in sorted(cats, key=lambda kv: -kv[1]["of"])], "", 6.7,
        alto=0.5 * len(cats) + 0.8), 17.0)
    nota(doc, "Figura 8b. Monto oficial por categoría de obra; cada barra lleva el importe.")

    subtitulo(doc, "Detalle por categoría")
    filas_cat = [[
        cat_label(k), str(v["n"]), pct(share(v["n"], m["n"])), money(v["of"]),
        pct(share(v["of"], m["tot_of"])), money(v["adj"] or None),
        pct(statistics.mean(v["ahorros"]) if v["ahorros"] else None),
    ] for k, v in cats]
    tabla_datos(doc, ["Categoría", "Obras", "% obras", "Monto oficial", "% monto",
                      "Monto adjudicado", "Ahorro medio"], filas_cat,
                anchos=[3.2, 1.5, 1.5, 3.2, 1.5, 3.1, 1.9],
                alinear=("left", "right", "right", "right", "right", "right", "right"),
                limite_texto=[26])

    # Inversión vs. mandatorias y Secretaría (comparación directa)
    grupos = [(k, m["por_grupo"][k]) for k in GRUPOS if k in m["por_grupo"]]
    imagen(doc, graf_dona_referencias(
        [(k, v["n"], GRUPO_COLOR.get(k, "#ADB5BD")) for k, v in grupos],
        centro=str(m["n"]), sub="obras", ancho=6.9, alto=2.6), 16.5)
    nota(doc, "Figura 8c. Mantenimiento, inversión, mandatorias y Secretaría de Energía "
              "(grupos que no se mezclan): cantidad y porcentaje en cada referencia.")
    filas_gr = [[
        k, str(v["n"]), pct(share(v["n"], m["n"])), money(v["of"]),
        pct(share(v["of"], m["tot_of"])), money(v["adj"] or None),
        pct(statistics.mean(v["ahorros"]) if v["ahorros"] else None),
    ] for k, v in grupos]
    tabla_datos(doc, ["Grupo", "Obras", "% obras", "Monto oficial", "% monto",
                      "Monto adjudicado", "Ahorro medio"], filas_gr,
                anchos=[3.2, 1.5, 1.5, 3.2, 1.5, 3.1, 1.9],
                alinear=("left", "right", "right", "right", "right", "right", "right"),
                limite_texto=[24])

    # Matriz inversión / mantenimiento × distrito (sin mezclarlos).
    subtitulo(doc, "Inversión y mantenimiento por distrito")
    from collections import Counter as _C
    mat_cat = _C((G.categoria(r), r["distrito"]) for r in rows)
    total_cat = _C(G.categoria(r) for r in rows)
    dists = [k for k, _ in sorted(m["por_distrito"].items(), key=lambda kv: -kv[1]["n"])]
    filas_mat = [[inv_label(k)]
                 + [str(mat_cat.get((k, d), 0) or "—") for d in dists]
                 + [str(total_cat.get(k, 0))] for k in CATEGORIAS_DISTRIBUCION]
    tabla_datos(doc, ["Categoría"] + dists + ["Total"], filas_mat,
                anchos=[4.6] + [2.6] * len(dists) + [1.8],
                alinear=("left",) + ("right",) * (len(dists) + 1))

    if m["plazos"]:
        subtitulo(doc, "Plazos de ejecución")
        p = doc.add_paragraph()
        r = p.add_run(f"Plazo medio: {m['plazo_medio']:.0f} días · mediana "
                      f"{m['plazo_mediano']:.0f} días · {len(m['plazos'])} obras con ambas "
                      f"fechas informadas (inicio y fin).")
        r.font.size = Pt(9.5)
        r.font.name = FUENTE
        tramos = [("≤ 30 d", sum(1 for d in m["plazos"] if d <= 30), "#20C997"),
                  ("31-60 d", sum(1 for d in m["plazos"] if 30 < d <= 60), "#0D6EFD"),
                  ("61-90 d", sum(1 for d in m["plazos"] if 60 < d <= 90), "#FD7E14"),
                  ("91-180 d", sum(1 for d in m["plazos"] if 90 < d <= 180), "#6F42C1"),
                  ("> 180 d", sum(1 for d in m["plazos"] if d > 180), "#DC3545")]
        imagen(doc, graf_barras_v(tramos, ancho=6.7, alto=2.5, tam=10), 16.5)
        nota(doc, "Figura 9. Cantidad de obras por rango de duración en días corridos; "
              "cada barra lleva la cantidad.")

    # ------------------------------------------------------------------
    # 7 · Obras más relevantes
    # ------------------------------------------------------------------
    titulo_seccion(doc, "7", "Obras más relevantes por monto")
    top = sorted([r for r in rows if r.get("monto_oficial")],
                 key=lambda r: -r["monto_oficial"])[:12]
    filas = [[r["expte"], r["distrito"], G.corta(r["descripcion"] or r["direccion"] or "", 70),
              money(r["monto_oficial"]), money(r["monto_adjudicado"]) if r["monto_adjudicado"] else "—",
              pct(r["ahorro_pct"]), ETIQUETA_ESTADO.get(r["estado"], r["estado"])]
             for r in top]
    tabla_datos(doc, ["Expte", "Distrito", "Obra", "Oficial", "Adjudicado", "Ahorro", "Estado"],
                filas, anchos=[1.5, 1.9, 6.2, 2.6, 2.6, 1.3, 1.9],
                alinear=("left", "left", "left", "right", "right", "right", "left"),
                size=7.5, limite_texto=62)

    # ------------------------------------------------------------------
    # 8 · Notas metodológicas
    # ------------------------------------------------------------------
    titulo_seccion(doc, "8", "Notas metodológicas")
    notas = [
        f"Fuente: {meta.get('archivo', 'listado de obras')} "
        f"({meta.get('paginas', '?')} páginas). Extracción automática por coordenadas del PDF.",
        f"Unidad de análisis: obra (una fila del listado). Un expediente puede contener "
        f"varias obras ({m['n_expedientes']} expedientes → {m['n']} obras).",
        "Monto oficial y adjudicado: suma de los importes declarados. El ahorro se calcula "
        "como monto oficial − monto adjudicado; un valor negativo indica adjudicación por "
        "encima del presupuesto oficial.",
        f"Cobertura de la comparación: {m['n_con_adj']} de {m['n']} obras tienen ambos "
        f"montos; las restantes ({m['n'] - m['n_con_adj']}) no tienen adjudicación "
        f"(devueltas o sin adjudicar) y quedan fuera de los porcentajes de ahorro.",
        "Distrito: columna «Distrito» del listado (" + ", ".join(k for k, _ in dist) + ").",
        "Obras mandatorias: las obras de concurso del listado. MMTO: las filas con código "
        "MMTO corresponden a intervenciones de mantenimiento, no a obras de concurso.",
        "Anexo: incluye el detalle completo de las obras en hoja horizontal; "
        "se puede omitir al generar el informe.",
    ]
    for n in notas:
        p = doc.add_paragraph(style="List Bullet")
        p.paragraph_format.space_after = Pt(2)
        r = p.add_run(n)
        r.font.size = Pt(9)
        r.font.name = FUENTE

    # ------------------------------------------------------------------
    # Anexo (horizontal): detalle completo — opcional
    # ------------------------------------------------------------------
    if not anexo:
        return doc
    sec = doc.add_section(WD_SECTION.NEW_PAGE)
    configurar_seccion(sec, encabezado, pie_izq, horizontal=True)
    titulo_seccion(doc, "A", "Anexo · detalle completo de obras")
    nota(doc, f"{m['n']} obras ordenadas por expediente. "
              f"Los importes se expresan en pesos.", size=8.5)

    filas = [[r["expte"], r.get("concurso_compras") or "—",
              G.fecha_ar(r.get("fecha_carga")), r["distrito"], r.get("tipo", ""),
              ETIQUETA_ESTADO.get(r["estado"], r["estado"]),
              G.corta(r.get("descripcion") or "", 95),
              money(r.get("monto_oficial")), money(r.get("monto_adjudicado")) if r.get("monto_adjudicado") else "—",
              pct(r.get("ahorro_pct")), G.corta(r.get("contratista") or "—", 24)]
             for r in rows]
    tabla_datos(doc, ["Expte", "Concurso", "Carga", "Distrito", "Tipo", "Estado",
                      "Descripción", "Oficial", "Adjudicado", "Ahorro", "Contratista"],
                filas, anchos=[1.4, 2.5, 2.0, 2.2, 2.2, 1.9, 7.5, 2.3, 2.3, 1.4, 2.9],
                alinear=("left", "left", "left", "left", "left", "left", "left",
                         "right", "right", "right", "left"), size=6.4,
                limite_texto=100)

    return doc


COLOR_TIPO_DOCX = {"Obra mandatoria": "#0D6EFD", "Mantenimiento": "#20C997"}


# ---------------------------------------------------------------------------
# API + CLI
# ---------------------------------------------------------------------------
def generar(rows: list[dict], meta: dict, anio: str | None = None,
            titulo: str | None = None, anexo: bool = True) -> io.BytesIO:
    """Devuelve el .docx en memoria."""
    doc = construir(rows, meta, anio=anio, titulo=titulo, anexo=anexo)
    limpiar(doc)
    buf = io.BytesIO()
    doc.save(buf)
    buf.seek(0)
    return buf


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Genera el informe en Word (A4)")
    ap.add_argument("-i", "--input", default="datos/obras.json")
    ap.add_argument("-o", "--output", default="informes/informe_zona_oeste.docx")
    ap.add_argument("--anio", default=None, help="año del encabezado (por defecto, el de los datos)")
    ap.add_argument("--sin-anexo", action="store_true",
                    help="omite el anexo con el detalle completo de las obras")
    args = ap.parse_args(argv)

    with open(args.input, encoding="utf-8") as fh:
        data = json.load(fh)
    rows, meta = data["obras"], data.get("meta", {})

    buf = generar(rows, meta, anio=args.anio, anexo=not args.sin_anexo)
    os.makedirs(os.path.dirname(args.output) or ".", exist_ok=True)
    with open(args.output, "wb") as fh:
        fh.write(buf.getvalue())
    print(f"Informe Word generado: {args.output} "
          f"({len(buf.getvalue()) / 1024:.0f} KB, {len(rows)} obras)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
