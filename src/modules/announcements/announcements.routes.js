const router = require('express').Router();
const { authenticate, requireRole } = require('../../middleware/auth');
const { query } = require('../../config/db');
const { getPagination, paginate } = require('../../utils/helpers');

router.use(authenticate);

// GET — list announcements visible to the current user
router.get('/', async (req, res, next) => {
  try {
    const { page, limit, offset } = getPagination(req.query);
    const { role, college_id, course_id } = req.user;

    const result = await query(
      `SELECT a.id, a.title, a.body, a.target_role, a.course_id,
              a.is_published, a.published_at,
              u.first_name || ' ' || u.last_name as author,
              c.name as college_name
       FROM announcements a
       JOIN users u ON u.id = a.created_by
       LEFT JOIN colleges c ON c.id = a.college_id
       WHERE a.is_published = TRUE
         AND a.college_id = $1
         AND (a.target_role IS NULL OR a.target_role = $2)
         AND ($3::int IS NULL OR a.course_id = $3)
       ORDER BY a.published_at DESC
       LIMIT $4 OFFSET $5`,
      [college_id, role, course_id || null, limit, offset]
    );

    const total = await query(
      `SELECT COUNT(*) FROM announcements WHERE is_published = TRUE AND college_id = $1
       AND (target_role IS NULL OR target_role = $2)`,
      [college_id, role]
    );

    res.json(paginate(result.rows, parseInt(total.rows[0].count), page, limit));
  } catch (err) { next(err); }
});

// POST
router.post('/', requireRole('admin', 'staff'), async (req, res, next) => {
  try {
    const { title, body, targetRole, courseId, isPublished } = req.body;
    const result = await query(
      `INSERT INTO announcements (college_id, created_by, title, body, target_role, course_id, is_published, published_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, CASE WHEN $7 THEN NOW() ELSE NULL END)
       RETURNING *`,
      [req.user.college_id, req.user.id, title, body, targetRole || null, courseId || null, isPublished !== false]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) { next(err); }
});

// GET /:id
router.get('/:id', async (req, res, next) => {
  try {
    const result = await query(
      `SELECT a.*, u.first_name || ' ' || u.last_name as author
       FROM announcements a JOIN users u ON u.id = a.created_by WHERE a.id = $1`,
      [req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Announcement not found' });
    res.json(result.rows[0]);
  } catch (err) { next(err); }
});

// PATCH /:id
router.patch('/:id', requireRole('admin', 'staff'), async (req, res, next) => {
  try {
    const { title, body, isPublished } = req.body;
    const result = await query(
      `UPDATE announcements SET
         title = COALESCE($1, title),
         body = COALESCE($2, body),
         is_published = COALESCE($3, is_published),
         published_at = CASE WHEN $3 = TRUE AND published_at IS NULL THEN NOW() ELSE published_at END
       WHERE id = $4 RETURNING *`,
      [title, body, isPublished, req.params.id]
    );
    res.json(result.rows[0]);
  } catch (err) { next(err); }
});

// DELETE /:id
router.delete('/:id', requireRole('admin'), async (req, res, next) => {
  try {
    await query('DELETE FROM announcements WHERE id = $1', [req.params.id]);
    res.json({ message: 'Deleted' });
  } catch (err) { next(err); }
});

module.exports = router;
