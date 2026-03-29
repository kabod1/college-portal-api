const router = require('express').Router();
const { body, validationResult } = require('express-validator');
const { authenticate, requireRole } = require('../../middleware/auth');
const { query } = require('../../config/db');
const { computeGrade, createError } = require('../../utils/helpers');

router.use(authenticate);

function validate(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ error: 'Validation failed', details: errors.array() });
  next();
}

// GET /grades/courses/:courseId — all grade records for a course
router.get('/courses/:courseId', requireRole('admin', 'staff'), async (req, res, next) => {
  try {
    const result = await query(
      `SELECT e.id as enrollment_id,
              u.first_name, u.last_name, sp.student_number,
              json_agg(json_build_object(
                'id', g.id,
                'type', g.assessment_type,
                'score', g.score,
                'maxScore', g.max_score,
                'weight', g.weight,
                'remarks', g.remarks
              ) ORDER BY g.assessment_type) FILTER (WHERE g.id IS NOT NULL) as grades,
              fg.total_score, fg.letter_grade, fg.gpa_points
       FROM enrollments e
       JOIN users u ON u.id = e.student_id
       LEFT JOIN student_profiles sp ON sp.user_id = u.id
       LEFT JOIN grades g ON g.enrollment_id = e.id
       LEFT JOIN final_grades fg ON fg.enrollment_id = e.id
       WHERE e.course_id = $1
       GROUP BY e.id, u.first_name, u.last_name, sp.student_number, fg.total_score, fg.letter_grade, fg.gpa_points
       ORDER BY u.last_name`,
      [req.params.courseId]
    );
    res.json(result.rows);
  } catch (err) { next(err); }
});

// POST /grades/courses/:courseId — enter a grade record
router.post('/courses/:courseId', requireRole('admin', 'staff'),
  [
    body('enrollmentId').isInt(),
    body('assessmentType').isIn(['assignment', 'quiz', 'midterm', 'final', 'practical', 'presentation']),
    body('score').isFloat({ min: 0 }),
    body('maxScore').isFloat({ min: 1 }),
    body('weight').isFloat({ min: 0, max: 100 }),
  ],
  validate,
  async (req, res, next) => {
    try {
      const { enrollmentId, assessmentType, score, maxScore, weight, remarks } = req.body;
      const result = await query(
        `INSERT INTO grades (enrollment_id, assessment_type, score, max_score, weight, graded_by, graded_at, remarks)
         VALUES ($1, $2, $3, $4, $5, $6, NOW(), $7)
         ON CONFLICT (enrollment_id, assessment_type) DO UPDATE
         SET score = $3, max_score = $4, weight = $5, graded_by = $6, graded_at = NOW(), remarks = $7
         RETURNING *`,
        [enrollmentId, assessmentType, score, maxScore, weight, req.user.id, remarks || null]
      );
      res.status(201).json(result.rows[0]);
    } catch (err) { next(err); }
  }
);

// PATCH /grades/:id — update a grade
router.patch('/:id', requireRole('admin', 'staff'), async (req, res, next) => {
  try {
    const { score, maxScore, remarks } = req.body;
    const result = await query(
      `UPDATE grades SET score = COALESCE($1, score), max_score = COALESCE($2, max_score),
       remarks = COALESCE($3, remarks), graded_at = NOW() WHERE id = $4 RETURNING *`,
      [score, maxScore, remarks, req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Grade not found' });
    res.json(result.rows[0]);
  } catch (err) { next(err); }
});

// POST /grades/courses/:courseId/final — compute and publish final grades
router.post('/courses/:courseId/final', requireRole('admin'), async (req, res, next) => {
  try {
    const enrollments = await query(
      `SELECT e.id, SUM(g.score / g.max_score * g.weight) as weighted_score
       FROM enrollments e
       JOIN grades g ON g.enrollment_id = e.id
       WHERE e.course_id = $1
       GROUP BY e.id`,
      [req.params.courseId]
    );

    const updates = [];
    for (const row of enrollments.rows) {
      const pct = parseFloat(row.weighted_score) || 0;
      const { letter, points } = computeGrade(pct);
      await query(
        `INSERT INTO final_grades (enrollment_id, total_score, letter_grade, gpa_points, status, published)
         VALUES ($1, $2, $3, $4, $5, TRUE)
         ON CONFLICT (enrollment_id) DO UPDATE
         SET total_score = $2, letter_grade = $3, gpa_points = $4, status = $5, published = TRUE`,
        [row.id, pct, letter, points, pct >= 50 ? 'pass' : 'fail']
      );
      updates.push({ enrollmentId: row.id, pct, letter, points });
    }

    res.json({ message: `Final grades published for ${updates.length} students`, grades: updates });
  } catch (err) { next(err); }
});

// GET /grades/students/:studentId/transcript
router.get('/students/:studentId/transcript', async (req, res, next) => {
  try {
    if (req.user.role === 'student' && req.user.id !== parseInt(req.params.studentId)) {
      return res.status(403).json({ error: 'Access denied' });
    }
    const result = await query(
      `SELECT ay.label as academic_year, s.name as semester,
              c.code, c.title, c.credits,
              fg.total_score, fg.letter_grade, fg.gpa_points, fg.status
       FROM enrollments e
       JOIN courses c ON c.id = e.course_id
       JOIN semesters s ON s.id = e.semester_id
       JOIN academic_years ay ON ay.id = s.academic_year_id
       LEFT JOIN final_grades fg ON fg.enrollment_id = e.id
       WHERE e.student_id = $1 AND fg.published = TRUE
       ORDER BY ay.label, s.start_date, c.code`,
      [req.params.studentId]
    );

    // Compute cumulative GPA
    const rows = result.rows;
    const totalPoints = rows.reduce((sum, r) => sum + (parseFloat(r.gpa_points) * parseInt(r.credits)), 0);
    const totalCredits = rows.reduce((sum, r) => sum + parseInt(r.credits), 0);
    const cumulativeGpa = totalCredits ? (totalPoints / totalCredits).toFixed(2) : '0.00';

    res.json({ transcript: rows, cumulativeGpa, totalCredits });
  } catch (err) { next(err); }
});

module.exports = router;
