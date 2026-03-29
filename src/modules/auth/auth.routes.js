const router = require('express').Router();
const { body, validationResult } = require('express-validator');
const authService = require('./auth.service');
const { authenticate } = require('../../middleware/auth');

function validate(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ error: 'Validation failed', details: errors.array() });
  }
  next();
}

// POST /api/v1/auth/login
router.post('/login',
  [
    body('email').isEmail().normalizeEmail(),
    body('password').notEmpty().isLength({ min: 6 }),
  ],
  validate,
  async (req, res, next) => {
    try {
      const result = await authService.login(req.body.email, req.body.password);
      res.json(result);
    } catch (err) { next(err); }
  }
);

// POST /api/v1/auth/refresh
router.post('/refresh', async (req, res, next) => {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) return res.status(400).json({ error: 'Refresh token required' });
    const tokens = await authService.refreshTokens(refreshToken);
    res.json(tokens);
  } catch (err) { next(err); }
});

// POST /api/v1/auth/logout
router.post('/logout', authenticate, async (req, res, next) => {
  try {
    const { refreshToken } = req.body;
    if (refreshToken) await authService.logout(refreshToken);
    res.json({ message: 'Logged out successfully' });
  } catch (err) { next(err); }
});

// POST /api/v1/auth/forgot-password
router.post('/forgot-password',
  [body('email').isEmail().normalizeEmail()],
  validate,
  async (req, res, next) => {
    try {
      await authService.forgotPassword(req.body.email);
      // Always return 200 — don't reveal if email exists
      res.json({ message: 'If that email exists, a reset link has been sent.' });
    } catch (err) { next(err); }
  }
);

// POST /api/v1/auth/reset-password/:token
router.post('/reset-password/:token',
  [body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters')],
  validate,
  async (req, res, next) => {
    try {
      await authService.resetPassword(req.params.token, req.body.password);
      res.json({ message: 'Password reset successfully' });
    } catch (err) { next(err); }
  }
);

// GET /api/v1/auth/me
router.get('/me', authenticate, (req, res) => {
  const { id, email, role, college_id, first_name, last_name } = req.user;
  res.json({ id, email, role, collegeId: college_id, firstName: first_name, lastName: last_name });
});

// PATCH /api/v1/auth/me/password
router.patch('/me/password', authenticate,
  [
    body('currentPassword').notEmpty(),
    body('newPassword').isLength({ min: 8 }),
  ],
  validate,
  async (req, res, next) => {
    try {
      await authService.changePassword(req.user.id, req.body.currentPassword, req.body.newPassword);
      res.json({ message: 'Password changed successfully' });
    } catch (err) { next(err); }
  }
);

module.exports = router;
