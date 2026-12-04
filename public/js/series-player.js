(function () {
  const page = document.getElementById('watchPage');
  if (!page || page.dataset.canWatch !== '1') return;

  const seriesId = page.dataset.seriesId;
  const episodeId = page.dataset.episodeId;
  const nextId = page.dataset.nextId || '';
  const nextTitle = page.dataset.nextTitle || '';
  const introEnd = Number(page.dataset.introEnd || 0);
  const creditsStart = page.dataset.creditsStart !== '' ? Number(page.dataset.creditsStart) : null;
  const resume = Number(page.dataset.resume || 0);

  const video = document.getElementById('spVideo');
  const wrap = document.getElementById('spVideoWrap');
  const loading = document.getElementById('spLoading');
  const playBtn = document.getElementById('spPlay');
  const bottomPlay = document.getElementById('spBottomPlay');
  const rewind = document.getElementById('spRewind');
  const forward = document.getElementById('spForward');
  const seek = document.getElementById('spSeek');
  const seekFill = document.getElementById('spSeekFill');
  const timeEl = document.getElementById('spTime');
  const mute = document.getElementById('spMute');
  const volume = document.getElementById('spVolume');
  const speed = document.getElementById('spSpeed');
  const fullscreen = document.getElementById('spFullscreen');
  const skipIntro = document.getElementById('spSkipIntro');
  const nextCard = document.getElementById('spNextCard');
  const nextTitleEl = document.getElementById('spNextTitle');
  const nextPlay = document.getElementById('spNextPlay');
  const nextCancel = document.getElementById('spNextCancel');
  const controls = document.getElementById('spControls');
  const center = document.getElementById('spCenter');

  if (!video) return;

  const fmt = (s) => {
    if (!Number.isFinite(s)) return '0:00';
    const n = Math.max(0, Math.floor(s));
    const h = Math.floor(n / 3600);
    const m = Math.floor((n % 3600) / 60);
    const sec = n % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
    return `${m}:${String(sec).padStart(2, '0')}`;
  };

  let hideTimer = null;
  let nextShown = false;
  let lastProgressSent = 0;

  let dragging = false;
  function setLoading(on) {
    if (loading) loading.hidden = !on;
  }
  function showChrome() {
    wrap.classList.add('ks-sp-chrome');
    wrap.classList.remove('ks-sp-controls-hidden');
    clearTimeout(hideTimer);
    if (!video.paused && !dragging) {
      hideTimer = setTimeout(() => {
        wrap.classList.remove('ks-sp-chrome');
        wrap.classList.add('ks-sp-controls-hidden');
      }, 2600);
    }
  }

  function syncPlayIcon() {
    const g = video.paused ? '▶' : 'Ⅱ';
    if (playBtn) playBtn.querySelector('span').textContent = g;
    if (bottomPlay) bottomPlay.textContent = g;
  }

  function updateSeek() {
    const d = video.duration || 0;
    const t = video.currentTime || 0;
    const pct = d ? (t / d) * 1000 : 0;
    if (seek && !seek.matches(':active')) seek.value = String(pct);
    if (seekFill) seekFill.style.width = `${(pct / 10).toFixed(2)}%`;
    if (timeEl) timeEl.textContent = `${fmt(t)} / ${fmt(d)}`;

    // Skip intro button
    if (skipIntro) {
      const show = introEnd > 5 && t < introEnd - 1 && t > 0.5;
      skipIntro.hidden = !show;
    }

    // Next episode card near credits / end
    if (nextId && nextCard && !nextShown) {
      const threshold = creditsStart && creditsStart > 0
        ? creditsStart
        : (d > 30 ? d - 20 : null);
      if (threshold != null && t >= threshold) {
        nextShown = true;
        nextCard.hidden = false;
        if (nextTitleEl) nextTitleEl.textContent = nextTitle;
      }
    }

    // Progress save
    if (d && t - lastProgressSent > 8) {
      lastProgressSent = t;
      fetch(`/series/${seriesId}/episode/${episodeId}/progress`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ progress: t / d })
      }).catch(() => {});
    }
  }

  function togglePlay() {
    if (video.paused) video.play().catch(() => {});
    else video.pause();
  }

  playBtn && playBtn.addEventListener('click', togglePlay);
  bottomPlay && bottomPlay.addEventListener('click', togglePlay);
  video.addEventListener('click', (e) => {
    if (e.target === video) togglePlay();
  });

  rewind && rewind.addEventListener('click', () => {
    video.currentTime = Math.max(0, video.currentTime - 10);
    showChrome();
  });
  forward && forward.addEventListener('click', () => {
    video.currentTime = Math.min(video.duration || 0, video.currentTime + 10);
    showChrome();
  });

  skipIntro && skipIntro.addEventListener('click', () => {
    if (introEnd > 0) video.currentTime = introEnd;
    skipIntro.hidden = true;
  });

  nextPlay && nextPlay.addEventListener('click', () => {
    if (nextId) window.location.href = `/series/${seriesId}/watch/${nextId}`;
  });
  nextCancel && nextCancel.addEventListener('click', () => {
    nextCard.hidden = true;
  });

  seek && seek.addEventListener('input', () => {
    dragging = true;
    if (!video.duration) return;
    video.currentTime = (Number(seek.value) / 1000) * video.duration;
    updateSeek();
    showChrome();
  });
  seek && seek.addEventListener('change', () => { dragging = false; showChrome(); });

  mute && mute.addEventListener('click', () => {
    video.muted = !video.muted;
    mute.textContent = video.muted ? '🔇' : '🔊';
  });
  volume && volume.addEventListener('input', () => {
    video.volume = Number(volume.value);
    video.muted = video.volume === 0;
    mute.textContent = video.muted ? '🔇' : '🔊';
  });
  speed && speed.addEventListener('change', () => {
    video.playbackRate = Number(speed.value) || 1;
  });

  fullscreen && fullscreen.addEventListener('click', () => {
    const el = wrap;
    if (!document.fullscreenElement) el.requestFullscreen?.() || el.webkitRequestFullscreen?.();
    else document.exitFullscreen?.();
  });

  document.getElementById('spBack')?.addEventListener('click', () => {
    window.location.href = `/series/${seriesId}`;
  });

  // Episodes drawer
  const drawer = document.getElementById('episodesDrawer');
  document.getElementById('btnEpisodes')?.addEventListener('click', () => {
    if (drawer) drawer.hidden = false;
  });
  document.getElementById('closeEpisodes')?.addEventListener('click', () => {
    if (drawer) drawer.hidden = true;
  });

  // Download in K STREAMS
  const dlPanel = document.getElementById('epDownloadPanel');
  document.getElementById('btnDownloadEp')?.addEventListener('click', async () => {
    if (!dlPanel) return;
    dlPanel.hidden = false;
    dlPanel.innerHTML = '<p><span class="loading"></span> Loading downloads…</p>';
    try {
      const res = await fetch(`/series/${seriesId}/episode/${episodeId}/downloads`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unavailable');
      const files = data.files || [];
      if (!files.length) {
        dlPanel.innerHTML = '<p>No MP4 available for in-app download.</p>';
        return;
      }
      const sz = b => b ? `${(b / 1048576).toFixed(1)} MB` : '';
      dlPanel.innerHTML = `<strong>Download inside K STREAMS</strong>` +
        files.map(f => `<div class="free-file-choice"><span>${f.name} <small>${sz(f.size)}</small></span>
          <a class="btn btn-gold btn-sm" href="${f.url}" download>Download MP4</a></div>`).join('');
    } catch (e) {
      dlPanel.innerHTML = `<p>${e.message}</p>`;
    }
  });

  video.addEventListener('play', () => { syncPlayIcon(); showChrome(); });
  video.addEventListener('waiting', () => setLoading(true));
  video.addEventListener('stalled', () => { if (!video.paused) setLoading(true); });
  video.addEventListener('playing', () => { setLoading(false); showChrome(); });
  video.addEventListener('canplay', () => setLoading(false));
  video.addEventListener('loadstart', () => setLoading(true));
  video.addEventListener('seeking', () => setLoading(true));
  video.addEventListener('seeked', () => setLoading(false));
  video.addEventListener('pause', () => { syncPlayIcon(); wrap.classList.add('ks-sp-chrome'); });
  video.addEventListener('timeupdate', updateSeek);
  video.addEventListener('loadedmetadata', () => {
    updateSeek();
    if (resume > 0.02 && resume < 0.95 && video.duration) {
      video.currentTime = resume * video.duration;
    }
  });
  video.addEventListener('ended', () => {
    if (nextId) {
      nextShown = true;
      nextCard.hidden = false;
      if (nextTitleEl) nextTitleEl.textContent = nextTitle;
    }
  });

  wrap.addEventListener('mousemove', showChrome);
  wrap.addEventListener('mouseleave', () => {
    if (!video.paused && !dragging) {
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => {
        wrap.classList.remove('ks-sp-chrome');
        wrap.classList.add('ks-sp-controls-hidden');
      }, 700);
    }
  });
  wrap.addEventListener('touchstart', showChrome, { passive: true });

  // Keyboard
  document.addEventListener('keydown', (e) => {
    if (e.target.matches('input, textarea, select')) return;
    if (e.code === 'Space' || e.key === 'k') { e.preventDefault(); togglePlay(); }
    if (e.key === 'ArrowLeft' || e.key === 'j') video.currentTime = Math.max(0, video.currentTime - 10);
    if (e.key === 'ArrowRight' || e.key === 'l') video.currentTime = Math.min(video.duration || 0, video.currentTime + 10);
    if (e.key === 'f') fullscreen?.click();
    if (e.key === 'm') mute?.click();
  });

  // Load stream
  async function loadStream() {
    if (loading) loading.hidden = false;
    try {
      const res = await fetch(`/series/${seriesId}/episode/${episodeId}/stream`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Stream unavailable');

      if (data.mode === 'embed' || (data.streamUrl && data.streamUrl.includes('/embed/'))) {
        // Replace video area with iframe still inside player chrome
        const frame = document.createElement('iframe');
        frame.src = data.streamUrl;
        frame.allow = 'autoplay; fullscreen; picture-in-picture';
        frame.allowFullscreen = true;
        frame.style.cssText = 'width:100%;height:100%;border:0;background:#000;position:absolute;inset:0';
        video.style.display = 'none';
        wrap.appendChild(frame);
        if (loading) loading.hidden = true;
        return;
      }

      video.src = data.streamUrl;
      if (data.intro_end_sec != null && !introEnd) {
        // use server value if page didn't have it
      }
      await video.play().catch(() => {});
    } catch (err) {
      const msg = document.createElement('div');
      msg.className = 'player-message';
      msg.innerHTML = `<h3>Unable to play</h3><p>${err.message}</p>`;
      wrap.appendChild(msg);
    } finally {
      if (loading) loading.hidden = true;
    }
  }

  showChrome();
  loadStream();
})();
