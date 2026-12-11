#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# build.sh · Pipeline completo: PDF -> datos -> informe HTML
#
#   ./build.sh                        (usa el PDF de datos/origen/)
#   ./build.sh "otro listado.pdf"     (usa otro PDF)
# ---------------------------------------------------------------------------
set -euo pipefail

cd "$(dirname "$0")"

PDF="${1:-datos/origen/Obras Gerencia Zona Oeste 2026.pdf}"
OUT="informes/informe_zona_oeste.html"
OUT_DOCX="informes/informe_zona_oeste.docx"

if [ ! -f "$PDF" ]; then
  echo "ERROR: no se encuentra el PDF: $PDF" >&2
  echo "Copiá el listado a datos/origen/ o pasá la ruta como argumento." >&2
  exit 1
fi

echo "==> 1/4  Extrayendo datos de: $PDF"
python3 extractor/parse_pdf.py "$PDF" -o datos

echo "==> 2/4  Generando informe web (HTML)"
python3 generar_informe.py -i datos/obras.json -o "$OUT"

echo "==> 3/4  Generando informe Word (DOCX, A4)"
python3 exportar_docx.py -i datos/obras.json -o "$OUT_DOCX"

echo "==> 4/4  Generando un informe por distrito"
MPLCONFIGDIR=/tmp/mplcache python3 informes_distrito.py -i datos/obras.json -d informes/distritos

echo
echo "Listo."
echo "  · Informe web : $OUT"
echo "  · Informe Word: $OUT_DOCX"
echo "  · Por distrito : informes/distritos/informe_distrito_*.docx | .html"
echo "  · Devueltos sin distrito: informes/distritos/informe_devueltos_sin_distrito.*"
