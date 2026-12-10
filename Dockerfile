# Informes Gerencia Zona Oeste · imagen de la app web
FROM python:3.12-slim

WORKDIR /app

# PyMuPDF no necesita dependencias de sistema extra en la wheel manylinux
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

ENV PORT=8000 HOST=0.0.0.0
EXPOSE 8000

CMD ["gunicorn", "app:app", "--bind", "0.0.0.0:8000", "--workers", "2", "--timeout", "120"]
