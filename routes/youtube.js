const express = require('express');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { requireAuth } = require('../middleware/auth');
const { db } = require('../db/database');
const rateLimit = require('express-rate-limit');

const router = express.Router();

const downloadDir = process.env.YOUTUBE_DOWNLOAD_DIR || path.join(__dirname, '..', 'data', 'youtube-downloads');
fs.mkdirSync(downloadDir, { recursive: true });

const PYTHON_BIN = process.env.PYTHON_BIN || 'python3';
const MAX_CONCURRENT_PER_USER = parseInt(process.env.YOUTUBE_MAX_CONCURRENT || '2', 10);
const MAX_FILE_SIZE_MB = parseInt(process.env.YOUTUBE_MAX_FILE_SIZE_MB || '2048', 10);
const DOWNLOAD_TTL_MS = parseInt(process.env.YOUTUBE_DOWNLOAD_TTL_HOURS || '168', 10) * 60 * 60 * 1000; // default 7 days

// In-memory active process map: downloadId -> { child, log }
const activeJobs = new Map();

const searchLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many search requests. Please wait a moment.' }
});

const downloadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Download rate limit exceeded. Try again later.' }
});

function isYtDlpAvailable() {
  return new Promise((resolve) => {
    const child = spawn(PYTHON_BIN, ['-m', 'yt_dlp', '--version'], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', d => { out += d.toString(); });
    child.on('error', () => resolve(false));
    child.on('close', code => resolve(code === 0 && out.trim().length > 0));
  });
}

function parseVideoId(url) {
  let parsed;
  try { parsed = new URL(url); } catch { return null; }
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  let videoId = parsed.searchParams.get('v');
  if (!videoId && (host === 'youtu.be' || host === 'youtube.com')) {
    // youtu.be/ID or /shorts/ID or /embed/ID
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (host === 'youtu.be' && parts[0]) videoId = parts[0];
    else if (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'v') videoId = parts[1];
  }
  if (!videoId || !/^[A-Za-z0-9_-]{11}$/.test(videoId)) return null;
  if (!['youtube.com', 'm.youtube.com', 'youtu.be', 'music.youtube.com'].includes(host)) return null;
  return videoId;
}

function safeBasename(name) {
  return path.basename(String(name || '')).replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 200);
}

// Periodic cleanup of expired downloads (files + DB)
function runCleanup() {
  try {
    const removed = db.cleanupExpiredYoutubeDownloads(DOWNLOAD_TTL_MS);
    for (const rec of removed) {
      if (rec.filename) {
        const file = path.join(downloadDir, safeBasename(rec.filename));
        if (fs.existsSync(file) && file.startsWith(downloadDir)) {
          try { fs.unlinkSync(file); } catch (_) {}
        }
      }
    }
  } catch (e) {
    console.error('YouTube download cleanup error:', e.message);
  }
}
setInterval(runCleanup, 60 * 60 * 1000); // hourly
setTimeout(runCleanup, 30 * 1000);

// Page
router.get('/youtube', (req, res) => {
  res.render('youtube', { title: 'YouTube Movies' });
});

/**
 * Search without official YouTube Data API.
 * Uses yt-dlp ytsearch extractor (no API key required).
 */
router.get('/api/youtube/search', searchLimiter, async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  if (q.length < 2) return res.status(400).json({ error: 'Enter at least two characters.' });

  const available = await isYtDlpAvailable();
  if (!available) {
    return res.status(503).json({
      error: 'YouTube search is temporarily unavailable (yt-dlp not installed on the server).',
      fallback: `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`
    });
  }

  try {
    const searchQuery = `ytsearch20:${q}`;
    const args = [
      '-m', 'yt_dlp',
      '--flat-playlist',
      '--dump-json',
      '--no-download',
      '--no-warnings',
      '--ignore-errors',
      searchQuery
    ];

    const child = spawn(PYTHON_BIN, args, { stdio: ['ignore', 'pipe', 'pipe'], timeout: 45000 });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', d => { stdout += d.toString(); if (stdout.length > 2e6) stdout = stdout.slice(-1e6); });
    child.stderr.on('data', d => { stderr += d.toString(); });

    const result = await new Promise((resolve) => {
      const timer = setTimeout(() => {
        try { child.kill('SIGKILL'); } catch (_) {}
        resolve({ code: -1, timedOut: true });
      }, 40000);
      child.on('error', () => { clearTimeout(timer); resolve({ code: -1 }); });
      child.on('close', code => { clearTimeout(timer); resolve({ code }); });
    });

    if (result.timedOut || result.code !== 0) {
      return res.status(502).json({
        error: 'YouTube search failed or timed out. Try again later.',
        fallback: `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`
      });
    }

    const items = [];
    for (const line of stdout.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const obj = JSON.parse(trimmed);
        const id = obj.id || obj.url?.match(/[?&]v=([A-Za-z0-9_-]{11})/)?.[1];
        if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) continue;
        items.push({
          id,
          title: obj.title || 'Untitled',
          description: (obj.description || '').slice(0, 300),
          channel: obj.channel || obj.uploader || obj.channel_id || '',
          publishedAt: obj.upload_date || null,
          thumbnail: obj.thumbnail || (obj.thumbnails && obj.thumbnails.length ? obj.thumbnails[obj.thumbnails.length - 1].url : '') || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
          url: `https://www.youtube.com/watch?v=${id}`,
          duration: obj.duration || null
        });
      } catch (_) { /* skip bad lines */ }
    }

    res.set('Cache-Control', 'private, max-age=60');
    res.json(items);
  } catch (e) {
    console.error('YouTube search error:', e.message);
    res.status(502).json({
      error: 'Could not search YouTube. Try again later.',
      fallback: `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`
    });
  }
});

/**
 * List available formats for a video (quality selection).
 */
router.get('/api/youtube/formats', requireAuth, async (req, res) => {
  const url = String(req.query.url || '').trim();
  const videoId = parseVideoId(url);
  if (!videoId) return res.status(400).json({ error: 'Only individual YouTube video URLs are accepted.' });

  const available = await isYtDlpAvailable();
  if (!available) return res.status(503).json({ error: 'yt-dlp is not available on the server.' });

  try {
    const args = [
      '-m', 'yt_dlp',
      '--dump-json',
      '--no-download',
      '--no-warnings',
      `https://www.youtube.com/watch?v=${videoId}`
    ];
    const child = spawn(PYTHON_BIN, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    child.stdout.on('data', d => { stdout += d.toString(); });
    const code = await new Promise((resolve) => {
      child.on('error', () => resolve(-1));
      child.on('close', c => resolve(c));
      setTimeout(() => { try { child.kill(); } catch (_) {} resolve(-1); }, 25000);
    });
    if (code !== 0 || !stdout.trim()) {
      return res.status(502).json({ error: 'Could not retrieve formats for this video.' });
    }
    const info = JSON.parse(stdout.trim().split('\n')[0]);
    const formats = (info.formats || [])
      .filter(f => f.vcodec !== 'none' || f.acodec !== 'none')
      .map(f => ({
        format_id: f.format_id,
        ext: f.ext,
        resolution: f.resolution || (f.height ? `${f.height}p` : null),
        height: f.height || null,
        fps: f.fps || null,
        vcodec: f.vcodec,
        acodec: f.acodec,
        filesize: f.filesize || f.filesize_approx || null,
        note: f.format_note || f.format || ''
      }));

    // Curated quality options for the UI (must match download qualityMap)
    const qualityOptions = [
      { id: 'best', label: 'Best available (video+audio MP4)', merge: 'mp4' },
      { id: '1080', label: '1080p (if available)', merge: 'mp4' },
      { id: '720', label: '720p', merge: 'mp4' },
      { id: '480', label: '480p', merge: 'mp4' },
      { id: 'audio', label: 'Audio only (m4a)', merge: null }
    ];

    res.json({
      id: videoId,
      title: info.title || null,
      channel: info.channel || info.uploader || null,
      duration: info.duration || null,
      thumbnail: info.thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      qualityOptions,
      formats: formats.slice(0, 40)
    });
  } catch (e) {
    res.status(502).json({ error: 'Failed to inspect video formats.' });
  }
});

/**
 * Start an authorized download for the logged-in user.
 * Requires rights confirmation. Single video only. No playlists.
 */
router.post('/api/youtube/download', requireAuth, downloadLimiter, async (req, res) => {
  const userId = req.session.userId;
  const url = String(req.body.url || '').trim();
  const confirmed = req.body.rightsConfirmed === true || req.body.rightsConfirmed === 'true' || req.body.rightsConfirmed === 'on';
  const quality = String(req.body.quality || 'best').slice(0, 20);
  const titleHint = String(req.body.title || '').slice(0, 200);

  const videoId = parseVideoId(url);
  if (!videoId) {
    return res.status(400).json({ error: 'Only individual YouTube video URLs are accepted.' });
  }
  if (!confirmed) {
    return res.status(400).json({ error: 'Confirm that you own the video or have explicit permission to download it.' });
  }

  const active = db.countActiveYoutubeDownloads(userId);
  if (active >= MAX_CONCURRENT_PER_USER) {
    return res.status(429).json({ error: `You already have ${active} download(s) in progress. Wait for them to finish (limit: ${MAX_CONCURRENT_PER_USER}).` });
  }

  const available = await isYtDlpAvailable();
  if (!available) {
    return res.status(503).json({ error: 'Python / yt-dlp is not installed on the server. Ask the administrator to install yt-dlp.' });
  }

  // Video qualities must never fall back to audio-only.
  // Order: merged video+audio (needs ffmpeg) → progressive MP4 with audio → any best with video.
  // Trailing /best is only used when it still includes video (vcodec!=none enforced via selection).
  const wantVideo = quality !== 'audio';
  const qualityMap = {
    best: {
      // Prefer mp4 video + m4a audio merged; then any bestvideo+bestaudio; then progressive best
      format: 'bv*[ext=mp4]+ba[ext=m4a]/bv*+ba/b[ext=mp4]/b',
      merge: 'mp4'
    },
    '1080': {
      format: 'bv*[height<=1080][ext=mp4]+ba[ext=m4a]/bv*[height<=1080]+ba/b[height<=1080][ext=mp4]/b[height<=1080]',
      merge: 'mp4'
    },
    '720': {
      format: 'bv*[height<=720][ext=mp4]+ba[ext=m4a]/bv*[height<=720]+ba/b[height<=720][ext=mp4]/b[height<=720]',
      merge: 'mp4'
    },
    '480': {
      format: 'bv*[height<=480][ext=mp4]+ba[ext=m4a]/bv*[height<=480]+ba/b[height<=480][ext=mp4]/b[height<=480]',
      merge: 'mp4'
    },
    audio: {
      format: 'ba[ext=m4a]/ba/b',
      merge: null
    }
  };
  const sel = qualityMap[quality] || qualityMap.best;

  const expiresAt = new Date(Date.now() + DOWNLOAD_TTL_MS).toISOString();
  const record = db.createYoutubeDownload({
    user_id: userId,
    video_id: videoId,
    title: titleHint || null,
    url: `https://www.youtube.com/watch?v=${videoId}`,
    format: sel.format,
    quality,
    status: 'queued',
    expires_at: expiresAt
  });

  // Unique output template under download dir (no user-controlled path)
  const outTemplate = path.join(downloadDir, `u${userId}-d${record.id}-%(id)s.%(ext)s`);

  const args = [
    '-m', 'yt_dlp',
    '--no-playlist',
    '--restrict-filenames',
    '--no-overwrites',
    '-f', sel.format,
    '-o', outTemplate,
    '--newline',
    '--progress',
    '--prefer-ffmpeg'
  ];
  if (sel.merge) {
    // Merge separate video+audio streams into one MP4 with sound (requires ffmpeg)
    args.push('--merge-output-format', 'mp4');
  }
  // Soft size limit via yt-dlp (approx)
  if (MAX_FILE_SIZE_MB > 0) {
    args.push('--max-filesize', `${MAX_FILE_SIZE_MB}M`);
  }
  args.push(`https://www.youtube.com/watch?v=${videoId}`);

  const child = spawn(PYTHON_BIN, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  let lastProgress = 0;

  db.updateYoutubeDownload(record.id, { status: 'downloading', progress: 0 });

  child.stdout.on('data', d => {
    const text = d.toString();
    log += text;
    if (log.length > 20000) log = log.slice(-15000);
    // Parse simple progress percentage from yt-dlp --progress
    const m = text.match(/(\d{1,3}(?:\.\d+)?)%/);
    if (m) {
      const pct = Math.min(99, Math.round(parseFloat(m[1])));
      if (pct > lastProgress) {
        lastProgress = pct;
        db.updateYoutubeDownload(record.id, { progress: pct });
      }
    }
  });
  child.stderr.on('data', d => {
    log += d.toString();
    if (log.length > 20000) log = log.slice(-15000);
  });

  activeJobs.set(record.id, { child, log: () => log });

  child.on('error', (err) => {
    activeJobs.delete(record.id);
    db.updateYoutubeDownload(record.id, {
      status: 'failed',
      progress: 0,
      error: 'Failed to start yt-dlp process. Is Python/yt-dlp installed?'
    });
  });

  child.on('close', (code) => {
    activeJobs.delete(record.id);
    if (code !== 0) {
      const needsFfmpeg = /ffmpeg|merg/i.test(log);
      db.updateYoutubeDownload(record.id, {
        status: 'failed',
        progress: 0,
        error: needsFfmpeg
          ? 'Download needs ffmpeg to combine video and audio. Install ffmpeg on the server and try again.'
          : 'yt-dlp could not download this video. It may be unavailable, geo-restricted, or not authorized for download.'
      });
      return;
    }

    // Find the produced file(s). Prefer video containers over pure audio.
    try {
      const prefix = `u${userId}-d${record.id}-`;
      const all = fs.readdirSync(downloadDir).filter(name => name.startsWith(prefix));
      const videoFiles = all.filter(name => /\.(mp4|mkv|webm|mov)$/i.test(name));
      const audioFiles = all.filter(name => /\.(m4a|mp3|opus|ogg|aac|wav)$/i.test(name));

      // Prefer a video file; only accept pure audio when quality === 'audio'
      let found = null;
      if (wantVideo) {
        if (videoFiles.length) {
          // Prefer largest video file (merged result)
          found = videoFiles
            .map(name => ({ name, size: fs.statSync(path.join(downloadDir, name)).size }))
            .sort((a, b) => b.size - a.size)[0].name;
        } else if (audioFiles.length) {
          // Got only audio for a video request — usually means ffmpeg is missing
          for (const name of audioFiles) {
            try { fs.unlinkSync(path.join(downloadDir, name)); } catch (_) {}
          }
          db.updateYoutubeDownload(record.id, {
            status: 'failed',
            progress: 0,
            error: 'Only audio was produced. Install ffmpeg on the server so video and audio can be merged into an MP4, then try again.'
          });
          return;
        }
      } else {
        found = (audioFiles[0] || videoFiles[0] || null);
      }

      if (found) {
        const stat = fs.statSync(path.join(downloadDir, found));
        // Clean up leftover companion streams (e.g. separate .m4a next to .mp4)
        for (const name of all) {
          if (name !== found) {
            try { fs.unlinkSync(path.join(downloadDir, name)); } catch (_) {}
          }
        }
        db.updateYoutubeDownload(record.id, {
          status: 'completed',
          progress: 100,
          filename: found,
          filesize: stat.size,
          title: titleHint || found
        });
      } else {
        db.updateYoutubeDownload(record.id, {
          status: 'failed',
          error: 'Download finished but no output file was found.'
        });
      }
    } catch (e) {
      db.updateYoutubeDownload(record.id, {
        status: 'failed',
        error: 'Could not finalize download file.'
      });
    }
  });

  res.status(202).json({
    ok: true,
    downloadId: record.id,
    status: 'downloading',
    message: 'Download started. Poll status for progress.',
    pollUrl: `/api/youtube/downloads/${record.id}/status`
  });
});

/**
 * Poll download status (owner only).
 */
router.get('/api/youtube/downloads/:id/status', requireAuth, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const rec = db.getYoutubeDownloadById(id);
  if (!rec) return res.status(404).json({ error: 'Download not found.' });
  if (rec.user_id !== req.session.userId && req.session.role !== 'admin') {
    return res.status(403).json({ error: 'Access denied.' });
  }
  res.json({
    id: rec.id,
    status: rec.status,
    progress: rec.progress || 0,
    title: rec.title,
    video_id: rec.video_id,
    quality: rec.quality,
    filename: rec.filename,
    filesize: rec.filesize,
    error: rec.error,
    created_at: rec.created_at,
    downloadUrl: rec.status === 'completed' && rec.filename
      ? `/api/youtube/file/${rec.id}`
      : null
  });
});

/**
 * List current user's downloads.
 */
router.get('/api/youtube/my-downloads', requireAuth, (req, res) => {
  const list = db.getYoutubeDownloadsByUser(req.session.userId, 30).map(rec => ({
    id: rec.id,
    status: rec.status,
    progress: rec.progress || 0,
    title: rec.title,
    video_id: rec.video_id,
    quality: rec.quality,
    filename: rec.filename,
    filesize: rec.filesize,
    error: rec.error,
    created_at: rec.created_at,
    downloadUrl: rec.status === 'completed' && rec.filename
      ? `/api/youtube/file/${rec.id}`
      : null
  }));
  res.json(list);
});

/**
 * Serve a completed download file (owner or admin only). Never exposes filesystem path.
 */
router.get('/api/youtube/file/:id', requireAuth, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const rec = db.getYoutubeDownloadById(id);
  if (!rec || rec.status !== 'completed' || !rec.filename) {
    return res.status(404).send('Download not found or not ready.');
  }
  if (rec.user_id !== req.session.userId && req.session.role !== 'admin') {
    return res.status(403).send('Access denied.');
  }
  const name = safeBasename(rec.filename);
  const file = path.join(downloadDir, name);
  if (!file.startsWith(downloadDir) || !fs.existsSync(file)) {
    return res.status(404).send('File missing.');
  }
  // Suggest a clean download name
  const downloadName = (rec.title ? safeBasename(rec.title) : name).replace(/\.[^.]+$/, '') + path.extname(name);
  res.download(file, downloadName);
});

/**
 * Delete a user's own download record + file.
 */
router.delete('/api/youtube/downloads/:id', requireAuth, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const rec = db.getYoutubeDownloadById(id);
  if (!rec) return res.status(404).json({ error: 'Not found.' });
  if (rec.user_id !== req.session.userId && req.session.role !== 'admin') {
    return res.status(403).json({ error: 'Access denied.' });
  }
  // Cancel if still running
  const job = activeJobs.get(id);
  if (job && job.child) {
    try { job.child.kill('SIGTERM'); } catch (_) {}
    activeJobs.delete(id);
  }
  if (rec.filename) {
    const file = path.join(downloadDir, safeBasename(rec.filename));
    if (file.startsWith(downloadDir) && fs.existsSync(file)) {
      try { fs.unlinkSync(file); } catch (_) {}
    }
  }
  db.updateYoutubeDownload(id, { status: 'expired', filename: null, progress: 0 });
  res.json({ ok: true });
});

module.exports = router;
