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

echo "==> 1/3  Extrayendo datos de: $PDF"
python3 extractor/parse_pdf.py "$PDF" -o datos

echo "==> 2/3  Generando informe web (HTML)"
python3 generar_informe.py -i datos/obras.json -o "$OUT"

echo "==> 3/3  Generando informe Word (DOCX, A4)"
python3 exportar_docx.py -i datos/obras.json -o "$OUT_DOCX"

echo
echo "Listo."
echo "  · Informe web : $OUT"
echo "  · Informe Word: $OUT_DOCX"
