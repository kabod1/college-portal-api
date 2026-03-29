const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { authenticate, requireRole } = require('../../middleware/auth');
const { query, transaction } = require('../../config/db');

router.use(authenticate);

// GET /staff
router.get('/', requireRole('admin'), async (req, res, next) => {
  try {
    const result = await query(
      `SELECT u.id, u.email, u.first_name, u.last_name, u.is_active,
              sp.staff_number, sp.department, sp.position, sp.employment_type,
              c.name as college_name
       FROM users u
       LEFT JOIN staff_profiles sp ON sp.user_id = u.id
       LEFT JOIN colleges c ON c.id = u.college_id
       WHERE u.role = 'staff' ORDER BY u.last_name`
    );
    res.json(result.rows);
  } catch (err) { next(err); }
});

// POST /staff — admin creates staff account
router.post('/', requireRole('admin'), async (req, res, next) => {
  try {
    const { email, password, firstName, lastName, collegeId, department, position, employmentType } = req.body;
    await transaction(async (client) => {
      const hash = await bcrypt.hash(password, 12);
      const staffNum = `LC-ST-${String(Math.floor(Math.random() * 9000) + 1000)}`;
      const user = await client.query(
        `INSERT INTO users (email, password_hash, role, college_id, first_name, last_name)
         VALUES ($1, $2, 'staff', $3, $4, $5) RETURNING id`,
        [email.toLowerCase(), hash, collegeId, firstName, lastName]
      );
      await client.query(
        `INSERT INTO staff_profiles (user_id, staff_number, department, position, employment_type)
         VALUES ($1, $2, $3, $4, $5)`,
        [user.rows[0].id, staffNum, department, position, employmentType || 'full-time']
      );
      res.status(201).json({ id: user.rows[0].id, staffNumber: staffNum });
    });
  } catch (err) { next(err); }
});

// GET /staff/:id
router.get('/:id', async (req, res, next) => {
  try {
    if (req.user.role !== 'admin' && req.user.id !== parseInt(req.params.id)) {
      return res.status(403).json({ error: 'Access denied' });
    }
    const result = await query(
      `SELECT u.id, u.email, u.first_name, u.last_name, u.phone, u.last_login,
              sp.staff_number, sp.department, sp.position, sp.specialization, sp.hire_date, sp.employment_type,
              c.name as college_name
       FROM users u
       LEFT JOIN staff_profiles sp ON sp.user_id = u.id
       LEFT JOIN colleges c ON c.id = u.college_id
       WHERE u.id = $1 AND u.role = 'staff'`,
      [req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Staff not found' });
    res.json(result.rows[0]);
  } catch (err) { next(err); }
});

// GET /staff/:id/courses — courses assigned to this lecturer
router.get('/:id/courses', async (req, res, next) => {
  try {
    const result = await query(
      `SELECT c.id, c.code, c.title, c.credits, s.name as semester_name,
              COUNT(e.id) as enrolled_count
       FROM courses c
       LEFT JOIN semesters s ON s.id = c.semester_id
       LEFT JOIN enrollments e ON e.course_id = c.id AND e.status = 'enrolled'
       WHERE c.lecturer_id = $1 AND c.is_active = TRUE
       GROUP BY c.id, s.name ORDER BY c.code`,
      [req.params.id]
    );
    res.json(result.rows);
  } catch (err) { next(err); }
});

module.exports = router;
