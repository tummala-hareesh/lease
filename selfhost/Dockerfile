# LEASE self-host API. Build context: selfhost/.
#   docker compose -f selfhost/docker-compose.yml up --build -d     (or: make selfhost)
# OCR (B6b): RapidOCR + onnxruntime with the PP-OCRv5 models, downloaded and sha256-checked at build time
# (lease_pipeline.ocr MODELS), so photos are read on this server. Without OCR (smaller image, photos abstain):
#   docker compose -f selfhost/docker-compose.yml build --build-arg EXTRAS=barcode
FROM python:3.12-slim

ARG EXTRAS=barcode,ocr
# rapidocr (default) or ocria-nano (`make fraud-check`): building with ocria-nano downloads the OCRia weights from
# LlamaIndex under their own licence. Do not publish that image.
ARG OCR_ENGINE=rapidocr
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    LEASE_OCR_MODELS=/srv/lease/models \
    LITEPARSE_MODEL_DIR=/srv/lease/liteparse \
    LEASE_OCR_ENGINE=${OCR_ENGINE}

# Tesseract (Apache-2.0) with English and French. PDF417 uses the zxing-cpp pip wheel (no system barcode library).
RUN apt-get update \
 && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-eng tesseract-ocr-fra \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /srv/lease
COPY pyproject.toml ./
COPY lease_pipeline ./lease_pipeline
COPY api ./api
RUN pip install ".[${EXTRAS}]" \
 && if echo "${EXTRAS}" | grep -q ocr; then python -m lease_pipeline.ocr --fetch; fi \
 && if [ "${OCR_ENGINE}" = ocria-nano ]; then pip install ".[ocria]" && lit models pull ocria-nano; fi

RUN useradd --create-home --uid 10001 --shell /usr/sbin/nologin lease
USER lease

EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=2).status == 200 else 1)"

CMD ["uvicorn", "api.main:app", "--host", "0.0.0.0", "--port", "8000"]
