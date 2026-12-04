const express = require('express');
const { db } = require('../db/database');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

function canWatchEpisode(ep, session) {
  if (!ep.is_premium) return true;
  if (!session || !session.userId) return false;
  return session.membership === 'premium' || session.role === 'admin';
}

function extractArchiveId(ep) {
  if (ep.archive_id) return ep.archive_id;
  const candidates = [ep.stream_url, ep.download_url].filter(Boolean).map(String);
  for (const url of candidates) {
    const m = url.match(/archive\.org\/(?:embed|details|download)\/([^/?#]+)/i);
    if (m) return decodeURIComponent(m[1]);
  }
  return null;
}

router.get('/', (req, res) => {
  const q = (req.query.q || '').trim().toLowerCase();
  const year = req.query.year || '';
  const yearFrom = parseInt(req.query.yearFrom, 10);
  const yearTo = parseInt(req.query.yearTo, 10);
  let list = db.getAllSeries().map(s => ({
    ...s,
    is_premium: !!s.is_premium,
    is_featured: !!s.is_featured,
    season_count: db.getSeasonsBySeries(s.id).length,
    episode_count: db.getEpisodesBySeries(s.id).length
  }));
  if (q) list = list.filter(s => s.title.toLowerCase().includes(q));
  if (year) {
    const y = parseInt(year, 10);
    if (y) list = list.filter(s => s.year == y);
  } else if (yearFrom || yearTo) {
    const from = yearFrom || 1890;
    const to = yearTo || 2030;
    list = list.filter(s => s.year && s.year >= from && s.year <= to);
  }
  const years = [...new Set(db.getAllSeries().map(s => s.year).filter(Boolean))].sort((a, b) => b - a);
  const featured = list.filter(s => s.is_featured);
  res.render('series/index', {
    title: 'Series',
    series: list,
    featured,
    years,
    filters: { q, year, yearFrom: req.query.yearFrom || '', yearTo: req.query.yearTo || '' }
  });
});

router.get('/:id', (req, res) => {
  const id = parseInt(req.params.id);
  const series = db.getSeriesById(id);
  if (!series) return res.status(404).render('error', { title: 'Not Found', message: 'Series not found.' });

  const seasons = db.getSeasonsBySeries(id).map(season => ({
    ...season,
    episodes: db.getEpisodesBySeason(season.id)
  }));
  const allEps = db.getEpisodesBySeries(id);
  const firstEp = allEps[0] || null;

  res.render('series/detail', {
    title: series.title,
    series: { ...series, is_premium: !!series.is_premium, is_featured: !!series.is_featured },
    seasons,
    firstEp,
    isLoggedIn: !!req.session.userId
  });
});

router.get('/:seriesId/watch/:episodeId', (req, res) => {
  const seriesId = parseInt(req.params.seriesId);
  const episodeId = parseInt(req.params.episodeId);
  const series = db.getSeriesById(seriesId);
  const episode = db.getEpisodeById(episodeId);
  if (!series || !episode || episode.series_id !== seriesId) {
    return res.status(404).render('error', { title: 'Not Found', message: 'Episode not found.' });
  }

  const canWatch = canWatchEpisode(episode, req.session);
  const nextEp = db.getNextEpisode(episodeId);
  const episodes = db.getEpisodesBySeries(seriesId);
  const seasons = db.getSeasonsBySeries(seriesId).map(season => ({
    ...season,
    episodes: db.getEpisodesBySeason(season.id)
  }));

  let progress = 0;
  if (req.session.userId) {
    progress = db.getEpisodeProgress(req.session.userId, episodeId);
  }

  res.render('series/watch', {
    title: `${series.title} · S${episode.season_number}E${episode.episode_number}`,
    series,
    episode: { ...episode, is_premium: !!episode.is_premium },
    nextEp,
    episodes,
    seasons,
    canWatch,
    progress,
    isLoggedIn: !!req.session.userId
  });
});

router.get('/:seriesId/episode/:episodeId/stream', async (req, res) => {
  const seriesId = parseInt(req.params.seriesId);
  const episodeId = parseInt(req.params.episodeId);
  const episode = db.getEpisodeById(episodeId);
  if (!episode || episode.series_id !== seriesId) {
    return res.status(404).json({ error: 'Episode not found' });
  }

  if (episode.is_premium) {
    if (!req.session || !req.session.userId) {
      return res.status(401).json({ error: 'Sign in required.', code: 'AUTH_REQUIRED' });
    }
    if (req.session.membership !== 'premium' && req.session.role !== 'admin') {
      return res.status(403).json({ error: 'Premium required.', code: 'PREMIUM_REQUIRED' });
    }
  }

  try {
    if (req.session && req.session.userId) {
      db.addEpisodeHistory(req.session.userId, episodeId, 0);
    }
    db.incrementEpisodeViews(episodeId);
    db.incrementSeriesViews(seriesId);
  } catch (e) {}

  const archiveId = extractArchiveId(episode);
  if (archiveId) {
    try {
      const freeMovies = require('./free-movies');
      const data = await freeMovies.getVerifiedMp4Files(archiveId, { strict: false });
      if (data.files && data.files.length) {
        const sorted = [...data.files].sort((a, b) => a.size - b.size);
        const pick = sorted[Math.min(1, sorted.length - 1)] || sorted[0];
        return res.json({
          streamUrl: `${pick.url}?strict=0`,
          title: episode.title,
          mode: 'proxy',
          archiveId,
          intro_end_sec: episode.intro_end_sec || 0,
          credits_start_sec: episode.credits_start_sec || null,
          duration_sec: episode.duration_sec || null,
          files: data.files.map(f => ({ name: f.name, size: f.size, url: `${f.url}?strict=0` }))
        });
      }
    } catch (err) {
      console.warn('Series IA resolve failed:', err.message);
    }
    return res.json({
      streamUrl: episode.stream_url || `https://archive.org/embed/${archiveId}`,
      title: episode.title,
      mode: 'embed',
      archiveId,
      intro_end_sec: episode.intro_end_sec || 0,
      credits_start_sec: episode.credits_start_sec || null
    });
  }

  if (!episode.stream_url) {
    return res.status(404).json({ error: 'No stream configured for this episode.' });
  }
  res.json({
    streamUrl: episode.stream_url,
    title: episode.title,
    mode: episode.stream_url.includes('/embed/') ? 'embed' : 'direct',
    intro_end_sec: episode.intro_end_sec || 0,
    credits_start_sec: episode.credits_start_sec || null,
    duration_sec: episode.duration_sec || null
  });
});

router.get('/:seriesId/episode/:episodeId/downloads', async (req, res) => {
  const seriesId = parseInt(req.params.seriesId);
  const episodeId = parseInt(req.params.episodeId);
  const episode = db.getEpisodeById(episodeId);
  if (!episode || episode.series_id !== seriesId) {
    return res.status(404).json({ error: 'Episode not found' });
  }
  if (episode.is_premium) {
    if (!req.session || !req.session.userId) {
      return res.status(401).json({ error: 'Sign in required.', code: 'AUTH_REQUIRED' });
    }
    if (req.session.membership !== 'premium' && req.session.role !== 'admin') {
      return res.status(403).json({ error: 'Premium required.', code: 'PREMIUM_REQUIRED' });
    }
  }

  const archiveId = extractArchiveId(episode);
  if (!archiveId) {
    return res.status(404).json({ error: 'No in-app download source for this episode.' });
  }
  try {
    const freeMovies = require('./free-movies');
    const data = await freeMovies.getVerifiedMp4Files(archiveId, { strict: false });
    if (!data.files || !data.files.length) {
      return res.status(404).json({ error: 'No MP4 files available for download.' });
    }
    res.json({
      title: episode.title,
      files: data.files.map(f => ({
        name: f.name,
        size: f.size,
        url: `${f.url}?strict=0&download=1`
      }))
    });
  } catch (err) {
    res.status(502).json({ error: 'Could not load download options.' });
  }
});

router.post('/:seriesId/episode/:episodeId/progress', (req, res) => {
  if (!req.session || !req.session.userId) return res.json({ ok: true });
  const episodeId = parseInt(req.params.episodeId);
  const progress = Math.min(1, Math.max(0, parseFloat(req.body.progress) || 0));
  db.addEpisodeHistory(req.session.userId, episodeId, progress);
  res.json({ ok: true });
});

module.exports = router;
