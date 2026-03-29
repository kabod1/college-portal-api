const router = require('express').Router();
const { authenticate, requireRole } = require('../../middleware/auth');
const { query } = require('../../config/db');

router.use(authenticate);

// GET /leave — admin/staff see all; student sees own
router.get('/', async (req, res, next) => {
  try {
    const isAdmin = ['admin'].includes(req.user.role);
    const params = isAdmin ? [req.user.college_id] : [req.user.id];
    const where = isAdmin
      ? 'u.college_id = $1'
      : 'lr.user_id = $1';

    const result = await query(
      `SELECT lr.id, lr.leave_type, lr.start_date, lr.end_date, lr.reason,
              lr.status, lr.reviewed_at,
              u.first_name || ' ' || u.last_name as requester_name, u.role as requester_role,
              rv.first_name || ' ' || rv.last_name as reviewed_by_name
       FROM leave_requests lr
       JOIN users u ON u.id = lr.user_id
       LEFT JOIN users rv ON rv.id = lr.reviewed_by
       WHERE ${where}
       ORDER BY lr.created_at DESC`,
      params
    );
    res.json(result.rows);
  } catch (err) { next(err); }
});

// POST /leave
router.post('/', async (req, res, next) => {
  try {
    const { leaveType, startDate, endDate, reason } = req.body;
    const result = await query(
      `INSERT INTO leave_requests (user_id, leave_type, start_date, end_date, reason, status)
       VALUES ($1, $2, $3, $4, $5, 'pending') RETURNING *`,
      [req.user.id, leaveType, startDate, endDate, reason]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) { next(err); }
});

// GET /leave/:id
router.get('/:id', async (req, res, next) => {
  try {
    const result = await query('SELECT * FROM leave_requests WHERE id = $1', [req.params.id]);
    if (!result.rows.length) return res.status(404).json({ error: 'Not found' });
    const leave = result.rows[0];
    if (req.user.role === 'student' && leave.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Access denied' });
    }
    res.json(leave);
  } catch (err) { next(err); }
});

// PATCH /leave/:id/review — admin approves/rejects
router.patch('/:id/review', requireRole('admin'), async (req, res, next) => {
  try {
    const { status, comments } = req.body;
    if (!['approved', 'rejected'].includes(status)) {
      return res.status(400).json({ error: 'status must be approved or rejected' });
    }
    const result = await query(
      `UPDATE leave_requests SET status = $1, reviewed_by = $2, reviewed_at = NOW(),
       reason = CASE WHEN $3 IS NOT NULL THEN reason || E'\n\nAdmin note: ' || $3 ELSE reason END
       WHERE id = $4 RETURNING *`,
      [status, req.user.id, comments || null, req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Leave request not found' });
    res.json(result.rows[0]);
  } catch (err) { next(err); }
});

module.exports = router;
