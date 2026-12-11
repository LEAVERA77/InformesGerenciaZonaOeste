# Informes · Gerencia Zona Oeste

Generador de informes de obras de la **Gerencia Zona Oeste (ENERSA)** a partir
del listado en PDF. Hay **dos formas de usarlo**, con el mismo resultado:

| Versión | Dónde corre | Cómo se usa |
|---|---|---|
| **Página publicada (GitHub Pages)** | 100 % en el navegador | Se abre https://leavera77.github.io/InformesGerenciaZonaOeste/, se arrastra el PDF y se descarga el informe |
| **Aplicación Flask** | En un servidor (o local) | `python app.py` y se trabaja igual, con endpoints JSON/CSV adicionales |

En ambos casos el informe incluye:

- **Informe web (HTML)**: gráficos, tablas, filtros y exportación a CSV.
- **Informe Word (.docx)**: **carátula** «ENERSA - Gerencia Zona Oeste - Informe
  de obras», hoja A4, encabezado «ENERSA - Gerencia Zona Oeste (año)» y
  numeración de página en el pie. El **anexo con el detalle completo es
  opcional**.

## Versión sin servidor (GitHub Pages)

La página publicada **no necesita backend**: el PDF se lee con `pdf.js`, los
indicadores se calculan en el propio navegador y el Word se arma con la
librería `docx`. El archivo **no se sube a ningún servidor**.

1. Abrir https://leavera77.github.io/InformesGerenciaZonaOeste/
2. Arrastrar el PDF del listado (o usar «Probar con el listado de ejemplo 2026»).
3. Revisar el resumen que aparece y elegir:
   - **Descargar informe en Word (.docx)**
   - **Ver informe web** (se abre en una pestaña nueva, con los gráficos)
   - **Descargar HTML** (archivo autocontenido para compartir)

Archivos de esta versión:

```
index.html            página de carga (servida por GitHub Pages)
web/app.js            controlador: carga del PDF, progreso y descargas
web/parse.js          extractor por coordenadas (espejo de extractor/parse_pdf.py)
web/metrics.js        indicadores y formateo (espejo de generar_informe.py)
web/informe_html.js   informe web con Chart.js
web/informe_docx.js   informe Word A4 con la librería docx
web/vendor/           pdf.js, Chart.js y docx (copias locales, sin CDN)
```

> Todo el sitio funciona sin conexión a servicios externos: las librerías están
> vendorizadas en `web/vendor/` (no se usa ningún CDN).

Para probar la página en tu computadora hace falta servirla con un servidor
estático (los módulos JavaScript no se pueden cargar desde `file://`):

```bash
python3 -m http.server 8777
# luego abrir http://127.0.0.1:8777/index.html
```

### Encabezado y pie del Word

- **Encabezado**: «ENERSA - Gerencia Zona Oeste (año)», con línea azul.
- **Pie**: identificación del informe y «Página X de Y» con campos de Word
  (`PAGE` / `NUMPAGES`), que se actualizan al abrir o imprimir el documento.
- **Hoja A4** con márgenes de 2 cm; el anexo final va en **A4 horizontal**.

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
python3 informes_distrito.py            # un informe por distrito (HTML + DOCX)
```

`build.sh` corre los cuatro pasos. `informes_distrito.py` acepta
`--distrito Nogoyá` (repetible), `--formato html|docx|ambos`, `--sin-anexo`
y `-d` para el directorio de salida.

Requisitos: Python 3.9+, `pymupdf`, `flask`, `python-docx` y `matplotlib`.
El informe HTML no necesita internet: los gráficos son SVG generados en el
servidor.

## Qué contiene el informe

| Sección | Contenido |
|---|---|
| Carátula | «ENERSA - Gerencia Zona Oeste - Informe de obras», ejercicio y fuente *(DOCX)* |
| KPIs | obras, monto oficial, monto adjudicado, ahorro total y medio, plazo medio |
| 1 · Distritos | **% de obras por distrito** (dona con valor y porcentaje en cada porción), monto oficial por distrito, tabla detallada |
| 2 · Estados | **% de obras por estado** (con valor y porcentaje en cada porción), avance de gestión, motivos de devolución, matriz distrito × estado |
| 3 · Oficial vs. Adjudicado | **ahorro medio por distrito**, **cómo se reparte el ahorro por tramos**, **ranking de empresas con mejor ahorro**, mayores desvíos |
| 4 · Contratistas | top 10 por monto adjudicado, ranking con participación y ahorro medio |
| 5 · Evolución | obras cargadas por mes, tipo de intervención (**obras mandatorias** / mantenimiento MMTO), plazos de ejecución |
| 6 · Obras relevantes | top 12 por monto oficial con su ahorro y estado |
| 7 · Detalle completo | todas las sub-obras, con búsqueda, filtro por distrito/estado y exportación a CSV *(sólo HTML)* |
| 8 · Notas metodológicas | definiciones y cobertura de cada indicador |
| Anexo | detalle completo de las obras, en hoja horizontal *(sólo DOCX, **opcional**)* |

### El informe Word (.docx)

- **Carátula** en la primera página: «ENERSA - Gerencia Zona Oeste - Informe de
  obras», con el ejercicio y la fuente.
- Hoja **A4** con márgenes de 2 cm; el anexo final va en **A4 horizontal**.
- **Anexo opcional**: en la página se destilda «Incluir el anexo…»; por consola
  se usa `--sin-anexo`; en la API, `POST /generar` con `anexo=0`.
- **Distritos**: tres casillas (Paraná, Nogoyá, María Grande) y «Los tres
  juntos». Destildando dos, el informe (HTML y Word) sale sólo con el distrito
  que queda; en la API se manda `distrito` repetido (`distrito=Paraná`).
- **Categorías de obra**: se deducen de «Solicitado por» y «Descripción»
  (ver *Clasificación de obras*).
- **Encabezado**: «ENERSA - Gerencia Zona Oeste (año)». El año se toma de la
  fecha de carga de las obras; se puede forzar con `--anio 2027`.
- **Pie de página**: identificación del informe a la izquierda y
  «Página X de Y» a la derecha, con campos de Word (se actualizan solos).
- Portada con las fichas de indicadores y el gráfico de distritos, y luego las
  mismas secciones del informe web con gráficos y tablas nativas de Word
  (encabezados repetidos y filas que no se cortan entre páginas).

### Informes por distrito

Además del informe general se genera **un informe independiente por distrito**
(Paraná, Nogoyá y María Grande), con el mismo diseño y las mismas secciones
(categorías, estados, ahorro, contratistas, evolución, obras relevantes y
anexo), más una nota con el alcance del distrito.

El filtro es la columna `Distrito` del listado. **Las filas con la celda
`Distrito` vacía son proyectos devueltos**: no se le asignan a ningún distrito
(no se heredan de la fila anterior) y se informan en un bloque aparte,
`Devueltos sin distrito`, que no se suma a los totales de ningún distrito.

- Consola: `python3 informes_distrito.py` → `informes/informe_distrito_*.docx|.html`
  y `informes/informe_devueltos_sin_distrito.*`.
- Página sin servidor: botón **«Informes por distrito»** (descarga un `.docx`
  por distrito, incluido el bloque de devueltos) y la casilla
  **«Devueltos sin distrito»** para incluirlos en el informe general.
- API Flask: `POST /generar` deja los informes en `informes/distritos/` y los
  lista en `por_distrito`; se descargan con
  `GET /distrito/<nombre>/docx|html`.

## Clasificación de obras

El **código de la columna «Código» manda**; la descripción y la columna
«Solicitado por» se usan para abrir cada grupo.

| Tipo de obra | Regla |
|---|---|
| **Mantenimiento** | el código es **MMTO** (o `MMxx`) y la descripción trae alguna de las **palabras de obra** de la lista |
| **Podas** | código MMTO y la descripción habla **sólo** de poda / podas / árbol / árboles (sin ninguna palabra de obra) |
| **Limpieza de traza** | código MMTO y la descripción habla **sólo** de limpieza, traza o «liberar espacio» (sin ninguna palabra de obra) |
| **Inversión** | código que **empieza con dos dígitos (el año: 25…, 26…)** y «Solicitado por» nombra a la Distribución |
| **Obra mandatoria** | código que empieza con dos dígitos (el año) y «Solicitado por» **no** nombra a la Distribución: la pide un cliente |
| **Secretaría de Energía** | «Solicitado por» pide la Secretaría (*Secretaría*, *Sec. de Energía*, *SE…*) |

**Palabras de obra** (las mismas para mantenimiento, inversión y mandatorias):
zanjeo, identificación, reemplazo, repintado, remodelación, remodelar, base,
bases, fundación, fundaciones, aplomar, mano de obra, poste, postes, columna,
columnas, gabinete, gabinetes, instalación, cambio, compactación, tendido,
construcción, montaje, refuerzo, reparación, reparar, potenciación,
repotenciación, vereda, contrapiso, tuneleo, túnel, normalización, acometida,
acometidas.

**Palabras de poda:** poda, podas, árbol, árboles. **De limpieza de traza:**
limpieza, traza, «liberar espacio». Una poda o una limpieza cuentan como tales
sólo si **no** aparece además ninguna palabra de obra: así una poda con
«reemplazo de postes» es mantenimiento, no poda.

**Solicitado por — Distribución:** ENERSA, Dist., Distribución (Paraná, Nogoyá,
María Grande, Ma Grande, Crespo, Victoria…), lo que incluye a los distritos
mencionados sueltos en el nombre.

### Revisión de las dudas en la web

Antes de generar el informe, la página muestra **las filas en las que la planilla
no alcanza para decidir** (código MMTO con palabras de obra y además poda o
limpieza, o filas sin descripción). Cada una se ve con su código, expediente,
distrito, «Solicitado por» y descripción, y un selector para dejar el criterio
propuesto o elegir otro. Lo elegido se aplica al informe Word y al HTML que se
descargan.

Si el comienzo de la descripción no dice nada, no se adivina: la fila queda en
revisión.

Resultado sobre el listado 2026: **Mantenimiento 78**, **Inversión 78**,
**Mandatoria 194**, **Podas 26**, **Limpieza de traza 14** y **Secretaría de
Energía 8** (total 398). El clasificador del navegador y el de Python dan
exactamente el mismo resultado sobre las 398 sub-obras.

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
├── index.html                   # versión sin servidor (GitHub Pages)
├── web/                         # JS de la versión sin servidor + librerías
├── app.py                       # app web (Flask): subir PDF y generar informes
├── templates/index.html         # interfaz de carga
├── build.sh                     # pipeline completo por consola
├── generar_informe.py           # métricas + gráficos SVG + informe HTML
├── exportar_docx.py             # informe Word A4 (encabezado + nº de página)
├── informes_distrito.py         # informe por distrito (HTML + Word)
├── extractor/
│   └── parse_pdf.py             # PDF -> datos/obras.json + obras.csv
├── datos/
│   ├── origen/                  # PDF de entrada
│   ├── obras.pdf                # copia del listado (ejemplo de la página)
│   ├── obras.json               # datos extraídos (fuente del informe)
│   └── obras.csv                # misma info en CSV (;) para Excel
├── informes/
│   ├── informe_zona_oeste.html  # informe web (autocontenido)
│   ├── informe_zona_oeste.docx  # informe Word A4
│   ├── informe_distrito_*.html|.docx        # un informe por distrito
│   └── informe_devueltos_sin_distrito.*     # celdas «Distrito» vacías
├── Dockerfile · Procfile        # despliegue
└── requirements.txt
```

## Actualizar el informe

Cuando llegue un listado nuevo tenés dos caminos:

- **Web**: cargás el PDF en la página y descargás el Word regenerado.
- **Consola**: reemplazás el PDF en `datos/origen/` y corrés `./build.sh`.

En ambos casos los informes se regeneran completos con los nuevos datos.

## Verificación de la paridad entre ambas versiones

La versión de navegador se contrastó fila por fila contra
`datos/obras.json` (generado con Python). Resultado sobre el listado 2026:

- 398 sub-obras y 184 expedientes en las dos versiones;
- monto oficial **5.048.893.635,95** y adjudicado **3.138.219.536,20** idénticos;
- distrito, estado, contratista y montos coinciden en el 100 % de las filas;
- las únicas diferencias son de espaciado en descripciones (pdf.js pega palabras
  de la misma celda) y no afectan ningún indicador.
