const express = require('express');
const { db } = require('../db/database');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

function enrich(m) {
  if (!m) return null;
  return {
    ...m,
    genres: db.getMovieGenres(m.id),
    is_premium: !!m.is_premium,
    is_featured: !!m.is_featured
  };
}

/** Extract Internet Archive identifier from known URL shapes. */
function extractArchiveId(movie) {
  const candidates = [
    movie.stream_url,
    movie.source_url,
    movie.download_url,
    movie.stream_path
  ].filter(Boolean).map(String);

  for (const url of candidates) {
    const embed = url.match(/archive\.org\/embed\/([^/?#]+)/i);
    if (embed) return decodeURIComponent(embed[1]);
    const details = url.match(/archive\.org\/details\/([^/?#]+)/i);
    if (details) return decodeURIComponent(details[1]);
    const download = url.match(/archive\.org\/download\/([^/?#]+)/i);
    if (download) return decodeURIComponent(download[1]);
  }
  return null;
}

function canUserWatch(movie, session) {
  if (!movie.is_premium) return true;
  if (!session || !session.userId) return false;
  return session.membership === 'premium' || session.role === 'admin';
}

router.get('/', (req, res) => {
  const { q, genre, year, yearFrom, yearTo, access, sort, page = 1 } = req.query;
  const limit = 24;
  const currentPage = Math.max(1, parseInt(page) || 1);
  const offset = (currentPage - 1) * limit;

  let movies = db.getAllMovies().map(enrich);

  if (q) {
    const term = q.toLowerCase();
    movies = movies.filter(m => m.title.toLowerCase().includes(term));
  }
  if (genre) {
    movies = movies.filter(m => m.genres && m.genres.includes(genre));
  }
  if (year) {
    movies = movies.filter(m => m.year == year);
  } else {
    const from = parseInt(yearFrom, 10);
    const to = parseInt(yearTo, 10);
    if (from) movies = movies.filter(m => m.year && m.year >= from);
    if (to) movies = movies.filter(m => m.year && m.year <= to);
  }
  if (access === 'free') {
    movies = movies.filter(m => !m.is_premium);
  } else if (access === 'premium') {
    movies = movies.filter(m => m.is_premium);
  }

  if (sort === 'title') movies.sort((a, b) => a.title.localeCompare(b.title));
  else if (sort === 'year') movies.sort((a, b) => (b.year || 0) - (a.year || 0));
  else if (sort === 'featured') movies.sort((a, b) => (b.is_featured ? 1 : 0) - (a.is_featured ? 1 : 0));
  else if (sort === 'popular') movies.sort((a, b) => (b.views || 0) - (a.views || 0));

  const total = movies.length;
  const paged = movies.slice(offset, offset + limit);

  const genres = db.getAllGenres().map(g => g.name);
  const years = [...new Set(db.getAllMovies().map(m => m.year).filter(Boolean))].sort((a, b) => b - a);

  res.render('catalogue', {
    title: 'Browse Movies',
    movies: paged,
    genres,
    years,
    filters: { q, genre, year, yearFrom, yearTo, access, sort },
    pagination: {
      page: currentPage,
      totalPages: Math.ceil(total / limit) || 1,
      total
    }
  });
});

router.get('/:id', (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) return res.status(404).render('error', { title: 'Not Found', message: 'Movie not found.' });

  const movie = enrich(db.getMovieById(id));
  if (!movie) return res.status(404).render('error', { title: 'Not Found', message: 'Movie not found.' });

  const related = db.getAllMovies()
    .filter(m => m.id !== id && movie.genres.some(g => db.getMovieGenres(m.id).includes(g)))
    .slice(0, 8)
    .map(enrich);

  let inWatchlist = false;
  if (req.session.userId) {
    inWatchlist = db.isInWatchlist(req.session.userId, id);
  }

  const canWatch = canUserWatch(movie, req.session);
  const archiveId = extractArchiveId(movie);

  res.render('movie', {
    title: movie.title,
    movie,
    related,
    inWatchlist,
    canWatch,
    archiveId,
    isLoggedIn: !!req.session.userId
  });
});

/**
 * Resolve a playable stream for a catalogue movie.
 * Prefer an in-app proxied MP4 from Internet Archive (same as Free Movies).
 * Free titles do not require login; premium titles do + membership.
 */
router.get('/:id/stream', async (req, res) => {
  const id = parseInt(req.params.id);
  const movie = db.getMovieById(id);
  if (!movie) return res.status(404).json({ error: 'Movie not found' });

  if (movie.is_premium) {
    if (!req.session || !req.session.userId) {
      return res.status(401).json({ error: 'Sign in required for this title.', code: 'AUTH_REQUIRED' });
    }
    if (req.session.membership !== 'premium' && req.session.role !== 'admin') {
      return res.status(403).json({ error: 'Premium membership required to watch this title.', code: 'PREMIUM_REQUIRED' });
    }
  }

  try {
    if (req.session && req.session.userId) {
      db.addHistory(req.session.userId, id, 0);
    }
    db.incrementViews(id);
  } catch (e) {}

  if (!movie.stream_url && !movie.stream_path) {
    return res.status(404).json({ error: 'No authorized stream configured for this title.' });
  }

  const archiveId = extractArchiveId(movie);
  if (archiveId) {
    try {
      const freeMovies = require('./free-movies');
      // Catalogue titles are curated; use non-strict so we can still deliver MP4s.
      const data = await freeMovies.getVerifiedMp4Files(archiveId, { strict: false });
      if (data.files && data.files.length) {
        // Prefer a mid-size file when possible (good quality without huge bandwidth).
        const sorted = [...data.files].sort((a, b) => a.size - b.size);
        const pick = sorted[Math.min(1, sorted.length - 1)] || sorted[0];
        const proxyUrl = `${pick.url}?strict=0`;
        return res.json({
          streamUrl: proxyUrl,
          title: movie.title,
          type: 'video/mp4',
          mode: 'proxy',
          archiveId,
          files: data.files.map(f => ({
            name: f.name,
            size: f.size,
            url: `${f.url}?strict=0`
          }))
        });
      }
    } catch (err) {
      console.warn('IA MP4 resolve failed, falling back to embed:', err.message);
    }

    // Fallback: embed player (still inside K STREAMS page)
    return res.json({
      streamUrl: movie.stream_url || `https://archive.org/embed/${archiveId}`,
      title: movie.title,
      type: 'embed',
      mode: 'embed',
      archiveId
    });
  }

  res.json({
    streamUrl: movie.stream_url,
    title: movie.title,
    type: 'video/mp4',
    mode: 'direct'
  });
});

/**
 * List in-app downloadable MP4s for a catalogue movie (proxied through K STREAMS).
 */
router.get('/:id/downloads', async (req, res) => {
  const id = parseInt(req.params.id);
  const movie = db.getMovieById(id);
  if (!movie) return res.status(404).json({ error: 'Movie not found' });

  if (movie.is_premium) {
    if (!req.session || !req.session.userId) {
      return res.status(401).json({ error: 'Sign in required.', code: 'AUTH_REQUIRED' });
    }
    if (req.session.membership !== 'premium' && req.session.role !== 'admin') {
      return res.status(403).json({ error: 'Premium membership required.', code: 'PREMIUM_REQUIRED' });
    }
  }

  const archiveId = extractArchiveId(movie);
  if (!archiveId) {
    return res.status(404).json({ error: 'No in-app download source is configured for this title.' });
  }

  try {
    const freeMovies = require('./free-movies');
    const data = await freeMovies.getVerifiedMp4Files(archiveId, { strict: false });
    if (!data.files || !data.files.length) {
      return res.status(404).json({ error: 'No MP4 files are available for in-app download on this title.' });
    }
    res.set('Cache-Control', 'public, max-age=300').json({
      title: movie.title,
      archiveId,
      files: data.files.map(f => ({
        name: f.name,
        size: f.size,
        format: f.format,
        // Force download through our proxy
        url: `${f.url}?strict=0&download=1`
      }))
    });
  } catch (error) {
    console.error('Catalogue downloads:', error.message);
    res.status(502).json({ error: 'Could not load downloadable files for this title right now.' });
  }
});

router.post('/:id/watchlist', requireAuth, (req, res) => {
  const id = parseInt(req.params.id);
  const added = db.toggleWatchlist(req.session.userId, id);
  res.json({ added });
});

router.post('/:id/progress', requireAuth, (req, res) => {
  const id = parseInt(req.params.id);
  const progress = Math.min(1, Math.max(0, parseFloat(req.body.progress) || 0));
  db.addHistory(req.session.userId, id, progress);
  res.json({ ok: true });
});

module.exports = router;
