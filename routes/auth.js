const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const { db } = require('../db/database');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: { error: 'Too many attempts. Please try again later.' }
});

router.get('/register', (req, res) => {
  if (req.session.userId) return res.redirect('/');
  res.render('register', { title: 'Create Account', error: null, form: {} });
});

router.post('/register', authLimiter, (req, res) => {
  const { username, email, password, confirmPassword } = req.body;
  const form = { username, email };

  if (!username || !email || !password) {
    return res.render('register', { title: 'Create Account', error: 'All fields are required.', form });
  }
  if (username.length < 3 || username.length > 30) {
    return res.render('register', { title: 'Create Account', error: 'Username must be 3-30 characters.', form });
  }
  if (!/^[a-zA-Z0-9_]+$/.test(username)) {
    return res.render('register', { title: 'Create Account', error: 'Username may only contain letters, numbers and underscore.', form });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.render('register', { title: 'Create Account', error: 'Please enter a valid email address.', form });
  }
  if (password.length < 8) {
    return res.render('register', { title: 'Create Account', error: 'Password must be at least 8 characters.', form });
  }
  if (password !== confirmPassword) {
    return res.render('register', { title: 'Create Account', error: 'Passwords do not match.', form });
  }

  try {
    const existing = db.getAllUsers().find(u => 
      u.username.toLowerCase() === username.toLowerCase() || 
      u.email.toLowerCase() === email.toLowerCase()
    );
    if (existing) {
      return res.render('register', { title: 'Create Account', error: 'Username or email already in use.', form });
    }

    const hash = bcrypt.hashSync(password, 12);
    const user = db.createUser({ username, email, password_hash: hash });

    req.session.userId = user.id;
    req.session.username = user.username;
    req.session.email = user.email;
    req.session.role = user.role;
    req.session.membership = user.membership;

    res.redirect('/');
  } catch (err) {
    console.error('Register error:', err);
    res.render('register', { title: 'Create Account', error: 'Registration failed. Please try again.', form });
  }
});

router.get('/login', (req, res) => {
  if (req.session.userId) return res.redirect('/');
  res.render('login', { title: 'Sign In', error: null, redirect: req.query.redirect || '/' });
});

router.post('/login', authLimiter, (req, res) => {
  const { email, password, redirect } = req.body;
  const target = redirect && redirect.startsWith('/') ? redirect : '/';

  if (!email || !password) {
    return res.render('login', { title: 'Sign In', error: 'Email and password are required.', redirect: target });
  }

  try {
    const user = db.getUserByEmail(email);
    if (!user || !bcrypt.compareSync(password, user.password_hash)) {
      return res.render('login', { title: 'Sign In', error: 'Invalid email or password.', redirect: target });
    }
    if (user.status === 'suspended') {
      return res.render('login', { title: 'Sign In', error: 'Your account has been suspended. Contact support.', redirect: target });
    }

    req.session.userId = user.id;
    req.session.username = user.username;
    req.session.email = user.email;
    req.session.role = user.role;
    req.session.membership = user.membership;

    res.redirect(target);
  } catch (err) {
    console.error('Login error:', err);
    res.render('login', { title: 'Sign In', error: 'Login failed. Please try again.', redirect: target });
  }
});

router.post('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/'));
});

router.get('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/'));
});

router.get('/profile', requireAuth, (req, res) => {
  const user = db.getUserById(req.session.userId);
  const history = db.getHistory(req.session.userId);
  const watchlist = db.getWatchlist(req.session.userId);

  res.render('profile', {
    title: 'My Profile',
    profile: user,
    history,
    watchlist
  });
});

module.exports = router;
