const router = require('express').Router();
const { authenticate, requireRole } = require('../../middleware/auth');
const { query } = require('../../config/db');
const { getPagination, paginate } = require('../../utils/helpers');

router.use(authenticate);

// GET /courses
router.get('/', async (req, res, next) => {
  try {
    const { page, limit, offset } = getPagination(req.query);
    const { semester_id, college_id, lecturer_id } = req.query;
    const conditions = ['c.is_active = TRUE'];
    const params = [];
    let i = 1;

    // Students only see their college's courses
    const effectiveCollegeId = req.user.role === 'student' ? req.user.college_id : (college_id || null);
    if (effectiveCollegeId) { conditions.push(`c.college_id = $${i++}`); params.push(effectiveCollegeId); }
    if (semester_id) { conditions.push(`c.semester_id = $${i++}`); params.push(semester_id); }
    if (lecturer_id) { conditions.push(`c.lecturer_id = $${i++}`); params.push(lecturer_id); }

    const where = 'WHERE ' + conditions.join(' AND ');
    const total = await query(`SELECT COUNT(*) FROM courses c ${where}`, params);
    const rows = await query(
      `SELECT c.id, c.code, c.title, c.credits, c.max_capacity, c.description,
              u.first_name || ' ' || u.last_name as lecturer_name,
              col.name as college_name, s.name as semester_name,
              COUNT(e.id) as enrolled_count
       FROM courses c
       LEFT JOIN users u ON u.id = c.lecturer_id
       LEFT JOIN colleges col ON col.id = c.college_id
       LEFT JOIN semesters s ON s.id = c.semester_id
       LEFT JOIN enrollments e ON e.course_id = c.id AND e.status = 'enrolled'
       ${where}
       GROUP BY c.id, u.first_name, u.last_name, col.name, s.name
       ORDER BY c.code
       LIMIT $${i} OFFSET $${i + 1}`,
      [...params, limit, offset]
    );
    res.json(paginate(rows.rows, parseInt(total.rows[0].count), page, limit));
  } catch (err) { next(err); }
});

// POST /courses
router.post('/', requireRole('admin', 'staff'), async (req, res, next) => {
  try {
    const { code, title, description, credits, maxCapacity, lecturerId, collegeId, semesterId } = req.body;
    const result = await query(
      `INSERT INTO courses (code, title, description, credits, max_capacity, lecturer_id, college_id, semester_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [code, title, description, credits, maxCapacity || 30, lecturerId, collegeId || req.user.college_id, semesterId]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) { next(err); }
});

// GET /courses/:id
router.get('/:id', async (req, res, next) => {
  try {
    const result = await query(
      `SELECT c.*, u.first_name || ' ' || u.last_name as lecturer_name,
              col.name as college_name, s.name as semester_name,
              COUNT(e.id) as enrolled_count
       FROM courses c
       LEFT JOIN users u ON u.id = c.lecturer_id
       LEFT JOIN colleges col ON col.id = c.college_id
       LEFT JOIN semesters s ON s.id = c.semester_id
       LEFT JOIN enrollments e ON e.course_id = c.id AND e.status = 'enrolled'
       WHERE c.id = $1 GROUP BY c.id, u.first_name, u.last_name, col.name, s.name`,
      [req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Course not found' });
    res.json(result.rows[0]);
  } catch (err) { next(err); }
});

// PATCH /courses/:id
router.patch('/:id', requireRole('admin', 'staff'), async (req, res, next) => {
  try {
    const { title, description, credits, maxCapacity, lecturerId, isActive } = req.body;
    const result = await query(
      `UPDATE courses SET
         title = COALESCE($1, title),
         description = COALESCE($2, description),
         credits = COALESCE($3, credits),
         max_capacity = COALESCE($4, max_capacity),
         lecturer_id = COALESCE($5, lecturer_id),
         is_active = COALESCE($6, is_active)
       WHERE id = $7 RETURNING *`,
      [title, description, credits, maxCapacity, lecturerId, isActive, req.params.id]
    );
    res.json(result.rows[0]);
  } catch (err) { next(err); }
});

// GET /courses/:id/students
router.get('/:id/students', requireRole('admin', 'staff'), async (req, res, next) => {
  try {
    const result = await query(
      `SELECT u.id, u.first_name, u.last_name, u.email, sp.student_number, e.status, e.enrolled_at
       FROM enrollments e
       JOIN users u ON u.id = e.student_id
       LEFT JOIN student_profiles sp ON sp.user_id = u.id
       WHERE e.course_id = $1 ORDER BY u.last_name`,
      [req.params.id]
    );
    res.json(result.rows);
  } catch (err) { next(err); }
});

// POST /courses/:id/enroll — student self-enroll or admin enroll
router.post('/:id/enroll', async (req, res, next) => {
  try {
    const studentId = req.user.role === 'student' ? req.user.id : req.body.studentId;
    const semesterId = req.body.semesterId;

    // Check capacity
    const cap = await query(
      `SELECT c.max_capacity, COUNT(e.id) as enrolled
       FROM courses c LEFT JOIN enrollments e ON e.course_id = c.id AND e.status = 'enrolled'
       WHERE c.id = $1 GROUP BY c.max_capacity`,
      [req.params.id]
    );
    if (cap.rows.length && parseInt(cap.rows[0].enrolled) >= cap.rows[0].max_capacity) {
      return res.status(409).json({ error: 'Course is full' });
    }

    const result = await query(
      `INSERT INTO enrollments (student_id, course_id, semester_id, status)
       VALUES ($1, $2, $3, 'enrolled') RETURNING *`,
      [studentId, req.params.id, semesterId]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) { next(err); }
});

module.exports = router;
