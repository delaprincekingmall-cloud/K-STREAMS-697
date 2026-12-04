const express = require('express');
const { db } = require('../db/database');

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

router.get('/', (req, res) => {
  const all = db.getAllMovies().map(enrich);
  const featured = all.filter(m => m.is_featured).slice(0, 12);
  const trending = [...all].sort((a, b) => (b.views || 0) - (a.views || 0)).slice(0, 16);
  const recent = all.slice(0, 16);
  const free = all.filter(m => !m.is_premium).slice(0, 16);
  const genres = db.getAllGenres().map(g => g.name);

  const horror = all.filter(m => (m.genres || []).some(g => /horror/i.test(g))).slice(0, 14);
  const comedy = all.filter(m => (m.genres || []).some(g => /comedy/i.test(g))).slice(0, 14);
  const actionAdventure = all.filter(m => (m.genres || []).some(g => /action|adventure|western/i.test(g))).slice(0, 14);
  const classics = [...all].filter(m => m.year && m.year < 1950).sort((a, b) => (b.views || 0) - (a.views || 0)).slice(0, 14);
  const sciFi = all.filter(m => (m.genres || []).some(g => /sci-fi|fantasy/i.test(g))).slice(0, 14);

  const hero = featured[0] || trending[0] || all[0] || null;

  const seriesList = db.getAllSeries().map(s => ({
    ...s,
    is_premium: !!s.is_premium,
    is_featured: !!s.is_featured,
    episode_count: db.getEpisodesBySeries(s.id).length
  }));
  const featuredSeries = seriesList.filter(s => s.is_featured).slice(0, 12);
  const allSeriesRow = seriesList.slice(0, 14);

  const settings = db.getSettings();

  res.render('index', {
    title: settings.site_name || 'K STREAMS',
    hero,
    featured,
    trending,
    recent,
    free,
    horror,
    comedy,
    actionAdventure,
    classics,
    sciFi,
    featuredSeries,
    allSeriesRow,
    genres,
    settings
  });
});

router.get('/search', (req, res) => {
  const q = (req.query.q || '').trim();
  if (!q) return res.redirect('/movies');
  res.redirect('/movies?q=' + encodeURIComponent(q));
});

module.exports = router;
