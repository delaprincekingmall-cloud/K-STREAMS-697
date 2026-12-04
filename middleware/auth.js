function requireAuth(req, res, next) {
  if (!req.session || !req.session.userId) {
    if (req.xhr || req.headers.accept?.includes('application/json')) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    return res.redirect('/login?redirect=' + encodeURIComponent(req.originalUrl));
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!req.session || !req.session.userId || req.session.role !== 'admin') {
    if (req.xhr || req.headers.accept?.includes('application/json')) {
      return res.status(403).json({ error: 'Administrator access required' });
    }
    return res.status(403).render('error', {
      title: 'Access Denied',
      message: 'You do not have permission to access the administrator area.',
      user: req.session.user || null
    });
  }
  next();
}

function requirePremium(req, res, next) {
  if (!req.session || !req.session.userId) {
    return res.status(401).json({ error: 'Login required' });
  }
  if (req.session.membership !== 'premium' && req.session.role !== 'admin') {
    return res.status(403).json({ error: 'Premium membership required', code: 'PREMIUM_REQUIRED' });
  }
  next();
}

function attachUser(req, res, next) {
  if (req.session && req.session.userId) {
    res.locals.user = {
      id: req.session.userId,
      username: req.session.username,
      email: req.session.email,
      role: req.session.role,
      membership: req.session.membership
    };
    req.user = res.locals.user;
  } else {
    res.locals.user = null;
    req.user = null;
  }
  next();
}

module.exports = { requireAuth, requireAdmin, requirePremium, attachUser };
