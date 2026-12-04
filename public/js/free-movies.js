document.addEventListener('DOMContentLoaded', () => {
  const grid = document.getElementById('freeMovieGrid');
  if (!grid) return;
  const search = document.getElementById('freeMovieSearch');
  const sort = document.getElementById('freeMovieSort');
  const yearSel = document.getElementById('freeMovieYear');
  const count = document.getElementById('freeMovieCount');
  const pagination = document.getElementById('freeMoviePagination');
  const searchBtn = document.getElementById('freeMovieSearchBtn');
  let page = 1;
  let activeGenre = 'all';
  let movies = [];
  let total = 0;

  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const formatSize = bytes => bytes ? `${(bytes / 1048576).toFixed(1)} MB` : 'Size unavailable';
  const fileApi = id => `/api/free-movies/${encodeURIComponent(id)}/downloads`;

  function renderMovies() {
    const visible = activeGenre === 'all' ? movies : movies.filter(movie => (movie.subjects || '').toLowerCase().includes(activeGenre));
    count.textContent = `${total.toLocaleString()} matching public-domain-marked records · Showing ${visible.length} on this page`;
    if (!visible.length) {
      grid.innerHTML = '<div class="player-message"><h3>No matching titles on this page</h3><p>Try another genre or search term, or move to the next page.</p></div>';
      return;
    }
    grid.innerHTML = visible.map(movie => `
      <article class="free-movie-card" data-movie-id="${escapeHtml(movie.id)}">
        <div class="free-movie-art poster-art">
          <img src="${escapeHtml(movie.posterUrl)}" alt="Poster for ${escapeHtml(movie.title)}" loading="lazy" onerror="this.style.display='none';this.parentElement.classList.add('poster-fallback')">
          <span class="poster-fallback-title">${escapeHtml(movie.title)}</span>
          ${movie.year ? `<small>${escapeHtml(movie.year)}</small>` : ''}
        </div>
        <div class="free-movie-info">
          <span class="badge free">PUBLIC-DOMAIN MARKED</span>
          <h2>${escapeHtml(movie.title)}</h2>
          <p class="free-movie-meta">${escapeHtml(movie.year || 'Year not listed')}${movie.creator ? ` · ${escapeHtml(movie.creator)}` : ''}</p>
          <p>${escapeHtml(movie.description)}</p>
          <p class="free-popularity">${Number(movie.downloads || 0).toLocaleString()} Archive downloads</p>
          <div class="detail-actions free-card-actions">
            <button class="btn btn-gold" type="button" data-watch="${escapeHtml(movie.id)}">▶ Play in K STREAMS</button>
            <button class="btn btn-ghost" type="button" data-download="${escapeHtml(movie.id)}">↓ Download MP4</button>
            <a class="free-details-link" href="${escapeHtml(movie.detailsUrl)}" target="_blank" rel="noopener noreferrer">Source & rights ↗</a>
          </div>
          <div class="free-player-slot" id="player-${escapeHtml(movie.id)}"></div>
          <div class="free-download-options" id="downloads-${escapeHtml(movie.id)}" hidden></div>
        </div>
      </article>`).join('');
  }

  function renderPagination() {
    const pages = Math.min(100, Math.ceil(total / 24));
    if (pages <= 1) { pagination.innerHTML = ''; return; }
    const prev = page > 1 ? `<button type="button" data-page="${page - 1}">← Previous</button>` : '';
    const next = page < pages ? `<button type="button" data-page="${page + 1}">Next →</button>` : '';
    pagination.innerHTML = `${prev}<span>Page ${page} of ${pages}${total > 2400 ? '+' : ''}</span>${next}`;
  }

  async function getFiles(id) {
    const response = await fetch(fileApi(id));
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'MP4 options unavailable.');
    return data.files || [];
  }

  async function loadMovies() {
    grid.innerHTML = '<div class="free-loading"><span class="loading"></span> Loading films…</div>';
    count.textContent = 'Searching the Internet Archive…';
    const params = new URLSearchParams({ q: search.value.trim(), page: String(page), sort: sort.value });
    if (yearSel && yearSel.value) {
      const v = yearSel.value;
      if (v.startsWith('range:')) {
        const [from, to] = v.replace('range:', '').split('-');
        params.set('yearFrom', from);
        params.set('yearTo', to);
      } else {
        params.set('year', v);
      }
    }
    try {
      const response = await fetch(`/api/free-movies?${params}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Unable to load the movie catalogue.');
      movies = data.movies || [];
      total = data.total || 0;
      renderMovies();
      renderPagination();
    } catch (error) {
      grid.innerHTML = `<div class="player-message"><h3>Catalogue unavailable</h3><p>${escapeHtml(error.message)}</p><p><a href="https://archive.org/details/feature_films" target="_blank" rel="noopener noreferrer">Browse the Internet Archive directly ↗</a></p></div>`;
      count.textContent = 'Could not load catalogue';
      pagination.innerHTML = '';
    }
  }

  function renderFileChoices(panel, files, mode) {
    if (!files.length) {
      panel.innerHTML = '<p>No direct MP4 is listed for this title. Try another movie or view the source rights page.</p>';
      return;
    }
    panel.innerHTML = `<strong>${mode === 'play' ? 'Choose an MP4 to play inside K STREAMS' : 'Choose an MP4 download'}</strong>` +
      files.map((file, index) => {
        const url = escapeHtml(file.url);
        return `<div class="free-file-choice"><span>${escapeHtml(file.name)} <small>${formatSize(file.size)}</small></span>${mode === 'play'
          ? `<button type="button" class="btn btn-gold" data-play-file="${url}" data-filename="${escapeHtml(file.name)}">Play here</button>`
          : `<a class="btn btn-gold" href="${url}?download=1" download>Download MP4</a>`}</div>`;
      }).join('');
  }

  let cinema = null;
  let cinemaVideo = null;
  let cinemaMini = false;
  let savedPlayerSlot = null;

  function closeCinema() {
    if (!cinema) return;
    try { cinemaVideo?.pause(); } catch (_) {}
    cinema.remove();
    cinema = null;
    cinemaVideo = null;
    cinemaMini = false;
    if (savedPlayerSlot) savedPlayerSlot.innerHTML = '';
    savedPlayerSlot = null;
  }

  function openCinema(title, slot) {
    closeCinema();
    savedPlayerSlot = slot || null;
    cinema = document.createElement('section');
    cinema.className = 'ks-cinema ks-controls-visible';
    cinema.setAttribute('aria-label', 'K STREAMS cinema player');
    cinema.innerHTML = `
      <div class="ks-cinema-video-wrap" tabindex="0">
        <video class="ks-cinema-video" playsinline preload="metadata"></video>
        <div class="ks-cinema-top"><div class="ks-cinema-title">${escapeHtml(title)}</div><button type="button" class="ks-minimize" title="Minimize player" aria-label="Minimize player">−</button><button type="button" class="ks-cinema-close" title="Close player" aria-label="Close player">✕</button></div>
        <div class="ks-cinema-loading" hidden aria-label="Loading video"><span class="ks-cinema-spinner"></span></div>
        <div class="ks-cinema-center" aria-label="Playback controls">
          <button type="button" class="ks-skip ks-back" aria-label="Rewind 10 seconds" title="Back 10 seconds"><span>↶</span><small>10</small></button>
          <button type="button" class="ks-center-play" aria-label="Play" title="Play"><span>▶</span></button>
          <button type="button" class="ks-skip ks-forward" aria-label="Forward 10 seconds" title="Forward 10 seconds"><span>↷</span><small>10</small></button>
        </div>
        <div class="ks-cinema-feedback" aria-hidden="true"></div>
        <div class="ks-cinema-controls">
          <input class="ks-seek" type="range" min="0" max="1000" value="0" step="1" aria-label="Seek video">
          <div class="ks-cinema-control-row">
            <button type="button" class="ks-bottom-play" aria-label="Play or pause" title="Play or pause">▶</button>
            <span class="ks-time">0:00 / 0:00</span>
            <span class="ks-control-spacer"></span>
            <button type="button" class="ks-volume-down" aria-label="Decrease volume" title="Decrease volume">−</button>
            <button type="button" class="ks-mute" aria-label="Mute" title="Mute">🔊</button>
            <input class="ks-volume" type="range" min="0" max="1" step="0.05" value="1" aria-label="Volume">
            <button type="button" class="ks-volume-up" aria-label="Increase volume" title="Increase volume">+</button>
            <select class="ks-speed" aria-label="Playback speed"><option value="0.5">0.5×</option><option value="0.75">0.75×</option><option value="1" selected>1×</option><option value="1.25">1.25×</option><option value="1.5">1.5×</option><option value="1.75">1.75×</option><option value="2">2×</option></select>
            <button type="button" class="ks-fullscreen" title="Fullscreen" aria-label="Fullscreen">⛶</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(cinema);
    cinemaVideo = cinema.querySelector('video');
    const v = cinemaVideo;
    const wrap = cinema.querySelector('.ks-cinema-video-wrap');
    const seek = cinema.querySelector('.ks-seek');
    const play = cinema.querySelector('.ks-center-play');
    const bottomPlay = cinema.querySelector('.ks-bottom-play');
    const time = cinema.querySelector('.ks-time');
    const volume = cinema.querySelector('.ks-volume');
    const mute = cinema.querySelector('.ks-mute');
    const speed = cinema.querySelector('.ks-speed');
    const loading = cinema.querySelector('.ks-cinema-loading');
    const feedback = cinema.querySelector('.ks-cinema-feedback');
    let hideTimer = null, feedbackTimer = null, dragging = false;
    const fmt = seconds => { if (!Number.isFinite(seconds)) return '0:00'; const n=Math.floor(seconds); return `${Math.floor(n/60)}:${String(n%60).padStart(2,'0')}`; };
    const syncPlay = () => {
      const glyph = v.paused ? '▶' : 'Ⅱ';
      play.querySelector('span').textContent = glyph;
      play.setAttribute('aria-label', v.paused ? 'Play' : 'Pause');
      bottomPlay.textContent = glyph;
    };
    const syncMute = () => {
      mute.textContent = (v.muted || v.volume === 0) ? '🔇' : v.volume < .5 ? '🔉' : '🔊';
      volume.value = String(v.muted ? 0 : v.volume);
    };
    const showFeedback = glyph => {
      feedback.textContent = glyph;
      feedback.classList.remove('ks-feedback-visible');
      void feedback.offsetWidth;
      feedback.classList.add('ks-feedback-visible');
      clearTimeout(feedbackTimer);
      feedbackTimer = setTimeout(() => feedback.classList.remove('ks-feedback-visible'), 650);
    };
    const showControls = () => {
      cinema.classList.remove('ks-controls-hidden');
      clearTimeout(hideTimer);
      if (!v.paused && !dragging && !cinemaMini) hideTimer = setTimeout(() => cinema.classList.add('ks-controls-hidden'), 2600);
    };
    const togglePlayback = () => {
      if (v.paused) { v.play().catch(() => {}); showFeedback('▶'); }
      else { v.pause(); showFeedback('Ⅱ'); }
      showControls();
    };
    const seekBy = amount => { if (Number.isFinite(v.duration)) { v.currentTime = Math.max(0, Math.min(v.duration, v.currentTime + amount)); showFeedback(amount < 0 ? '↶ 10' : '↷ 10'); showControls(); } };
    play.addEventListener('click', togglePlayback);
    bottomPlay.addEventListener('click', togglePlayback);
    cinema.querySelector('.ks-back').addEventListener('click', () => seekBy(-10));
    cinema.querySelector('.ks-forward').addEventListener('click', () => seekBy(10));
    v.addEventListener('click', togglePlayback);
    v.addEventListener('play', syncPlay); v.addEventListener('pause', syncPlay);
    v.addEventListener('timeupdate', () => {
      if (!dragging && Number.isFinite(v.duration) && v.duration > 0) seek.value = String(v.currentTime / v.duration * 1000);
      time.textContent = `${fmt(v.currentTime)} / ${fmt(v.duration)}`;
    });
    v.addEventListener('loadedmetadata', () => { time.textContent = `0:00 / ${fmt(v.duration)}`; });
    v.addEventListener('waiting', () => { loading.hidden = false; });
    v.addEventListener('stalled', () => { if (!v.paused) loading.hidden = false; });
    v.addEventListener('playing', () => { loading.hidden = true; showControls(); });
    v.addEventListener('canplay', () => { loading.hidden = true; });
    v.addEventListener('ended', () => { loading.hidden = true; showControls(); });
    v.addEventListener('error', () => { loading.hidden = true; showControls(); });
    seek.addEventListener('input', () => { dragging = true; if (Number.isFinite(v.duration)) v.currentTime = Number(seek.value) / 1000 * v.duration; showControls(); });
    seek.addEventListener('change', () => { dragging = false; showControls(); });
    volume.addEventListener('input', () => { v.volume = Number(volume.value); v.muted = v.volume === 0; syncMute(); });
    mute.addEventListener('click', () => { v.muted = !v.muted; syncMute(); showControls(); });
    cinema.querySelector('.ks-volume-down').addEventListener('click', () => { v.muted = false; v.volume = Math.max(0, Math.round((v.volume - .1) * 10) / 10); syncMute(); showControls(); });
    cinema.querySelector('.ks-volume-up').addEventListener('click', () => { v.muted = false; v.volume = Math.min(1, Math.round((v.volume + .1) * 10) / 10); syncMute(); showControls(); });
    speed.addEventListener('change', () => { v.playbackRate = Number(speed.value); });
    cinema.querySelector('.ks-cinema-close').addEventListener('click', closeCinema);
    cinema.querySelector('.ks-minimize').addEventListener('click', () => { cinemaMini = !cinemaMini; cinema.classList.toggle('ks-mini', cinemaMini); cinema.querySelector('.ks-minimize').textContent = cinemaMini ? '□' : '−'; showControls(); });
    cinema.querySelector('.ks-fullscreen').addEventListener('click', () => { if (document.fullscreenElement) document.exitFullscreen?.(); else cinema.requestFullscreen?.().catch(()=>{}); });
    wrap.addEventListener('mousemove', showControls);
    wrap.addEventListener('touchstart', showControls, {passive:true});
    wrap.addEventListener('click', event => { if (event.target === wrap) togglePlayback(); });
    wrap.addEventListener('mouseleave', () => { if (!v.paused && !dragging) { clearTimeout(hideTimer); hideTimer=setTimeout(() => cinema.classList.add('ks-controls-hidden'), 700); } });
    cinema.addEventListener('keydown', event => { if (event.key === 'ArrowLeft') seekBy(-10); if (event.key === 'ArrowRight') seekBy(10); });
    v.src = slot.dataset.videoSrc || '';
    syncPlay(); syncMute(); showControls();
    if (cinema.requestFullscreen) cinema.requestFullscreen().catch(() => {});
    if (v.src) v.play().catch(() => {});
  }

  document.addEventListener('keydown', event => {
    if (!cinema || event.target.matches('input,select,textarea')) return;
    if (event.key === 'Escape' && !document.fullscreenElement) { if (cinemaMini) { cinemaMini = false; cinema.classList.remove('ks-mini'); } else closeCinema(); }
    if (event.key === ' ' || event.key.toLowerCase() === 'k') { event.preventDefault(); cinemaVideo?.paused ? cinemaVideo?.play().catch(()=>{}) : cinemaVideo?.pause(); }
    if (event.key.toLowerCase() === 'f') { if (document.fullscreenElement) document.exitFullscreen?.(); else cinema?.requestFullscreen?.().catch(()=>{}); }
    if (event.key.toLowerCase() === 'm' && cinemaVideo) { cinemaVideo.muted = !cinemaVideo.muted; const b=cinema.querySelector('.ks-mute'); if (b) b.textContent=cinemaVideo.muted?'🔇':'🔊'; }
    if (event.key === 'ArrowRight' && cinemaVideo) cinemaVideo.currentTime += 10;
    if (event.key === 'ArrowLeft' && cinemaVideo) cinemaVideo.currentTime -= 10;
  });

  searchBtn.addEventListener('click', () => { page = 1; loadMovies(); });
  search.addEventListener('keydown', event => { if (event.key === 'Enter') { page = 1; loadMovies(); } });
  if (yearSel) yearSel.addEventListener('change', () => { page = 1; loadMovies(); });
  sort.addEventListener('change', () => { page = 1; loadMovies(); });
  document.querySelectorAll('.free-chip').forEach(chip => chip.addEventListener('click', () => {
    document.querySelectorAll('.free-chip').forEach(item => item.classList.remove('active'));
    chip.classList.add('active');
    activeGenre = chip.dataset.genre;
    renderMovies();
  }));
  pagination.addEventListener('click', event => {
    const button = event.target.closest('[data-page]');
    if (!button) return;
    page = Number(button.dataset.page);
    loadMovies();
    document.querySelector('.free-catalogue').scrollIntoView({ behavior: 'smooth' });
  });

  grid.addEventListener('click', async event => {
    const playFileButton = event.target.closest('[data-play-file]');
    if (playFileButton) {
      const info = playFileButton.closest('.free-movie-info');
      const slot = info.querySelector('.free-player-slot');
      slot.dataset.videoSrc = playFileButton.dataset.playFile;
      openCinema(info.querySelector('h2')?.textContent || playFileButton.dataset.filename || 'K STREAMS', slot);
      return;
    }

    const watchButton = event.target.closest('[data-watch]');
    if (watchButton) {
      const id = watchButton.dataset.watch;
      const info = watchButton.closest('.free-movie-info');
      const slot = info.querySelector('.free-player-slot');
      if (cinema) { closeCinema(); watchButton.textContent = '▶ Play in K STREAMS'; return; }
      // Open the cinema shell immediately from the click so fullscreen is allowed by the browser.
      slot.dataset.videoSrc = '';
      openCinema(info.querySelector('h2')?.textContent || 'K STREAMS', slot);
      watchButton.disabled = true;
      watchButton.textContent = 'Finding MP4…';
      try {
        const files = await getFiles(id);
        if (!files.length) {
        } else if (cinemaVideo) {
          cinemaVideo.src = files[0].url;
          cinemaVideo.play().catch(() => {});
        }
      } catch (error) {
      } finally {
        watchButton.disabled = false;
        watchButton.textContent = '▶ Play in K STREAMS';
      }
      return;
    }

    const downloadButton = event.target.closest('[data-download]');
    if (downloadButton) {
      const id = downloadButton.dataset.download;
      const panel = downloadButton.closest('.free-movie-info').querySelector('.free-download-options');
      if (!panel.hidden) { panel.hidden = true; return; }
      panel.hidden = false;
      panel.textContent = 'Loading MP4 download options…';
      try {
        const files = await getFiles(id);
        renderFileChoices(panel, files, 'download');
      } catch (error) {
        panel.innerHTML = `<p>${escapeHtml(error.message)}</p>`;
      }
    }
  });

  loadMovies();
});
