document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('ytSearchForm');
  const query = document.getElementById('ytQuery');
  const status = document.getElementById('ytStatus');
  const results = document.getElementById('ytResults');
  const playerWrap = document.getElementById('ytPlayerWrap');
  const player = document.getElementById('ytPlayer');
  const nowTitle = document.getElementById('ytNowTitle');
  const isLoggedIn = !!window.__YT_USER__;

  function play(item) {
    player.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(item.id)}?autoplay=1&rel=0`;
    nowTitle.textContent = item.title;
    playerWrap.hidden = false;
    playerWrap.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function setDownloadUrl(url, title) {
    const urlInput = document.getElementById('ytDownloadUrl');
    if (urlInput) {
      urlInput.value = url;
      urlInput.dataset.title = title || '';
      document.getElementById('ytDownloadSection')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const q = query.value.trim();
    if (q.length < 2) return;
    status.textContent = 'Searching YouTube…';
    results.replaceChildren();
    try {
      const r = await fetch(`/api/youtube/search?q=${encodeURIComponent(q)}`);
      const data = await r.json();
      if (!r.ok) {
        let msg = data.error || 'Search failed.';
        if (data.fallback) {
          msg += ` You can also search on YouTube: `;
          status.textContent = msg;
          const a = document.createElement('a');
          a.href = data.fallback;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.textContent = 'Open YouTube search';
          a.className = 'btn btn-ghost btn-sm';
          status.appendChild(document.createTextNode(' '));
          status.appendChild(a);
          return;
        }
        throw new Error(msg);
      }
      status.textContent = `${data.length} result${data.length === 1 ? '' : 's'}`;
      data.forEach(item => {
        const card = document.createElement('article');
        card.className = 'yt-card';
        const img = document.createElement('img');
        img.src = item.thumbnail || `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`;
        img.alt = '';
        img.loading = 'lazy';
        img.onerror = () => { img.src = `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`; };
        const info = document.createElement('div');
        info.className = 'yt-card-info';
        const title = document.createElement('h3');
        title.textContent = item.title;
        const channel = document.createElement('p');
        channel.textContent = item.channel || '';
        const actions = document.createElement('div');
        actions.className = 'yt-card-actions';
        const watch = document.createElement('button');
        watch.className = 'btn btn-gold btn-sm';
        watch.type = 'button';
        watch.textContent = 'Watch';
        watch.addEventListener('click', () => play(item));
        const source = document.createElement('a');
        source.className = 'btn btn-ghost btn-sm';
        source.href = item.url;
        source.target = '_blank';
        source.rel = 'noopener noreferrer';
        source.textContent = 'YouTube';
        actions.append(watch, source);
        if (isLoggedIn) {
          const dl = document.createElement('button');
          dl.className = 'btn btn-ghost btn-sm';
          dl.type = 'button';
          dl.textContent = 'Download';
          dl.addEventListener('click', () => setDownloadUrl(item.url, item.title));
          actions.append(dl);
        }
        info.append(title, channel, actions);
        card.append(img, info);
        results.append(card);
      });
      if (!data.length) status.textContent = 'No videos found. Try another search.';
    } catch (err) {
      status.textContent = err.message;
    }
  });

  // ---- Download management (logged-in only) ----
  const downloadForm = document.getElementById('ytDownloadForm');
  const activeJob = document.getElementById('ytActiveJob');
  const progressFill = document.getElementById('ytProgressFill');
  const downloadStatus = document.getElementById('ytDownloadStatus');
  const downloadsList = document.getElementById('ytDownloadsList');
  let pollTimer = null;

  function formatBytes(n) {
    if (!n || n < 0) return '';
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
    if (n < 1073741824) return (n / 1048576).toFixed(1) + ' MB';
    return (n / 1073741824).toFixed(2) + ' GB';
  }

  function renderDownloads(list) {
    if (!downloadsList) return;
    downloadsList.replaceChildren();
    if (!list || !list.length) {
      const p = document.createElement('p');
      p.className = 'yt-status';
      p.textContent = 'No downloads yet.';
      downloadsList.appendChild(p);
      return;
    }
    list.forEach(d => {
      const row = document.createElement('div');
      row.className = 'yt-dl-row';
      const meta = document.createElement('div');
      meta.className = 'yt-dl-meta';
      const t = document.createElement('strong');
      t.textContent = d.title || d.video_id || `Download #${d.id}`;
      const sub = document.createElement('span');
      sub.className = 'yt-dl-sub';
      const parts = [d.status, d.quality];
      if (d.filesize) parts.push(formatBytes(d.filesize));
      if (d.created_at) parts.push(new Date(d.created_at).toLocaleString());
      sub.textContent = parts.filter(Boolean).join(' · ');
      meta.append(t, sub);
      if (d.error) {
        const err = document.createElement('span');
        err.className = 'yt-dl-error';
        err.textContent = d.error;
        meta.appendChild(err);
      }
      const actions = document.createElement('div');
      actions.className = 'yt-dl-actions';
      if (d.status === 'completed' && d.downloadUrl) {
        const a = document.createElement('a');
        a.href = d.downloadUrl;
        a.className = 'btn btn-gold btn-sm';
        a.textContent = 'Save file';
        a.download = '';
        actions.appendChild(a);
      }
      if (d.status === 'downloading' || d.status === 'queued') {
        const pct = document.createElement('span');
        pct.className = 'yt-dl-pct';
        pct.textContent = (d.progress || 0) + '%';
        actions.appendChild(pct);
      }
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'btn btn-ghost btn-sm';
      del.textContent = 'Remove';
      del.addEventListener('click', async () => {
        try {
          await fetch(`/api/youtube/downloads/${d.id}`, { method: 'DELETE', headers: { Accept: 'application/json' } });
          loadMyDownloads();
        } catch (_) {}
      });
      actions.appendChild(del);
      row.append(meta, actions);
      downloadsList.appendChild(row);
    });
  }

  async function loadMyDownloads() {
    if (!isLoggedIn || !downloadsList) return;
    try {
      const r = await fetch('/api/youtube/my-downloads', { headers: { Accept: 'application/json' } });
      if (!r.ok) throw new Error('Failed to load');
      const list = await r.json();
      renderDownloads(list);
    } catch (_) {
      downloadsList.innerHTML = '<p class="yt-status">Could not load downloads.</p>';
    }
  }

  function stopPolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  function startPolling(downloadId) {
    stopPolling();
    if (activeJob) activeJob.hidden = false;
    const tick = async () => {
      try {
        const r = await fetch(`/api/youtube/downloads/${downloadId}/status`, { headers: { Accept: 'application/json' } });
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || 'Status check failed');
        if (progressFill) progressFill.style.width = (data.progress || 0) + '%';
        if (downloadStatus) {
          if (data.status === 'completed') {
            downloadStatus.textContent = 'Download ready.';
            if (data.downloadUrl) {
              const a = document.createElement('a');
              a.href = data.downloadUrl;
              a.className = 'btn btn-gold btn-sm';
              a.style.marginLeft = '0.5rem';
              a.textContent = 'Save file';
              a.download = '';
              downloadStatus.appendChild(a);
            }
            stopPolling();
            loadMyDownloads();
          } else if (data.status === 'failed') {
            downloadStatus.textContent = data.error || 'Download failed.';
            stopPolling();
            loadMyDownloads();
          } else {
            downloadStatus.textContent = `Downloading… ${data.progress || 0}%`;
          }
        }
      } catch (err) {
        if (downloadStatus) downloadStatus.textContent = err.message;
        stopPolling();
      }
    };
    tick();
    pollTimer = setInterval(tick, 2000);
  }

  if (downloadForm) {
    downloadForm.addEventListener('submit', async e => {
      e.preventDefault();
      const url = document.getElementById('ytDownloadUrl').value.trim();
      const quality = document.getElementById('ytQuality').value;
      const rights = document.getElementById('ytRights').checked;
      const title = document.getElementById('ytDownloadUrl').dataset.title || '';
      if (downloadStatus) downloadStatus.textContent = 'Starting authorized download…';
      if (progressFill) progressFill.style.width = '0%';
      if (activeJob) activeJob.hidden = false;
      try {
        const r = await fetch('/api/youtube/download', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ url, quality, rightsConfirmed: rights, title })
        });
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || 'Download failed.');
        if (downloadStatus) downloadStatus.textContent = data.message || 'Download started.';
        if (data.downloadId) startPolling(data.downloadId);
        loadMyDownloads();
      } catch (err) {
        if (downloadStatus) downloadStatus.textContent = err.message;
      }
    });
  }

  loadMyDownloads();
});
