const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const { query, transaction } = require('../../config/db');
const { createError } = require('../../utils/helpers');

function signAccessToken(userId, role, collegeId) {
  return jwt.sign(
    { userId, role, collegeId },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '15m' }
  );
}

function signRefreshToken(userId) {
  return jwt.sign(
    { userId },
    process.env.JWT_REFRESH_SECRET,
    { expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d' }
  );
}

async function login(email, password) {
  const result = await query(
    `SELECT u.id, u.email, u.password_hash, u.role, u.college_id,
            u.first_name, u.last_name, u.is_active,
            c.name as college_name, c.slug as college_slug
     FROM users u
     LEFT JOIN colleges c ON c.id = u.college_id
     WHERE u.email = $1`,
    [email.toLowerCase().trim()]
  );

  if (!result.rows.length) {
    throw createError('Invalid email or password', 401);
  }

  const user = result.rows[0];

  if (!user.is_active) {
    throw createError('Your account has been deactivated. Please contact administration.', 401);
  }

  const valid = await bcrypt.compare(password, user.password_hash);
  if (!valid) {
    throw createError('Invalid email or password', 401);
  }

  // Update last login
  await query('UPDATE users SET last_login = NOW() WHERE id = $1', [user.id]);

  const accessToken = signAccessToken(user.id, user.role, user.college_id);
  const refreshToken = signRefreshToken(user.id);

  // Store refresh token
  await query(
    `INSERT INTO refresh_tokens (user_id, token, expires_at)
     VALUES ($1, $2, NOW() + INTERVAL '7 days')`,
    [user.id, refreshToken]
  );

  return {
    accessToken,
    refreshToken,
    user: {
      id: user.id,
      email: user.email,
      role: user.role,
      firstName: user.first_name,
      lastName: user.last_name,
      collegeId: user.college_id,
      collegeName: user.college_name,
      collegeSlug: user.college_slug,
    },
  };
}

async function refreshTokens(token) {
  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_REFRESH_SECRET);
  } catch {
    throw createError('Invalid or expired refresh token', 401);
  }

  const stored = await query(
    'SELECT * FROM refresh_tokens WHERE token = $1 AND is_revoked = FALSE AND expires_at > NOW()',
    [token]
  );

  if (!stored.rows.length) {
    throw createError('Refresh token not found or expired', 401);
  }

  const userResult = await query(
    'SELECT id, role, college_id, is_active FROM users WHERE id = $1',
    [decoded.userId]
  );

  if (!userResult.rows.length || !userResult.rows[0].is_active) {
    throw createError('User account not found or deactivated', 401);
  }

  const user = userResult.rows[0];

  // Rotate — revoke old, issue new
  await query('UPDATE refresh_tokens SET is_revoked = TRUE WHERE token = $1', [token]);

  const newAccessToken = signAccessToken(user.id, user.role, user.college_id);
  const newRefreshToken = signRefreshToken(user.id);

  await query(
    `INSERT INTO refresh_tokens (user_id, token, expires_at)
     VALUES ($1, $2, NOW() + INTERVAL '7 days')`,
    [user.id, newRefreshToken]
  );

  return { accessToken: newAccessToken, refreshToken: newRefreshToken };
}

async function logout(token) {
  await query('UPDATE refresh_tokens SET is_revoked = TRUE WHERE token = $1', [token]);
}

async function forgotPassword(email) {
  const result = await query('SELECT id, first_name FROM users WHERE email = $1', [email.toLowerCase()]);
  if (!result.rows.length) return; // Silent — don't reveal if email exists

  const token = uuidv4();
  await query(
    `INSERT INTO password_resets (user_id, token, expires_at)
     VALUES ($1, $2, NOW() + INTERVAL '1 hour')
     ON CONFLICT (user_id) DO UPDATE
     SET token = $2, expires_at = NOW() + INTERVAL '1 hour', used = FALSE`,
    [result.rows[0].id, token]
  );

  return { token, name: result.rows[0].first_name };
}

async function resetPassword(token, newPassword) {
  const result = await query(
    'SELECT user_id FROM password_resets WHERE token = $1 AND used = FALSE AND expires_at > NOW()',
    [token]
  );

  if (!result.rows.length) {
    throw createError('Reset token is invalid or has expired', 400);
  }

  const hash = await bcrypt.hash(newPassword, 12);
  const userId = result.rows[0].user_id;

  await transaction(async (client) => {
    await client.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, userId]);
    await client.query('UPDATE password_resets SET used = TRUE WHERE token = $1', [token]);
    await client.query('UPDATE refresh_tokens SET is_revoked = TRUE WHERE user_id = $1', [userId]);
  });
}

async function changePassword(userId, currentPassword, newPassword) {
  const result = await query('SELECT password_hash FROM users WHERE id = $1', [userId]);
  const valid = await bcrypt.compare(currentPassword, result.rows[0].password_hash);
  if (!valid) throw createError('Current password is incorrect', 400);

  const hash = await bcrypt.hash(newPassword, 12);
  await query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, userId]);
}

module.exports = { login, refreshTokens, logout, forgotPassword, resetPassword, changePassword };
