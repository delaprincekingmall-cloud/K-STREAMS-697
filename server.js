require('dotenv').config();
const express = require('express');
const session = require('express-session');
const path = require('path');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const { initDatabase } = require('./db/database');
const { attachUser } = require('./middleware/auth');

const app = express();

// Required when running behind a reverse proxy (Render, Railway, etc.)
app.set('trust proxy', 1);
const PORT = process.env.PORT || 3000;

// Initialize DB
initDatabase();

// Security
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      imgSrc: ["'self'", "data:", "https:", "http:"],
      mediaSrc: ["'self'", "https:", "http:", "blob:"],
      frameSrc: ["'self'", "https://archive.org", "https://www.youtube.com", "https://www.youtube-nocookie.com"],
      connectSrc: ["'self'", "https:", "http:"]
    }
  },
  crossOriginEmbedderPolicy: false
}));
app.use(cors({ origin: false })); // same-origin primarily

// Rate limit general
const generalLimiter = rateLimit({
  windowMs: 1 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false
});
app.use(generalLimiter);

// Body & static
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Sessions (MemoryStore for simplicity; replace with Redis/SQLite store in production scale)
app.use(session({
  secret: process.env.SESSION_SECRET || 'kstreams-fallback-secret-change-me',
  resave: false,
  saveUninitialized: false,
  cookie: {
    secure: process.env.NODE_ENV === 'production',
    httpOnly: true,
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
    sameSite: 'lax'
  }
}));

app.use(attachUser);

// View engine
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Locals
app.use((req, res, next) => {
  res.locals.siteName = 'K STREAMS';
  res.locals.currentPath = req.path;
  next();
});

// Health check for Render / load balancers (before catch-all routes)
app.get('/healthz', (req, res) => {
  res.status(200).json({ ok: true, service: 'k-streams' });
});

// Routes
app.use('/', require('./routes/home'));
app.use('/', require('./routes/auth'));
app.use('/movies', require('./routes/movies'));
app.use('/series', require('./routes/series'));
app.use('/', require('./routes/free-movies'));
app.use('/', require('./routes/youtube'));
app.use('/admin', require('./routes/admin'));

// 404
app.use((req, res) => {
  res.status(404).render('error', {
    title: 'Page Not Found',
    message: 'The page you are looking for does not exist.'
  });
});

// Error handler
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).render('error', {
    title: 'Server Error',
    message: process.env.NODE_ENV === 'production' ? 'Something went wrong.' : err.message
  });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`\n🎬 K STREAMS is running on 0.0.0.0:${PORT}`);
  console.log(`   Admin login: ${process.env.ADMIN_EMAIL || 'admin@kstreams.local'}`);
  console.log(`   Default password: (see ADMIN_PASSWORD env)\n`);
});
