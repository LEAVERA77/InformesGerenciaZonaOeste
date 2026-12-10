# Informes · Gerencia Zona Oeste

Generador de informes de obras de la **Gerencia Zona Oeste (ENERSA)** a partir
del listado en PDF: extrae los datos, calcula los indicadores y arma un
**informe HTML con gráficos** listo para abrir en el navegador.

```
PDF del listado  ──►  extractor/parse_pdf.py  ──►  datos/obras.json + obras.csv
                                                   │
                                                   └─►  generar_informe.py  ──►  informes/informe_zona_oeste.html
```

## Puesta en marcha

```bash
python3 -m venv .venv && source .venv/bin/activate   # opcional
pip install -r requirements.txt

./build.sh                       # usa datos/origen/Obras Gerencia Zona Oeste 2026.pdf
```

o paso por paso:

```bash
python3 extractor/parse_pdf.py "datos/origen/Obras Gerencia Zona Oeste 2026.pdf" -o datos
python3 generar_informe.py -i datos/obras.json -o informes/informe_zona_oeste.html
```

Requisitos: Python 3.9+ y `pymupdf`. El informe HTML **no** necesita internet
ni librerías de gráficos: los dibujos son SVG generados por el propio script.

## Qué contiene el informe

| Sección | Contenido |
|---|---|
| KPIs | obras, monto oficial, monto adjudicado, ahorro total y medio, plazo medio |
| 1 · Distritos | **% de obras por distrito** (dona), monto oficial por distrito, tabla detallada |
| 2 · Estados | **% de obras por estado**, avance de gestión, motivos de devolución, matriz distrito × estado |
| 3 · Oficial vs. Adjudicado | comparación de montos, **ahorro medio por distrito**, distribución del ahorro, dispersión monto/ahorro, mayores desvíos |
| 4 · Contratistas | top 10 por monto adjudicado, ranking con participación y ahorro medio |
| 5 · Evolución | obras cargadas por mes, tipo de intervención (particular / mantenimiento MMTO), plazos de ejecución |
| 6 · Obras relevantes | top 12 por monto oficial con su ahorro y estado |
| 7 · Detalle completo | las 398 sub-obras, con búsqueda, filtro por distrito/estado y **exportación a CSV** |
| 8 · Notas metodológicas | definiciones y cobertura de cada indicador |

## Sobre la extracción (importante)

El PDF es una tabla ancha en la que **una celda combinada (N° de Expte,
Concurso, RQM, OC, Fecha de carga) abarca varias sub-obras**. Por eso el
extractor:

1. lee las palabras con sus **coordenadas** (`page.get_text("words")`),
2. agrupa cada fila usando la columna **Código** (`25P16M04`, `MMTO`, …) como ancla,
3. propaga las celdas combinadas hacia las filas del mismo grupo.

Resultado sobre el listado 2026: **184 expedientes → 398 sub-obras**, con
distrito y estado completos en el 100 % de las filas y montos oficiales en 393.
La unidad de análisis del informe es la **sub-obra**.

Si el PDF cambia de estructura, los límites de columna están todos juntos en
`COLS` (arriba de `extractor/parse_pdf.py`) para ajustarlos en un solo lugar.

## Estructura del repositorio

```
.
├── build.sh                     # pipeline completo
├── generar_informe.py           # métricas + gráficos SVG + informe HTML
├── extractor/
│   └── parse_pdf.py             # PDF -> datos/obras.json + obras.csv
├── datos/
│   ├── origen/                  # PDF de entrada
│   ├── obras.json               # datos extraídos (fuente del informe)
│   └── obras.csv                # misma info en CSV (;) para Excel
├── informes/
│   └── informe_zona_oeste.html  # informe generado (autocontenido)
└── requirements.txt
```

## Actualizar el informe

Cuando llegue un listado nuevo, reemplazá el PDF en `datos/origen/` y volvé a
correr `./build.sh`. El informe se regenera completo con los nuevos datos.
