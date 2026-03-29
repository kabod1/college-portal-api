const jwt = require('jsonwebtoken');
const { query } = require('../config/db');

/**
 * Verify JWT access token and attach user to req.user
 */
async function authenticate(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }

    const token = authHeader.split(' ')[1];
    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch (err) {
      if (err.name === 'TokenExpiredError') {
        return res.status(401).json({ error: 'Token expired', code: 'TOKEN_EXPIRED' });
      }
      return res.status(401).json({ error: 'Invalid token' });
    }

    // Fetch fresh user record — ensures disabled accounts are blocked immediately
    const result = await query(
      'SELECT id, email, role, college_id, first_name, last_name, is_active FROM users WHERE id = $1',
      [decoded.userId]
    );

    if (!result.rows.length || !result.rows[0].is_active) {
      return res.status(401).json({ error: 'Account not found or deactivated' });
    }

    req.user = result.rows[0];
    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Require one or more roles
 * Usage: requireRole('admin') or requireRole('admin', 'staff')
 */
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        error: `Access denied. Required role: ${roles.join(' or ')}`,
      });
    }
    next();
  };
}

/**
 * Allow access only to own resource OR admin/staff
 * Usage: selfOrStaff('id') — checks req.params.id against req.user.id
 */
function selfOrAbove(paramName = 'id') {
  return (req, res, next) => {
    const targetId = parseInt(req.params[paramName]);
    if (
      req.user.role === 'admin' ||
      req.user.role === 'staff' ||
      req.user.id === targetId
    ) {
      return next();
    }
    return res.status(403).json({ error: 'Access denied' });
  };
}

module.exports = { authenticate, requireRole, selfOrAbove };
