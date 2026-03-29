const router = require('express').Router();
const { body, query: qv, validationResult } = require('express-validator');
const { authenticate, requireRole, selfOrAbove } = require('../../middleware/auth');
const svc = require('./students.service');
const { getPagination } = require('../../utils/helpers');

function validate(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ error: 'Validation failed', details: errors.array() });
  next();
}

// All routes require authentication
router.use(authenticate);

// GET /students — admin/staff only
router.get('/', requireRole('admin', 'staff'), async (req, res, next) => {
  try {
    const { page, limit, offset } = getPagination(req.query);
    const { college_id, program, year, search, status } = req.query;
    const result = await svc.listStudents({ page, limit, offset, college_id, program, year, search, status });
    res.json(result);
  } catch (err) { next(err); }
});

// POST /students — admin only
router.post('/', requireRole('admin'),
  [
    body('email').isEmail().normalizeEmail(),
    body('password').isLength({ min: 8 }),
    body('firstName').notEmpty().trim(),
    body('lastName').notEmpty().trim(),
    body('collegeId').isInt(),
    body('program').notEmpty(),
  ],
  validate,
  async (req, res, next) => {
    try {
      const student = await svc.createStudent(req.body);
      res.status(201).json(student);
    } catch (err) { next(err); }
  }
);

// GET /students/:id
router.get('/:id', selfOrAbove('id'), async (req, res, next) => {
  try {
    const student = await svc.getStudentById(req.params.id);
    if (!student) return res.status(404).json({ error: 'Student not found' });
    res.json(student);
  } catch (err) { next(err); }
});

// PATCH /students/:id
router.patch('/:id', requireRole('admin'), async (req, res, next) => {
  try {
    const student = await svc.updateStudent(req.params.id, req.body);
    res.json(student);
  } catch (err) { next(err); }
});

// DELETE /students/:id — deactivate
router.delete('/:id', requireRole('admin'), async (req, res, next) => {
  try {
    await svc.deactivateStudent(req.params.id);
    res.json({ message: 'Student deactivated' });
  } catch (err) { next(err); }
});

// GET /students/:id/courses
router.get('/:id/courses', selfOrAbove('id'), async (req, res, next) => {
  try {
    const courses = await svc.getStudentCourses(req.params.id, req.query.semester_id);
    res.json(courses);
  } catch (err) { next(err); }
});

// GET /students/:id/grades
router.get('/:id/grades', selfOrAbove('id'), async (req, res, next) => {
  try {
    const grades = await svc.getStudentGrades(req.params.id, req.query.semester_id);
    res.json(grades);
  } catch (err) { next(err); }
});

// GET /students/:id/attendance
router.get('/:id/attendance', selfOrAbove('id'), async (req, res, next) => {
  try {
    const attendance = await svc.getStudentAttendance(req.params.id, req.query.semester_id);
    res.json(attendance);
  } catch (err) { next(err); }
});

// GET /students/:id/invoices
router.get('/:id/invoices', selfOrAbove('id'), async (req, res, next) => {
  try {
    const invoices = await svc.getStudentInvoices(req.params.id);
    res.json(invoices);
  } catch (err) { next(err); }
});

// GET /students/:id/documents
router.get('/:id/documents', selfOrAbove('id'), async (req, res, next) => {
  try {
    const docs = await svc.getStudentDocuments(req.params.id);
    res.json(docs);
  } catch (err) { next(err); }
});

module.exports = router;
