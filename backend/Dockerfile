# SUMATRA API: FastAPI + live simulation loop + WebSocket stream.
# Must run as ONE process: live vehicle state is held in memory.
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PORT=8000 \
    SUMATRA_DB=/data/sumatra.db

WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt

COPY app ./app

# non-root user; /data holds the SQLite incident store (mount a persistent disk here to keep it)
RUN useradd --create-home --uid 10001 sumatra && mkdir -p /data && chown sumatra:sumatra /data
USER sumatra

EXPOSE 8000
# --workers 1 on purpose (in-memory state). Proxy headers: TLS ends at the platform's load balancer.
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT} --workers 1 --proxy-headers --forwarded-allow-ips='*'"]
