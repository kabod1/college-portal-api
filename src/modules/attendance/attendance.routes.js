const router = require('express').Router();
const { authenticate, requireRole } = require('../../middleware/auth');
const { query, transaction } = require('../../config/db');

router.use(authenticate);

// POST /attendance/sessions — open a new session
router.post('/sessions', requireRole('admin', 'staff'), async (req, res, next) => {
  try {
    const { courseId, sessionDate, timetableSlotId } = req.body;
    const result = await query(
      `INSERT INTO attendance_sessions (course_id, timetable_slot_id, session_date, taken_by)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [courseId, timetableSlotId || null, sessionDate, req.user.id]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) { next(err); }
});

// GET /attendance/sessions/:id
router.get('/sessions/:id', requireRole('admin', 'staff'), async (req, res, next) => {
  try {
    const session = await query('SELECT * FROM attendance_sessions WHERE id = $1', [req.params.id]);
    if (!session.rows.length) return res.status(404).json({ error: 'Session not found' });

    const records = await query(
      `SELECT ar.id, ar.student_id, ar.status, ar.note,
              u.first_name, u.last_name, sp.student_number
       FROM attendance_records ar
       JOIN users u ON u.id = ar.student_id
       LEFT JOIN student_profiles sp ON sp.user_id = u.id
       WHERE ar.session_id = $1 ORDER BY u.last_name`,
      [req.params.id]
    );

    // If no records yet, return enrolled students as "unmarked"
    if (!records.rows.length) {
      const enrolled = await query(
        `SELECT u.id as student_id, u.first_name, u.last_name, sp.student_number
         FROM enrollments e
         JOIN users u ON u.id = e.student_id
         LEFT JOIN student_profiles sp ON sp.user_id = u.id
         WHERE e.course_id = $1 AND e.status = 'enrolled'
         ORDER BY u.last_name`,
        [session.rows[0].course_id]
      );
      return res.json({ session: session.rows[0], records: enrolled.rows.map(r => ({ ...r, status: null })) });
    }

    res.json({ session: session.rows[0], records: records.rows });
  } catch (err) { next(err); }
});

// POST /attendance/sessions/:id/records — bulk submit attendance
router.post('/sessions/:id/records', requireRole('admin', 'staff'), async (req, res, next) => {
  try {
    const { records } = req.body; // [{ studentId, status, note }]
    if (!Array.isArray(records) || !records.length) {
      return res.status(400).json({ error: 'records array is required' });
    }

    await transaction(async (client) => {
      for (const r of records) {
        await client.query(
          `INSERT INTO attendance_records (session_id, student_id, status, note)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (session_id, student_id) DO UPDATE SET status = $3, note = $4`,
          [req.params.id, r.studentId, r.status, r.note || null]
        );
      }
    });

    res.json({ message: `Attendance saved for ${records.length} students` });
  } catch (err) { next(err); }
});

// PATCH /attendance/records/:id — correct a single record
router.patch('/records/:id', requireRole('admin', 'staff'), async (req, res, next) => {
  try {
    const { status, note } = req.body;
    const result = await query(
      'UPDATE attendance_records SET status = COALESCE($1, status), note = COALESCE($2, note) WHERE id = $3 RETURNING *',
      [status, note, req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Record not found' });
    res.json(result.rows[0]);
  } catch (err) { next(err); }
});

// GET /attendance/courses/:courseId/summary
router.get('/courses/:courseId/summary', requireRole('admin', 'staff'), async (req, res, next) => {
  try {
    const result = await query(
      `SELECT u.id, u.first_name, u.last_name, sp.student_number,
              COUNT(ar.id) FILTER (WHERE ar.status = 'present') as present,
              COUNT(ar.id) FILTER (WHERE ar.status = 'absent') as absent,
              COUNT(ar.id) FILTER (WHERE ar.status = 'late') as late,
              COUNT(ar.id) FILTER (WHERE ar.status = 'excused') as excused,
              COUNT(ats.id) as total_sessions,
              ROUND(
                COUNT(ar.id) FILTER (WHERE ar.status IN ('present','late'))::numeric
                / NULLIF(COUNT(ats.id), 0) * 100, 1
              ) as attendance_pct
       FROM enrollments e
       JOIN users u ON u.id = e.student_id
       LEFT JOIN student_profiles sp ON sp.user_id = u.id
       LEFT JOIN attendance_sessions ats ON ats.course_id = e.course_id
       LEFT JOIN attendance_records ar ON ar.session_id = ats.id AND ar.student_id = u.id
       WHERE e.course_id = $1
       GROUP BY u.id, u.first_name, u.last_name, sp.student_number
       ORDER BY u.last_name`,
      [req.params.courseId]
    );
    res.json(result.rows);
  } catch (err) { next(err); }
});

// GET /attendance/students/:studentId/summary
router.get('/students/:studentId/summary', async (req, res, next) => {
  try {
    if (req.user.role === 'student' && req.user.id !== parseInt(req.params.studentId)) {
      return res.status(403).json({ error: 'Access denied' });
    }
    const result = await query(
      `SELECT c.code, c.title,
              COUNT(ar.id) FILTER (WHERE ar.status = 'present') as present,
              COUNT(ar.id) FILTER (WHERE ar.status = 'absent') as absent,
              COUNT(ats.id) as total_sessions,
              ROUND(
                COUNT(ar.id) FILTER (WHERE ar.status IN ('present','late'))::numeric
                / NULLIF(COUNT(ats.id), 0) * 100, 1
              ) as attendance_pct
       FROM enrollments e
       JOIN courses c ON c.id = e.course_id
       LEFT JOIN attendance_sessions ats ON ats.course_id = c.id
       LEFT JOIN attendance_records ar ON ar.session_id = ats.id AND ar.student_id = $1
       WHERE e.student_id = $1
       GROUP BY c.id, c.code, c.title
       ORDER BY c.code`,
      [req.params.studentId]
    );
    res.json(result.rows);
  } catch (err) { next(err); }
});

module.exports = router;
