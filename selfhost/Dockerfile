# LEASE self-host API. Build context: selfhost/.
#   docker compose -f selfhost/docker-compose.yml up --build -d     (or: make selfhost)
# OCR models (RapidOCR + onnxruntime) are an optional extra so the default image builds fast:
#   docker compose -f selfhost/docker-compose.yml build --build-arg EXTRAS=barcode,ocr
FROM python:3.12-slim

ARG EXTRAS=barcode
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# Tesseract (Apache-2.0) with English and French. PDF417 uses the zxing-cpp pip wheel (no system barcode library).
RUN apt-get update \
 && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-eng tesseract-ocr-fra \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /srv/lease
COPY pyproject.toml ./
COPY lease_pipeline ./lease_pipeline
COPY api ./api
RUN pip install ".[${EXTRAS}]"

RUN useradd --create-home --uid 10001 --shell /usr/sbin/nologin lease
USER lease

EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=2).status == 200 else 1)"

CMD ["uvicorn", "api.main:app", "--host", "0.0.0.0", "--port", "8000"]
