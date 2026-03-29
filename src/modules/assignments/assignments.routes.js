const router = require('express').Router();
const { authenticate, requireRole } = require('../../middleware/auth');
const { query } = require('../../config/db');

router.use(authenticate);

// GET /assignments/courses/:courseId
router.get('/courses/:courseId', async (req, res, next) => {
  try {
    const result = await query(
      `SELECT a.*, u.first_name || ' ' || u.last_name as created_by_name,
              COUNT(sub.id) as submission_count
       FROM assignments a
       JOIN users u ON u.id = a.created_by
       LEFT JOIN assignment_submissions sub ON sub.assignment_id = a.id
       WHERE a.course_id = $1 AND a.is_published = TRUE
       GROUP BY a.id, u.first_name, u.last_name ORDER BY a.due_date`,
      [req.params.courseId]
    );
    res.json(result.rows);
  } catch (err) { next(err); }
});

// POST /assignments/courses/:courseId
router.post('/courses/:courseId', requireRole('admin', 'staff'), async (req, res, next) => {
  try {
    const { title, description, dueDate, maxMarks, isPublished } = req.body;
    const result = await query(
      `INSERT INTO assignments (course_id, created_by, title, description, due_date, max_marks, is_published)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [req.params.courseId, req.user.id, title, description, dueDate, maxMarks || 100, isPublished !== false]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) { next(err); }
});

// GET /assignments/:id
router.get('/:id', async (req, res, next) => {
  try {
    const result = await query('SELECT * FROM assignments WHERE id = $1', [req.params.id]);
    if (!result.rows.length) return res.status(404).json({ error: 'Assignment not found' });
    res.json(result.rows[0]);
  } catch (err) { next(err); }
});

// POST /assignments/:id/submit — student submits
router.post('/:id/submit', requireRole('student'), async (req, res, next) => {
  try {
    const { fileUrl, note } = req.body;
    const assignment = await query('SELECT * FROM assignments WHERE id = $1', [req.params.id]);
    if (!assignment.rows.length) return res.status(404).json({ error: 'Assignment not found' });

    const late = new Date() > new Date(assignment.rows[0].due_date);
    const result = await query(
      `INSERT INTO assignment_submissions (assignment_id, student_id, file_url, status, submitted_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (assignment_id, student_id) DO UPDATE
       SET file_url = $3, status = $4, submitted_at = NOW()
       RETURNING *`,
      [req.params.id, req.user.id, fileUrl || null, late ? 'late' : 'submitted']
    );
    res.status(201).json(result.rows[0]);
  } catch (err) { next(err); }
});

// GET /assignments/:id/submissions — staff/admin see all
router.get('/:id/submissions', requireRole('admin', 'staff'), async (req, res, next) => {
  try {
    const result = await query(
      `SELECT sub.*, u.first_name, u.last_name, sp.student_number
       FROM assignment_submissions sub
       JOIN users u ON u.id = sub.student_id
       LEFT JOIN student_profiles sp ON sp.user_id = u.id
       WHERE sub.assignment_id = $1 ORDER BY sub.submitted_at`,
      [req.params.id]
    );
    res.json(result.rows);
  } catch (err) { next(err); }
});

// PATCH /assignments/submissions/:id/grade
router.patch('/submissions/:id/grade', requireRole('admin', 'staff'), async (req, res, next) => {
  try {
    const { marksAwarded, feedback } = req.body;
    const result = await query(
      `UPDATE assignment_submissions
       SET marks_awarded = $1, feedback = $2, graded_at = NOW(), status = 'graded'
       WHERE id = $3 RETURNING *`,
      [marksAwarded, feedback || null, req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Submission not found' });
    res.json(result.rows[0]);
  } catch (err) { next(err); }
});

module.exports = router;
