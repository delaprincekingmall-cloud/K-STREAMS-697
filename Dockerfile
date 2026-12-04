# K STREAMS — production image for Render / Docker
# Includes Node.js, Python, yt-dlp, and ffmpeg (required for video+audio merges)

FROM node:20-bookworm-slim

# System deps: ffmpeg (merge video+audio), python3 + pip (yt-dlp)
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    ffmpeg \
    python3 \
    python3-pip \
    python3-venv \
    ca-certificates \
    curl \
  && rm -rf /var/lib/apt/lists/*

# yt-dlp (no API key required for search/download)
RUN pip3 install --no-cache-dir --break-system-packages -U yt-dlp \
  && yt-dlp --version \
  && ffmpeg -version | head -1 \
  && python3 --version

WORKDIR /app

# Install Node dependencies first (better layer cache)
COPY package.json package-lock.json* ./
RUN npm install --omit=dev

# Application source
COPY . .

# Persistent data lives on the Render disk mount; ensure dirs exist at build time
RUN mkdir -p data/youtube-downloads public/uploads

ENV NODE_ENV=production \
    PYTHON_BIN=python3 \
    YOUTUBE_DOWNLOAD_DIR=/app/data/youtube-downloads \
    PORT=10000

EXPOSE 10000

# Health: process must listen on $PORT (Render sets this)
CMD ["node", "server.js"]
