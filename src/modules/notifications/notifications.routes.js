const router = require('express').Router();
const { authenticate } = require('../../middleware/auth');
const { query } = require('../../config/db');
const { getPagination, paginate } = require('../../utils/helpers');

router.use(authenticate);

// GET /notifications
router.get('/', async (req, res, next) => {
  try {
    const { page, limit, offset } = getPagination(req.query);
    const total = await query('SELECT COUNT(*) FROM notifications WHERE user_id = $1', [req.user.id]);
    const result = await query(
      `SELECT * FROM notifications WHERE user_id = $1
       ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
      [req.user.id, limit, offset]
    );
    res.json(paginate(result.rows, parseInt(total.rows[0].count), page, limit));
  } catch (err) { next(err); }
});

// PATCH /notifications/:id/read
router.patch('/:id/read', async (req, res, next) => {
  try {
    await query('UPDATE notifications SET is_read = TRUE WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id]);
    res.json({ message: 'Marked as read' });
  } catch (err) { next(err); }
});

// POST /notifications/read-all
router.post('/read-all', async (req, res, next) => {
  try {
    const result = await query('UPDATE notifications SET is_read = TRUE WHERE user_id = $1', [req.user.id]);
    res.json({ message: 'All notifications marked as read', count: result.rowCount });
  } catch (err) { next(err); }
});

module.exports = router;
