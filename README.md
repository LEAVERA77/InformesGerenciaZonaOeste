# Informes · Gerencia Zona Oeste

Aplicación web para generar informes de obras de la **Gerencia Zona Oeste
(ENERSA)** a partir del listado en PDF: se arrastra el archivo en el navegador,
se extraen los datos y se generan **dos informes**:

- **Informe web (HTML)**: gráficos, tablas, filtros y exportación a CSV.
- **Informe Word (.docx)**: formato A4, encabezado
  «ENERSA - Gerencia Zona Oeste (año)» y numeración de página en el pie.

```
                        ┌──► generar_informe.py  ──►  informes/informe_zona_oeste.html
PDF del listado  ──►    │
extractor/parse_pdf.py  └──► exportar_docx.py    ──►  informes/informe_zona_oeste.docx
        │
        └──► datos/obras.json + datos/obras.csv
```

## Usar la app web

```bash
python3 -m venv .venv && source .venv/bin/activate   # opcional
pip install -r requirements.txt
python app.py                                        # http://127.0.0.1:5000
```

En el navegador:

1. Arrastrás el PDF del listado (o hacés clic para elegirlo).
2. Opcional: escribís un título para el informe.
3. **Generar informe** → se muestran los indicadores principales.
4. Descargás el **informe en Word (.docx)** o abrís el **informe web**.

Además se pueden bajar los datos extraídos en **CSV** (para Excel) o **JSON**.
El procesamiento es rápido: el listado 2026 (3 páginas, 398 sub-obras) tarda
unos 5 segundos, incluyendo la generación del Word.

También se puede correr en otro puerto o en segundo plano:

```bash
PORT=8000 python app.py
```

### Endpoints

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/` | Página para cargar el PDF |
| POST | `/generar` | Recibe el PDF y genera los informes (JSON con el resumen) |
| GET | `/informe` | Informe web generado |
| GET | `/descargar/docx` | Informe Word (.docx) |
| GET | `/descargar/informe` | Informe web como archivo |
| GET | `/descargar/csv` · `/descargar/json` | Datos extraídos |
| GET | `/salud` | Estado del servicio |

### Docker

```bash
docker build -t informes-zow .
docker run -p 8000:8000 informes-zow
```

## Uso por línea de comandos

```bash
./build.sh          # extrae + genera HTML y DOCX (usa datos/origen/)
```

o paso por paso:

```bash
python3 extractor/parse_pdf.py "datos/origen/Obras Gerencia Zona Oeste 2026.pdf" -o datos
python3 generar_informe.py -i datos/obras.json -o informes/informe_zona_oeste.html
python3 exportar_docx.py   -i datos/obras.json -o informes/informe_zona_oeste.docx
```

Requisitos: Python 3.9+, `pymupdf`, `flask`, `python-docx` y `matplotlib`.
El informe HTML no necesita internet: los gráficos son SVG generados en el
servidor.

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
| 7 · Detalle completo | todas las sub-obras, con búsqueda, filtro por distrito/estado y exportación a CSV *(sólo HTML)* |
| 8 · Notas metodológicas | definiciones y cobertura de cada indicador |
| Anexo | detalle completo de las obras, en hoja horizontal *(sólo DOCX)* |

### El informe Word (.docx)

- Hoja **A4** con márgenes de 2 cm; el anexo final va en **A4 horizontal**.
- **Encabezado**: «ENERSA - Gerencia Zona Oeste (año)». El año se toma de la
  fecha de carga de las obras; se puede forzar con `--anio 2027`.
- **Pie de página**: identificación del informe a la izquierda y
  «Página X de Y» a la derecha, con campos de Word (se actualizan solos).
- Portada con las fichas de indicadores y el gráfico de distritos, y luego las
  mismas secciones del informe web con gráficos y tablas nativas de Word
  (encabezados repetidos y filas que no se cortan entre páginas).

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
├── app.py                       # app web (Flask): subir PDF y generar informes
├── templates/index.html         # interfaz de carga
├── build.sh                     # pipeline completo por consola
├── generar_informe.py           # métricas + gráficos SVG + informe HTML
├── exportar_docx.py             # informe Word A4 (encabezado + nº de página)
├── extractor/
│   └── parse_pdf.py             # PDF -> datos/obras.json + obras.csv
├── datos/
│   ├── origen/                  # PDF de entrada
│   ├── obras.json               # datos extraídos (fuente del informe)
│   └── obras.csv                # misma info en CSV (;) para Excel
├── informes/
│   ├── informe_zona_oeste.html  # informe web (autocontenido)
│   └── informe_zona_oeste.docx  # informe Word A4
├── Dockerfile · Procfile        # despliegue
└── requirements.txt
```

## Actualizar el informe

Cuando llegue un listado nuevo tenés dos caminos:

- **Web**: cargás el PDF en la página y descargás el Word regenerado.
- **Consola**: reemplazás el PDF en `datos/origen/` y corrés `./build.sh`.

En ambos casos los informes se regeneran completos con los nuevos datos.
