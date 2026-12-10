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

if [ ! -f "$PDF" ]; then
  echo "ERROR: no se encuentra el PDF: $PDF" >&2
  echo "Copiá el listado a datos/origen/ o pasá la ruta como argumento." >&2
  exit 1
fi

echo "==> 1/2  Extrayendo datos de: $PDF"
python3 extractor/parse_pdf.py "$PDF" -o datos

echo "==> 2/2  Generando informe"
python3 generar_informe.py -i datos/obras.json -o "$OUT"

echo
echo "Listo. Abrí el informe: $OUT"
