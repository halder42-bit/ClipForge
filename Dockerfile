FROM node:22-bookworm-slim AS js
FROM python:3.11-slim-bookworm
COPY --from=js /usr/local/bin/node /usr/local/bin/node
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg fonts-dejavu-core libgomp1 libstdc++6 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY server/requirements.txt server/requirements.txt
RUN pip install --no-cache-dir -r server/requirements.txt
COPY server server
COPY dist dist
COPY VERSION VERSION
ENV DATA_DIR=/data PYTHONUNBUFFERED=1 ORT_DISABLE_TELEMETRY=1 HF_HUB_DISABLE_TELEMETRY=1
RUN useradd -m clipper && mkdir -p /data /home/clipper/.cache && chown -R clipper:clipper /data /home/clipper/.cache
USER clipper
EXPOSE 8000
CMD ["python","server/app.py"]

