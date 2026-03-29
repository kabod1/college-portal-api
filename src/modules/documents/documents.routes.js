const router = require('express').Router();
const { authenticate, requireRole } = require('../../middleware/auth');
const { query } = require('../../config/db');
const { getPagination, paginate } = require('../../utils/helpers');

router.use(authenticate);

// GET /documents — list own documents (student/staff) or all (admin)
router.get('/', async (req, res, next) => {
  try {
    const { page, limit, offset } = getPagination(req.query);
    const { type } = req.query;
    const params = [];
    const conditions = [];
    let i = 1;

    if (req.user.role !== 'admin') {
      conditions.push(`d.user_id = $${i++}`);
      params.push(req.user.id);
    } else if (req.query.user_id) {
      conditions.push(`d.user_id = $${i++}`);
      params.push(req.query.user_id);
    }

    if (type) { conditions.push(`d.document_type = $${i++}`); params.push(type); }

    const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
    const countResult = await query(
      `SELECT COUNT(*) FROM documents d ${where}`,
      params
    );
    const result = await query(
      `SELECT d.*, u.first_name || ' ' || u.last_name as owner_name
       FROM documents d
       JOIN users u ON u.id = d.user_id
       ${where}
       ORDER BY d.created_at DESC LIMIT $${i++} OFFSET $${i++}`,
      [...params, limit, offset]
    );
    res.json(paginate(result.rows, parseInt(countResult.rows[0].count), page, limit));
  } catch (err) { next(err); }
});

// POST /documents — upload document record (file URL from Cloudinary)
router.post('/', async (req, res, next) => {
  try {
    const { documentType, title, fileUrl, description, expiresAt } = req.body;
    const result = await query(
      `INSERT INTO documents (user_id, document_type, title, file_url, description, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [req.user.id, documentType, title, fileUrl, description || null, expiresAt || null]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) { next(err); }
});

// GET /documents/:id
router.get('/:id', async (req, res, next) => {
  try {
    const result = await query(
      `SELECT d.*, u.first_name || ' ' || u.last_name as owner_name
       FROM documents d JOIN users u ON u.id = d.user_id
       WHERE d.id = $1`,
      [req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Document not found' });
    const doc = result.rows[0];
    if (req.user.role !== 'admin' && doc.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Access denied' });
    }
    res.json(doc);
  } catch (err) { next(err); }
});

// PATCH /documents/:id — update title/description/status (admin or owner)
router.patch('/:id', async (req, res, next) => {
  try {
    const existing = await query('SELECT * FROM documents WHERE id = $1', [req.params.id]);
    if (!existing.rows.length) return res.status(404).json({ error: 'Document not found' });
    if (req.user.role !== 'admin' && existing.rows[0].user_id !== req.user.id) {
      return res.status(403).json({ error: 'Access denied' });
    }
    const { title, description, status } = req.body;
    const result = await query(
      `UPDATE documents SET
         title = COALESCE($1, title),
         description = COALESCE($2, description),
         status = COALESCE($3, status),
         updated_at = NOW()
       WHERE id = $4 RETURNING *`,
      [title, description, status, req.params.id]
    );
    res.json(result.rows[0]);
  } catch (err) { next(err); }
});

// DELETE /documents/:id — owner or admin
router.delete('/:id', async (req, res, next) => {
  try {
    const existing = await query('SELECT * FROM documents WHERE id = $1', [req.params.id]);
    if (!existing.rows.length) return res.status(404).json({ error: 'Document not found' });
    if (req.user.role !== 'admin' && existing.rows[0].user_id !== req.user.id) {
      return res.status(403).json({ error: 'Access denied' });
    }
    await query('DELETE FROM documents WHERE id = $1', [req.params.id]);
    res.json({ message: 'Document deleted' });
  } catch (err) { next(err); }
});

// POST /documents/:id/verify — admin marks document as verified
router.post('/:id/verify', requireRole('admin'), async (req, res, next) => {
  try {
    const result = await query(
      `UPDATE documents SET status = 'verified', verified_by = $1, verified_at = NOW()
       WHERE id = $2 RETURNING *`,
      [req.user.id, req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Document not found' });
    res.json(result.rows[0]);
  } catch (err) { next(err); }
});

module.exports = router;
