const express = require('express');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { db } = require('../db/database');
const { requireAdmin } = require('../middleware/auth');

const router = express.Router();
router.use(requireAdmin);

const uploadDir = process.env.UPLOAD_DIR || path.join(__dirname, '..', 'public', 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const unique = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const ext = path.extname(file.originalname).toLowerCase() || '.jpg';
    cb(null, 'poster-' + unique + ext);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (/^image\/(jpeg|png|webp|gif)$/.test(file.mimetype)) cb(null, true);
    else cb(new Error('Only image files allowed'));
  }
});

function logActivity(adminId, action, details, ip) {
  try { db.logActivity(adminId, action, details, ip); } catch (e) {}
}

router.get('/', (req, res) => {
  const stats = db.getStats();
  const recentLogs = db.getRecentLogs(10);
  res.render('admin/dashboard', { title: 'Admin Dashboard', stats, recentLogs });
});

router.get('/movies', (req, res) => {
  const movies = db.getAllMovies().map(m => {
    const server = m.server_id ? db.getServerById(m.server_id) : null;
    return { ...m, server_name: server ? server.name : null };
  });
  res.render('admin/movies', { title: 'Manage Movies', movies });
});

router.get('/movies/new', (req, res) => {
  const servers = db.getAllServers();
  const genres = db.getAllGenres();
  res.render('admin/movie-form', {
    title: 'Add Movie', movie: null, servers, genres, selectedGenres: [], error: null
  });
});

router.post('/movies', upload.single('poster'), (req, res) => {
  const { title, year, description, is_premium, is_featured, server_id, stream_url, stream_path, genres } = req.body;
  const servers = db.getAllServers();
  const allGenres = db.getAllGenres();

  if (!title || !title.trim()) {
    return res.render('admin/movie-form', {
      title: 'Add Movie', movie: req.body, servers, genres: allGenres,
      selectedGenres: Array.isArray(genres) ? genres : (genres ? [genres] : []),
      error: 'Title is required.'
    });
  }

  let posterUrl = req.body.poster_url || null;
  if (req.file) posterUrl = '/uploads/' + req.file.filename;

  try {
    const movie = db.createMovie({
      title: title.trim(),
      year: year ? parseInt(year) : null,
      description: description || null,
      poster_url: posterUrl,
      is_premium: is_premium === '1' || is_premium === 'on',
      is_featured: is_featured === '1' || is_featured === 'on',
      server_id: server_id ? parseInt(server_id) : null,
      stream_path: stream_path || null,
      stream_url: stream_url || null,
      genres: Array.isArray(genres) ? genres : (genres ? [genres] : [])
    });
    logActivity(req.session.userId, 'movie_create', `Created movie: ${title} (ID ${movie.id})`, req.ip);
    res.redirect('/admin/movies');
  } catch (err) {
    console.error(err);
    res.render('admin/movie-form', {
      title: 'Add Movie', movie: req.body, servers, genres: allGenres,
      selectedGenres: Array.isArray(genres) ? genres : [],
      error: 'Failed to create movie: ' + err.message
    });
  }
});

router.get('/movies/:id/edit', (req, res) => {
  const movie = db.getMovieById(req.params.id);
  if (!movie) return res.status(404).render('error', { title: 'Not Found', message: 'Movie not found.' });
  const servers = db.getAllServers();
  const genres = db.getAllGenres();
  const selectedGenres = db.getMovieGenres(movie.id).map(name => {
    const g = genres.find(x => x.name === name);
    return g ? String(g.id) : null;
  }).filter(Boolean);
  res.render('admin/movie-form', {
    title: 'Edit Movie', movie, servers, genres, selectedGenres, error: null
  });
});

router.post('/movies/:id', upload.single('poster'), (req, res) => {
  const id = parseInt(req.params.id);
  const movie = db.getMovieById(id);
  if (!movie) return res.status(404).render('error', { title: 'Not Found', message: 'Movie not found.' });

  const { title, year, description, is_premium, is_featured, server_id, stream_url, stream_path, genres, poster_url, backdrop_url } = req.body;
  let posterUrl = poster_url || movie.poster_url;
  if (req.file) posterUrl = '/uploads/' + req.file.filename;

  try {
    db.updateMovie(id, {
      title: title.trim(),
      year: year ? parseInt(year) : null,
      description: description || null,
      poster_url: posterUrl,
      is_premium: is_premium === '1' || is_premium === 'on',
      is_featured: is_featured === '1' || is_featured === 'on',
      server_id: server_id ? parseInt(server_id) : null,
      stream_path: stream_path || null,
      stream_url: stream_url || null,
      genres: Array.isArray(genres) ? genres : (genres ? [genres] : [])
    });
    logActivity(req.session.userId, 'movie_update', `Updated movie: ${title} (ID ${id})`, req.ip);
    res.redirect('/admin/movies');
  } catch (err) {
    console.error(err);
    const servers = db.getAllServers();
    const allGenres = db.getAllGenres();
    res.render('admin/movie-form', {
      title: 'Edit Movie',
      movie: { ...movie, ...req.body },
      servers, genres: allGenres,
      selectedGenres: Array.isArray(genres) ? genres : [],
      error: 'Update failed: ' + err.message
    });
  }
});

router.post('/movies/:id/delete', (req, res) => {
  const id = parseInt(req.params.id);
  const movie = db.getMovieById(id);
  if (movie) {
    db.deleteMovie(id);
    logActivity(req.session.userId, 'movie_delete', `Deleted movie: ${movie.title}`, req.ip);
  }
  res.redirect('/admin/movies');
});

router.get('/servers', (req, res) => {
  const servers = db.getAllServers();
  res.render('admin/servers', { title: 'Server Management', servers });
});

router.get('/servers/new', (req, res) => {
  res.render('admin/server-form', { title: 'Add Server', server: null, error: null });
});

router.post('/servers', (req, res) => {
  const { name, base_url, type, notes, is_active } = req.body;
  if (!name || !base_url) {
    return res.render('admin/server-form', {
      title: 'Add Server', server: req.body, error: 'Name and Base URL are required.'
    });
  }
  try {
    const server = db.createServer({
      name: name.trim(), base_url: base_url.trim(), type: type || 'mp4',
      notes: notes || null, is_active: is_active === '1' || is_active === 'on'
    });
    logActivity(req.session.userId, 'server_create', `Created server: ${name}`, req.ip);
    res.redirect('/admin/servers');
  } catch (err) {
    res.render('admin/server-form', { title: 'Add Server', server: req.body, error: err.message });
  }
});

router.get('/servers/:id/edit', (req, res) => {
  const server = db.getServerById(req.params.id);
  if (!server) return res.status(404).render('error', { title: 'Not Found', message: 'Server not found.' });
  res.render('admin/server-form', { title: 'Edit Server', server, error: null });
});

router.post('/servers/:id', (req, res) => {
  const id = parseInt(req.params.id);
  const { name, base_url, type, notes, is_active } = req.body;
  if (!name || !base_url) {
    return res.render('admin/server-form', {
      title: 'Edit Server', server: { id, ...req.body }, error: 'Name and Base URL are required.'
    });
  }
  db.updateServer(id, {
    name: name.trim(), base_url: base_url.trim(), type: type || 'mp4',
    notes: notes || null, is_active: is_active === '1' || is_active === 'on'
  });
  logActivity(req.session.userId, 'server_update', `Updated server: ${name}`, req.ip);
  res.redirect('/admin/servers');
});

router.post('/servers/:id/delete', (req, res) => {
  const id = parseInt(req.params.id);
  const server = db.getServerById(id);
  if (server) {
    db.deleteServer(id);
    logActivity(req.session.userId, 'server_delete', `Deleted server: ${server.name}`, req.ip);
  }
  res.redirect('/admin/servers');
});

router.get('/users', (req, res) => {
  const { q, membership, status } = req.query;
  let users = db.getAllUsers();
  if (q) {
    const term = q.toLowerCase();
    users = users.filter(u => u.username.toLowerCase().includes(term) || u.email.toLowerCase().includes(term));
  }
  if (membership) users = users.filter(u => u.membership === membership);
  if (status) users = users.filter(u => u.status === status);
  res.render('admin/users', { title: 'User Management', users, filters: { q, membership, status } });
});

router.post('/users/:id/membership', (req, res) => {
  const id = parseInt(req.params.id);
  const { membership } = req.body;
  if (!['free', 'premium'].includes(membership)) return res.status(400).send('Invalid membership');
  const user = db.getUserById(id);
  if (!user) return res.status(404).send('User not found');
  db.updateUser(id, { membership });
  logActivity(req.session.userId, 'user_membership', `Set ${user.username} to ${membership}`, req.ip);
  res.redirect('/admin/users');
});

router.post('/users/:id/status', (req, res) => {
  const id = parseInt(req.params.id);
  const { status } = req.body;
  if (!['active', 'suspended'].includes(status)) return res.status(400).send('Invalid status');
  const user = db.getUserById(id);
  if (!user) return res.status(404).send('User not found');
  if (user.role === 'admin') return res.status(400).send('Cannot suspend admin accounts.');
  db.updateUser(id, { status });
  logActivity(req.session.userId, 'user_status', `Set ${user.username} to ${status}`, req.ip);
  res.redirect('/admin/users');
});

router.post('/users/:id/delete', (req, res) => {
  const id = parseInt(req.params.id);
  const user = db.getUserById(id);
  if (!user) return res.redirect('/admin/users');
  if (user.role === 'admin') return res.status(400).send('Cannot delete admin accounts.');
  if (id === req.session.userId) return res.status(400).send('Cannot delete yourself.');
  db.deleteUser(id);
  logActivity(req.session.userId, 'user_delete', `Deleted user: ${user.username}`, req.ip);
  res.redirect('/admin/users');
});

router.get('/settings', (req, res) => {
  const settings = db.getSettings();
  res.render('admin/settings', { title: 'Platform Settings', settings, message: null });
});

router.post('/settings', (req, res) => {
  const allowed = ['site_name', 'site_tagline', 'logo_url', 'homepage_hero_title', 'homepage_hero_subtitle', 'membership_info'];
  const updates = {};
  for (const key of allowed) {
    if (req.body[key] !== undefined) updates[key] = req.body[key];
  }
  db.updateSettings(updates);
  logActivity(req.session.userId, 'settings_update', 'Updated platform settings', req.ip);
  const settings = db.getSettings();
  res.render('admin/settings', { title: 'Platform Settings', settings, message: 'Settings saved successfully.' });
});

// ── Series admin ──────────────────────────────────────────
router.get('/series', (req, res) => {
  const list = db.getAllSeries().map(s => ({
    ...s,
    seasons: db.getSeasonsBySeries(s.id).length,
    episodes: db.getEpisodesBySeries(s.id).length
  }));
  res.render('admin/series', { title: 'Manage Series', series: list });
});

router.get('/series/new', (req, res) => {
  const servers = db.getAllServers();
  res.render('admin/series-form', { title: 'Add Series', series: null, servers, error: null });
});

router.post('/series', upload.single('poster'), (req, res) => {
  const { title, year, description, is_premium, is_featured, server_id, genres, poster_url } = req.body;
  if (!title || !title.trim()) {
    return res.render('admin/series-form', {
      title: 'Add Series', series: req.body, servers: db.getAllServers(), error: 'Title is required.'
    });
  }
  let poster = poster_url || null;
  if (req.file) poster = '/uploads/' + req.file.filename;
  const s = db.createSeries({
    title: title.trim(),
    year: year ? parseInt(year) : null,
    description: description || null,
    poster_url: poster,
    is_premium: is_premium === '1' || is_premium === 'on',
    is_featured: is_featured === '1' || is_featured === 'on',
    server_id: server_id ? parseInt(server_id) : null,
    genres: genres ? String(genres).split(',').map(g => g.trim()).filter(Boolean) : []
  });
  logActivity(req.session.userId, 'series_create', `Created series: ${title} (ID ${s.id})`, req.ip);
  res.redirect('/admin/series/' + s.id);
});

router.get('/series/:id', (req, res) => {
  const series = db.getSeriesById(req.params.id);
  if (!series) return res.status(404).render('error', { title: 'Not Found', message: 'Series not found.' });
  const seasons = db.getSeasonsBySeries(series.id).map(season => ({
    ...season,
    episodes: db.getEpisodesBySeason(season.id)
  }));
  const servers = db.getAllServers();
  res.render('admin/series-detail', { title: series.title, series, seasons, servers, message: null });
});

router.get('/series/:id/edit', (req, res) => {
  const series = db.getSeriesById(req.params.id);
  if (!series) return res.status(404).render('error', { title: 'Not Found', message: 'Series not found.' });
  res.render('admin/series-form', { title: 'Edit Series', series, servers: db.getAllServers(), error: null });
});

router.post('/series/:id', upload.single('poster'), (req, res) => {
  const series = db.getSeriesById(req.params.id);
  if (!series) return res.status(404).render('error', { title: 'Not Found', message: 'Series not found.' });
  const { title, year, description, is_premium, is_featured, server_id, genres, poster_url, backdrop_url } = req.body;
  let poster = poster_url || series.poster_url;
  if (req.file) poster = '/uploads/' + req.file.filename;
  db.updateSeries(series.id, {
    title: title.trim(),
    year: year ? parseInt(year) : null,
    description: description || null,
    poster_url: poster,
    is_premium: is_premium === '1' || is_premium === 'on',
    is_featured: is_featured === '1' || is_featured === 'on',
    server_id: server_id ? parseInt(server_id) : null,
    genres: genres ? String(genres).split(',').map(g => g.trim()).filter(Boolean) : []
  });
  logActivity(req.session.userId, 'series_update', `Updated series: ${title}`, req.ip);
  res.redirect('/admin/series/' + series.id);
});

router.post('/series/:id/delete', (req, res) => {
  const series = db.getSeriesById(req.params.id);
  if (!series) return res.redirect('/admin/series');
  db.deleteSeries(series.id);
  logActivity(req.session.userId, 'series_delete', `Deleted series: ${series.title}`, req.ip);
  res.redirect('/admin/series');
});

router.post('/series/:id/seasons', (req, res) => {
  const series = db.getSeriesById(req.params.id);
  if (!series) return res.redirect('/admin/series');
  const { season_number, title } = req.body;
  db.createSeason({
    series_id: series.id,
    season_number: season_number || 1,
    title: title || `Season ${season_number || 1}`
  });
  logActivity(req.session.userId, 'season_create', `Added season to ${series.title}`, req.ip);
  res.redirect('/admin/series/' + series.id);
});

router.post('/seasons/:id/delete', (req, res) => {
  const season = db.getSeasonById(req.params.id);
  if (!season) return res.redirect('/admin/series');
  const sid = season.series_id;
  db.deleteSeason(season.id);
  res.redirect('/admin/series/' + sid);
});

router.post('/series/:id/episodes', (req, res) => {
  const series = db.getSeriesById(req.params.id);
  if (!series) return res.redirect('/admin/series');
  const {
    season_id, episode_number, title, description, stream_url, archive_id,
    download_url, server_id, duration_sec, intro_end_sec, credits_start_sec, is_premium,
    poster_url, screenshot_url
  } = req.body;
  const season = db.getSeasonById(season_id);
  if (!season || season.series_id !== series.id) {
    return res.redirect('/admin/series/' + series.id);
  }
  db.createEpisode({
    series_id: series.id,
    season_id: season.id,
    season_number: season.season_number,
    episode_number: episode_number || 1,
    title: title || `Episode ${episode_number || 1}`,
    description: description || null,
    poster_url: poster_url || screenshot_url || null,
    stream_url: stream_url || null,
    archive_id: archive_id || null,
    download_url: download_url || null,
    server_id: server_id ? parseInt(server_id) : series.server_id,
    duration_sec: duration_sec || null,
    intro_end_sec: intro_end_sec || 0,
    credits_start_sec: credits_start_sec || null,
    is_premium: is_premium === '1' || is_premium === 'on'
  });
  logActivity(req.session.userId, 'episode_create', `Added episode to ${series.title}`, req.ip);
  res.redirect('/admin/series/' + series.id);
});

router.post('/episodes/:id/delete', (req, res) => {
  const ep = db.getEpisodeById(req.params.id);
  if (!ep) return res.redirect('/admin/series');
  const sid = ep.series_id;
  db.deleteEpisode(ep.id);
  res.redirect('/admin/series/' + sid);
});

module.exports = router;
