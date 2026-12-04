document.addEventListener('DOMContentLoaded', () => {
  const navToggle = document.getElementById('navToggle');
  const mainNav = document.getElementById('mainNav');
  if (navToggle && mainNav) {
    navToggle.addEventListener('click', () => mainNav.classList.toggle('open'));
  }

  const userBtn = document.getElementById('userMenuBtn');
  const dropdown = document.getElementById('userDropdown');
  if (userBtn && dropdown) {
    userBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      dropdown.classList.toggle('open');
    });
    document.addEventListener('click', () => dropdown.classList.remove('open'));
  }

  document.querySelectorAll('[data-watchlist]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.watchlist;
      try {
        const res = await fetch(`/movies/${id}/watchlist`, { method: 'POST', headers: { Accept: 'application/json' } });
        const data = await res.json();
        if (data.added) {
          btn.textContent = '✓ In My List';
          btn.classList.add('active');
        } else {
          btn.textContent = '+ My List';
          btn.classList.remove('active');
        }
      } catch (e) {
        console.error(e);
      }
    });
  });

  const playBtn = document.getElementById('playBtn');
  const downloadBtn = document.getElementById('downloadBtn');
  const downloadPanel = document.getElementById('downloadPanel');

  if (playBtn) {
    playBtn.addEventListener('click', () => {
      const id = playBtn.dataset.movieId;
      initPlayer(id, 'playerContainer', playBtn.dataset.movieTitle || 'K STREAMS');
    });
  }

  if (downloadBtn && downloadPanel) {
    downloadBtn.addEventListener('click', async () => {
      const id = downloadBtn.dataset.movieId;
      downloadPanel.hidden = false;
      downloadPanel.innerHTML = '<p class="free-loading"><span class="loading"></span> Loading in-app download options…</p>';
      try {
        const res = await fetch(`/movies/${id}/downloads`, { headers: { Accept: 'application/json' } });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Download options unavailable.');
        const files = data.files || [];
        if (!files.length) {
          downloadPanel.innerHTML = '<p>No MP4 files are available for in-app download on this title.</p>';
          return;
        }
        const formatSize = bytes => bytes ? `${(bytes / 1048576).toFixed(1)} MB` : '';
        downloadPanel.innerHTML =
          `<strong>Download inside K STREAMS</strong>
           <p class="download-hint">Files are delivered through K STREAMS — they will not open another website.</p>` +
          files.map(file => `
            <div class="free-file-choice">
              <span>${escapeHtml(file.name)} <small>${formatSize(file.size)}</small></span>
              <a class="btn btn-gold btn-sm" href="${escapeHtml(file.url)}" download>↓ Download MP4</a>
            </div>`).join('');
      } catch (err) {
        downloadPanel.innerHTML = `<p>${escapeHtml(err.message)}</p>`;
      }
    });
  }
});

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
}

/**
 * Netflix-style cinema player (same family as Free Movies), gold progress bar.
 */
function openKsCinema(title, streamUrl, { movieId, onClose } = {}) {
  closeKsCinema();
  const cinema = document.createElement('section');
  cinema.className = 'ks-cinema ks-controls-visible';
  cinema.id = 'ksCinemaBrowse';
  cinema.innerHTML = `
    <div class="ks-cinema-video-wrap" tabindex="0">
      <video class="ks-cinema-video" playsinline preload="metadata"></video>
      <div class="ks-cinema-top">
        <div class="ks-cinema-title">${escapeHtml(title)}</div>
        <button type="button" class="ks-minimize" title="Minimize">−</button>
        <button type="button" class="ks-cinema-close" title="Close">✕</button>
      </div>
      <div class="ks-cinema-loading" hidden aria-label="Loading video"><span class="ks-cinema-spinner"></span></div>
      <div class="ks-cinema-center">
        <button type="button" class="ks-skip ks-back" title="Back 10s"><span>↶</span><small>10</small></button>
        <button type="button" class="ks-center-play" title="Play"><span>▶</span></button>
        <button type="button" class="ks-skip ks-forward" title="Forward 10s"><span>↷</span><small>10</small></button>
      </div>
      <div class="ks-cinema-controls">
        <input class="ks-seek" type="range" min="0" max="1000" value="0" step="1" aria-label="Seek">
        <div class="ks-cinema-control-row">
          <button type="button" class="ks-bottom-play">▶</button>
          <span class="ks-time">0:00 / 0:00</span>
          <span class="ks-control-spacer"></span>
          <button type="button" class="ks-mute">🔊</button>
          <input class="ks-volume" type="range" min="0" max="1" step="0.05" value="1">
          <select class="ks-speed">
            <option value="0.5">0.5×</option><option value="0.75">0.75×</option>
            <option value="1" selected>1×</option><option value="1.25">1.25×</option>
            <option value="1.5">1.5×</option><option value="2">2×</option>
          </select>
          <button type="button" class="ks-fullscreen">⛶</button>
        </div>
      </div>
    </div>`;
  document.body.appendChild(cinema);

  const v = cinema.querySelector('video');
  const wrap = cinema.querySelector('.ks-cinema-video-wrap');
  const seek = cinema.querySelector('.ks-seek');
  const play = cinema.querySelector('.ks-center-play');
  const bottomPlay = cinema.querySelector('.ks-bottom-play');
  const time = cinema.querySelector('.ks-time');
  const volume = cinema.querySelector('.ks-volume');
  const mute = cinema.querySelector('.ks-mute');
  const speed = cinema.querySelector('.ks-speed');
  const loading = cinema.querySelector('.ks-cinema-loading');
  let hideTimer = null;
  let lastSent = 0;
  let dragging = false;

  const fmt = (s) => {
    if (!Number.isFinite(s)) return '0:00';
    const n = Math.floor(s);
    return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
  };
  const syncPlay = () => {
    const g = v.paused ? '▶' : 'Ⅱ';
    play.querySelector('span').textContent = g;
    bottomPlay.textContent = g;
  };
  const showControls = () => {
    cinema.classList.add('ks-controls-visible');
    cinema.classList.remove('ks-controls-hidden');
    clearTimeout(hideTimer);
    if (!v.paused && !dragging && !cinema.classList.contains('ks-mini')) {
      hideTimer = setTimeout(() => cinema.classList.add('ks-controls-hidden'), 2600);
    }
  };
  const setLoading = (on) => { if (loading) loading.hidden = !on; };

  function close() {
    try { v.pause(); } catch (_) {}
    clearTimeout(hideTimer);
    cinema.remove();
    window.__ksCinema = null;
    if (onClose) onClose();
  }
  window.__ksCinema = { close, video: v };

  const togglePlayback = () => {
    if (v.paused) v.play().catch(() => {});
    else v.pause();
    showControls();
  };

  cinema.querySelector('.ks-cinema-close').onclick = close;
  cinema.querySelector('.ks-minimize').onclick = () => {
    cinema.classList.toggle('ks-mini');
    showControls();
  };
  play.onclick = togglePlayback;
  bottomPlay.onclick = togglePlayback;
  cinema.querySelector('.ks-back').onclick = () => {
    v.currentTime = Math.max(0, v.currentTime - 10);
    showControls();
  };
  cinema.querySelector('.ks-forward').onclick = () => {
    v.currentTime = Math.min(v.duration || 0, v.currentTime + 10);
    showControls();
  };
  mute.onclick = () => {
    v.muted = !v.muted;
    mute.textContent = v.muted ? '🔇' : '🔊';
    showControls();
  };
  volume.oninput = () => {
    v.volume = Number(volume.value);
    v.muted = v.volume === 0;
    mute.textContent = v.muted ? '🔇' : '🔊';
    showControls();
  };
  speed.onchange = () => { v.playbackRate = Number(speed.value) || 1; showControls(); };
  cinema.querySelector('.ks-fullscreen').onclick = () => {
    if (!document.fullscreenElement) cinema.requestFullscreen?.() || wrap.requestFullscreen?.();
    else document.exitFullscreen?.();
    showControls();
  };
  seek.addEventListener('input', () => {
    dragging = true;
    if (v.duration) v.currentTime = (Number(seek.value) / 1000) * v.duration;
    showControls();
  });
  seek.addEventListener('change', () => { dragging = false; showControls(); });

  v.addEventListener('play', () => { syncPlay(); showControls(); });
  v.addEventListener('pause', () => {
    syncPlay();
    cinema.classList.remove('ks-controls-hidden');
    clearTimeout(hideTimer);
  });
  v.addEventListener('timeupdate', () => {
    const d = v.duration || 0;
    const t = v.currentTime || 0;
    if (!dragging) seek.value = String(d ? (t / d) * 1000 : 0);
    time.textContent = `${fmt(t)} / ${fmt(d)}`;
    if (movieId && d && t - lastSent > 10) {
      lastSent = t;
      fetch(`/movies/${movieId}/progress`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ progress: t / d })
      }).catch(() => {});
    }
  });
  v.addEventListener('waiting', () => setLoading(true));
  v.addEventListener('stalled', () => { if (!v.paused) setLoading(true); });
  v.addEventListener('playing', () => { setLoading(false); showControls(); });
  v.addEventListener('canplay', () => setLoading(false));
  v.addEventListener('ended', () => { setLoading(false); showControls(); });
  v.addEventListener('error', () => setLoading(false));

  wrap.addEventListener('mousemove', showControls);
  wrap.addEventListener('touchstart', showControls, { passive: true });
  wrap.addEventListener('mouseleave', () => {
    if (!v.paused && !dragging) {
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => cinema.classList.add('ks-controls-hidden'), 700);
    }
  });
  wrap.addEventListener('click', (e) => {
    if (e.target === v || e.target === wrap) togglePlayback();
  });

  setLoading(true);
  v.src = streamUrl;
  syncPlay();
  v.play().catch(() => {}).finally(() => setLoading(false));
  showControls();
  return v;
}

function closeKsCinema() {
  if (window.__ksCinema) window.__ksCinema.close();
  const el = document.getElementById('ksCinemaBrowse');
  if (el) el.remove();
}

async function initPlayer(movieId, containerId, title) {
  const container = document.getElementById(containerId);
  if (!container) return;

  container.innerHTML = '<div class="player-message"><span class="loading"></span><p style="margin-top:0.75rem">Loading stream inside K STREAMS…</p></div>';

  try {
    const res = await fetch(`/movies/${movieId}/stream`, { headers: { Accept: 'application/json' } });
    const data = await res.json();

    if (!res.ok) {
      container.innerHTML = `
        <div class="player-message">
          <h3>${data.code === 'PREMIUM_REQUIRED' ? 'Premium Required' : data.code === 'AUTH_REQUIRED' ? 'Sign in required' : 'Unavailable'}</h3>
          <p>${escapeHtml(data.error || 'Unable to load stream.')}</p>
        </div>`;
      return;
    }

    const playable = data.mode === 'proxy' || data.mode === 'direct' ||
      (data.streamUrl && !String(data.streamUrl).includes('/embed/'));

    if (playable) {
      container.innerHTML = '<div class="player-message"><h3>Playing in K STREAMS cinema</h3><p>Use the on-screen controls. Progress bar is gold.</p></div>';
      openKsCinema(data.title || title, data.streamUrl, { movieId });
      return;
    }

    // Embed fallback still on-page
    container.innerHTML = '';
    const frame = document.createElement('iframe');
    frame.src = data.streamUrl;
    frame.allow = 'autoplay; fullscreen; picture-in-picture';
    frame.allowFullscreen = true;
    frame.style.cssText = 'width:100%;aspect-ratio:16/9;border:0;border-radius:8px;background:#000';
    container.appendChild(frame);
  } catch (err) {
    container.innerHTML = '<div class="player-message"><h3>Connection Error</h3><p>Could not reach the streaming service.</p></div>';
  }
}
