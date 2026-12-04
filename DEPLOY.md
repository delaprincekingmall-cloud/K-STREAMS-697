# Deploy K STREAMS on Render

The app is ready for **Render Docker** deploy. The image installs **Node 20**, **ffmpeg**, and **yt-dlp** automatically.

## Fast path (recommended)

### 1. Put the code on GitHub

```bash
cd k-streams-node
git init
git add .
git commit -m "K STREAMS ready for Render"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/k-streams.git
git push -u origin main
```

(Create an empty repo on GitHub first. Do **not** commit `node_modules` or `.env`.)

### 2. Deploy with Blueprint

1. Open [https://dashboard.render.com](https://dashboard.render.com) and sign in  
2. **New +** → **Blueprint**  
3. Connect the GitHub repo that contains `render.yaml`  
4. Apply the Blueprint  

Render will:

- Build the **Dockerfile** (ffmpeg + yt-dlp included)  
- Set env vars from `render.yaml`  
- Attach a disk at `/app/data` (when allowed on your plan)  
- Health-check `GET /healthz`  

### 3. Or deploy as a Web Service manually

1. **New +** → **Web Service** → connect the repo  
2. Settings:

| Setting | Value |
|---------|--------|
| Language / Runtime | **Docker** |
| Dockerfile path | `./Dockerfile` |
| Instance type | Free (or Starter) |
| Health check path | `/healthz` |

3. **Environment** → add:

```
NODE_ENV=production
SESSION_SECRET=<click Generate>
ADMIN_EMAIL=admin@kstreams.local
ADMIN_PASSWORD=Admin@KStreams2026!
PYTHON_BIN=python3
YOUTUBE_DOWNLOAD_DIR=/app/data/youtube-downloads
```

4. **Disks** (recommended): name `kstreams-data`, mount `/app/data`, size 1 GB  

5. **Create Web Service** → wait for the first build (several minutes)

### 4. After deploy

- Site URL: `https://k-streams-xxxx.onrender.com`  
- Admin: `/login` with `ADMIN_EMAIL` / `ADMIN_PASSWORD`  
- **Change the admin password** after first login  
- Free instances **spin down** after idle time; the first request can take ~30–60s  

## Important notes

| Topic | Detail |
|-------|--------|
| Runtime | Must be **Docker**, not plain Node (needs ffmpeg) |
| Port | App reads `process.env.PORT` (Render injects it) |
| Data | JSON DB + downloads under `/app/data` |
| Secrets | Never commit `.env`; set secrets in the Render dashboard |
| Copyright | Only stream content you have rights to use |

## Local Docker test

```bash
docker build -t k-streams .
docker run --rm -p 3000:10000 \
  -e SESSION_SECRET=dev-secret \
  -e ADMIN_PASSWORD=Admin@KStreams2026! \
  -v "$(pwd)/data:/app/data" \
  k-streams
```

Open http://localhost:3000

## Files involved

| File | Role |
|------|------|
| `Dockerfile` | Node + ffmpeg + yt-dlp image |
| `render.yaml` | Blueprint: service, env, disk, health check |
| `server.js` | Listens on `0.0.0.0:$PORT`, `/healthz` |
| `.dockerignore` | Keeps the image small |

## Troubleshooting

- **Build fails on apt/pip** — retry; free builders can be slow  
- **Disk not available on free** — remove the `disk:` block from `render.yaml` and redeploy (data is ephemeral)  
- **Silent YouTube downloads** — confirm Docker runtime and that logs show an `ffmpeg` version during build  
- **Cookies / login not sticking** — ensure `NODE_ENV=production` (HTTPS cookies)  
- **502 on first hit** — free tier cold start; wait and refresh  
