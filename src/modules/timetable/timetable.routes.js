const router = require('express').Router();
const { authenticate, requireRole } = require('../../middleware/auth');
const { query } = require('../../config/db');

router.use(authenticate);

const DAYS = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];

// GET /timetable — full timetable filtered by college/semester/room
router.get('/', async (req, res, next) => {
  try {
    const { college_id, semester_id, room } = req.query;
    const effectiveCollege = req.user.role === 'student' ? req.user.college_id : (college_id || null);
    const params = [];
    const conditions = [];
    let i = 1;
    if (effectiveCollege) { conditions.push(`c.college_id = $${i++}`); params.push(effectiveCollege); }
    if (semester_id) { conditions.push(`c.semester_id = $${i++}`); params.push(semester_id); }
    if (room) { conditions.push(`ts.room ILIKE $${i++}`); params.push(`%${room}%`); }

    const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
    const result = await query(
      `SELECT ts.id, ts.day_of_week, ts.start_time, ts.end_time, ts.room, ts.slot_type,
              c.id as course_id, c.code, c.title,
              u.first_name || ' ' || u.last_name as lecturer_name,
              col.name as college_name
       FROM timetable_slots ts
       JOIN courses c ON c.id = ts.course_id
       LEFT JOIN users u ON u.id = c.lecturer_id
       LEFT JOIN colleges col ON col.id = c.college_id
       ${where}
       ORDER BY ts.day_of_week, ts.start_time`,
      params
    );

    // Group by day
    const grouped = {};
    for (const row of result.rows) {
      const day = DAYS[row.day_of_week] || `Day ${row.day_of_week}`;
      if (!grouped[day]) grouped[day] = [];
      grouped[day].push(row);
    }

    res.json({ slots: result.rows, byDay: grouped });
  } catch (err) { next(err); }
});

// POST /timetable
router.post('/', requireRole('admin'), async (req, res, next) => {
  try {
    const { courseId, dayOfWeek, startTime, endTime, room, slotType } = req.body;
    const result = await query(
      `INSERT INTO timetable_slots (course_id, day_of_week, start_time, end_time, room, slot_type)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [courseId, dayOfWeek, startTime, endTime, room, slotType || 'lecture']
    );
    res.status(201).json(result.rows[0]);
  } catch (err) { next(err); }
});

// GET /timetable/student/:studentId — personal student timetable
router.get('/student/:studentId', async (req, res, next) => {
  try {
    if (req.user.role === 'student' && req.user.id !== parseInt(req.params.studentId)) {
      return res.status(403).json({ error: 'Access denied' });
    }
    const result = await query(
      `SELECT ts.day_of_week, ts.start_time, ts.end_time, ts.room, ts.slot_type,
              c.code, c.title, u.first_name || ' ' || u.last_name as lecturer_name
       FROM enrollments e
       JOIN courses c ON c.id = e.course_id
       JOIN timetable_slots ts ON ts.course_id = c.id
       LEFT JOIN users u ON u.id = c.lecturer_id
       WHERE e.student_id = $1 AND e.status = 'enrolled'
       ORDER BY ts.day_of_week, ts.start_time`,
      [req.params.studentId]
    );
    res.json(result.rows);
  } catch (err) { next(err); }
});

// GET /timetable/staff/:staffId — personal staff timetable
router.get('/staff/:staffId', async (req, res, next) => {
  try {
    const result = await query(
      `SELECT ts.day_of_week, ts.start_time, ts.end_time, ts.room, ts.slot_type,
              c.code, c.title,
              COUNT(e.id) as enrolled_students
       FROM courses c
       JOIN timetable_slots ts ON ts.course_id = c.id
       LEFT JOIN enrollments e ON e.course_id = c.id AND e.status = 'enrolled'
       WHERE c.lecturer_id = $1 AND c.is_active = TRUE
       GROUP BY ts.id, c.code, c.title
       ORDER BY ts.day_of_week, ts.start_time`,
      [req.params.staffId]
    );
    res.json(result.rows);
  } catch (err) { next(err); }
});

// PATCH /timetable/:id
router.patch('/:id', requireRole('admin'), async (req, res, next) => {
  try {
    const { dayOfWeek, startTime, endTime, room } = req.body;
    const result = await query(
      `UPDATE timetable_slots SET
         day_of_week = COALESCE($1, day_of_week),
         start_time = COALESCE($2, start_time),
         end_time = COALESCE($3, end_time),
         room = COALESCE($4, room)
       WHERE id = $5 RETURNING *`,
      [dayOfWeek, startTime, endTime, room, req.params.id]
    );
    res.json(result.rows[0]);
  } catch (err) { next(err); }
});

// DELETE /timetable/:id
router.delete('/:id', requireRole('admin'), async (req, res, next) => {
  try {
    await query('DELETE FROM timetable_slots WHERE id = $1', [req.params.id]);
    res.json({ message: 'Slot deleted' });
  } catch (err) { next(err); }
});

module.exports = router;
