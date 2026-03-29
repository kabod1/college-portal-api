const router = require('express').Router();
const { authenticate, requireRole } = require('../../middleware/auth');
const { query } = require('../../config/db');

router.use(authenticate, requireRole('admin'));

// GET /admin/dashboard — high-level institutional KPIs
router.get('/dashboard', async (req, res, next) => {
  try {
    const collegeId = req.user.college_id;
    const scope = collegeId ? 'AND u.college_id = $1' : '';
    const params = collegeId ? [collegeId] : [];

    const [students, staff, applications, revenue, openLeave, pendingPayments, lowAttendance] = await Promise.all([
      query(`SELECT COUNT(*) FROM users u WHERE u.role = 'student' AND u.is_active = TRUE ${scope}`, params),
      query(`SELECT COUNT(*) FROM users u WHERE u.role = 'staff' AND u.is_active = TRUE ${scope}`, params),
      query(`SELECT COUNT(*) FROM users u WHERE u.role = 'student' AND u.created_at > NOW() - INTERVAL '30 days' ${scope}`, params),
      query(`SELECT COALESCE(SUM(p.amount), 0) as total FROM payments p JOIN users u ON u.id = p.student_id WHERE p.status = 'verified' ${scope}`, params),
      query(`SELECT COUNT(*) FROM leave_requests lr JOIN users u ON u.id = lr.user_id WHERE lr.status = 'pending' ${scope}`, params),
      query(`SELECT COALESCE(SUM(si.amount_due - si.amount_paid), 0) as outstanding FROM student_invoices si JOIN users u ON u.id = si.student_id WHERE si.status IN ('pending','partial','overdue') ${scope}`, params),
      query(
        `SELECT COUNT(DISTINCT ar.student_id) FROM attendance_records ar
         JOIN attendance_sessions ats ON ats.id = ar.session_id
         JOIN courses c ON c.id = ats.course_id
         WHERE ar.status = 'absent'
         GROUP BY ar.student_id
         HAVING COUNT(ar.id) > 3`, []
      ),
    ]);

    res.json({
      totalStudents: parseInt(students.rows[0].count),
      totalStaff: parseInt(staff.rows[0].count),
      newEnrollmentsThisMonth: parseInt(applications.rows[0].count),
      totalRevenueCollected: parseFloat(revenue.rows[0].total),
      openLeaveRequests: parseInt(openLeave.rows[0].count),
      outstandingFees: parseFloat(pendingPayments.rows[0].outstanding),
      studentsWithLowAttendance: lowAttendance.rows.length,
    });
  } catch (err) { next(err); }
});

// GET /admin/reports/grades
router.get('/reports/grades', async (req, res, next) => {
  try {
    const { college_id, course_id, semester_id } = req.query;
    const params = [];
    const conditions = ['fg.published = TRUE'];
    let i = 1;
    if (college_id) { conditions.push(`c.college_id = $${i++}`); params.push(college_id); }
    if (course_id) { conditions.push(`c.id = $${i++}`); params.push(course_id); }
    if (semester_id) { conditions.push(`e.semester_id = $${i++}`); params.push(semester_id); }

    const result = await query(
      `SELECT fg.letter_grade, COUNT(*) as count,
              ROUND(AVG(fg.total_score), 2) as avg_score
       FROM final_grades fg
       JOIN enrollments e ON e.id = fg.enrollment_id
       JOIN courses c ON c.id = e.course_id
       WHERE ${conditions.join(' AND ')}
       GROUP BY fg.letter_grade ORDER BY fg.letter_grade`,
      params
    );
    res.json(result.rows);
  } catch (err) { next(err); }
});

// GET /admin/reports/attendance
router.get('/reports/attendance', async (req, res, next) => {
  try {
    const result = await query(
      `SELECT c.code, c.title, col.name as college,
              COUNT(ats.id) as total_sessions,
              ROUND(AVG(
                CASE WHEN ar.status IN ('present','late') THEN 100.0 ELSE 0 END
              ), 1) as avg_attendance_pct
       FROM courses c
       LEFT JOIN attendance_sessions ats ON ats.course_id = c.id
       LEFT JOIN attendance_records ar ON ar.session_id = ats.id
       LEFT JOIN colleges col ON col.id = c.college_id
       WHERE c.is_active = TRUE
       GROUP BY c.id, c.code, c.title, col.name
       ORDER BY avg_attendance_pct ASC`
    );
    res.json(result.rows);
  } catch (err) { next(err); }
});

// GET /admin/reports/fees
router.get('/reports/fees', async (req, res, next) => {
  try {
    const result = await query(
      `SELECT col.name as college,
              SUM(si.amount_due) as total_invoiced,
              SUM(si.amount_paid) as total_collected,
              SUM(si.amount_due - si.amount_paid) as outstanding,
              COUNT(si.id) FILTER (WHERE si.status = 'overdue') as overdue_count
       FROM student_invoices si
       JOIN users u ON u.id = si.student_id
       JOIN colleges col ON col.id = u.college_id
       GROUP BY col.id, col.name ORDER BY col.name`
    );
    res.json(result.rows);
  } catch (err) { next(err); }
});

// GET /admin/colleges
router.get('/colleges', async (req, res, next) => {
  try {
    const result = await query(
      `SELECT col.*,
              COUNT(DISTINCT u.id) FILTER (WHERE u.role = 'student' AND u.is_active) as student_count,
              COUNT(DISTINCT u.id) FILTER (WHERE u.role = 'staff' AND u.is_active) as staff_count,
              COUNT(DISTINCT c.id) FILTER (WHERE c.is_active) as course_count
       FROM colleges col
       LEFT JOIN users u ON u.college_id = col.id
       LEFT JOIN courses c ON c.college_id = col.id
       GROUP BY col.id ORDER BY col.name`
    );
    res.json(result.rows);
  } catch (err) { next(err); }
});

// PATCH /admin/colleges/:id
router.patch('/colleges/:id', async (req, res, next) => {
  try {
    const { name, contactEmail, logoUrl } = req.body;
    const result = await query(
      `UPDATE colleges SET
         name = COALESCE($1, name),
         contact_email = COALESCE($2, contact_email),
         logo_url = COALESCE($3, logo_url)
       WHERE id = $4 RETURNING *`,
      [name, contactEmail, logoUrl, req.params.id]
    );
    res.json(result.rows[0]);
  } catch (err) { next(err); }
});

// GET /admin/staff — list all staff
router.get('/staff', async (req, res, next) => {
  try {
    const { college_id } = req.query;
    const params = [];
    let where = "WHERE u.role IN ('staff','admin') AND u.is_active = TRUE";
    if (college_id) { where += ' AND u.college_id = $1'; params.push(college_id); }

    const result = await query(
      `SELECT u.id, u.email, u.first_name, u.last_name, u.phone, u.role,
              sp.staff_number, sp.department, sp.position, sp.employment_type,
              c.name as college_name
       FROM users u
       LEFT JOIN staff_profiles sp ON sp.user_id = u.id
       LEFT JOIN colleges c ON c.id = u.college_id
       ${where} ORDER BY u.last_name`,
      params
    );
    res.json(result.rows);
  } catch (err) { next(err); }
});

module.exports = router;
