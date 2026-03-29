const router = require('express').Router();
const { authenticate, requireRole } = require('../../middleware/auth');
const { query, transaction } = require('../../config/db');
const { v4: uuidv4 } = require('uuid');
const { getPagination, paginate } = require('../../utils/helpers');

router.use(authenticate);

// ── Fee Structures ─────────────────────────────────────────────────────────────
router.get('/structures', requireRole('admin'), async (req, res, next) => {
  try {
    const result = await query(
      `SELECT fs.*, c.name as college_name, ay.label as academic_year
       FROM fee_structures fs
       JOIN colleges c ON c.id = fs.college_id
       JOIN academic_years ay ON ay.id = fs.academic_year_id
       ORDER BY ay.label DESC, fs.program`
    );
    res.json(result.rows);
  } catch (err) { next(err); }
});

router.post('/structures', requireRole('admin'), async (req, res, next) => {
  try {
    const { collegeId, academicYearId, program, yearOfStudy, totalAmount, description } = req.body;
    const result = await query(
      `INSERT INTO fee_structures (college_id, academic_year_id, program, year_of_study, total_amount, description)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [collegeId, academicYearId, program, yearOfStudy || null, totalAmount, description || null]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) { next(err); }
});

// ── Invoices ───────────────────────────────────────────────────────────────────
router.get('/invoices', requireRole('admin'), async (req, res, next) => {
  try {
    const { page, limit, offset } = getPagination(req.query);
    const { status, college_id } = req.query;
    const conditions = [];
    const params = [];
    let i = 1;
    if (status) { conditions.push(`si.status = $${i++}`); params.push(status); }
    if (college_id) { conditions.push(`u.college_id = $${i++}`); params.push(college_id); }

    const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';

    const total = await query(
      `SELECT COUNT(*) FROM student_invoices si JOIN users u ON u.id = si.student_id ${where}`,
      params
    );
    const rows = await query(
      `SELECT si.*, u.first_name, u.last_name, sp.student_number,
              c.name as college_name, s.name as semester_name,
              si.amount_due - si.amount_paid as balance
       FROM student_invoices si
       JOIN users u ON u.id = si.student_id
       LEFT JOIN student_profiles sp ON sp.user_id = u.id
       LEFT JOIN colleges c ON c.id = u.college_id
       LEFT JOIN semesters s ON s.id = si.semester_id
       ${where}
       ORDER BY si.due_date DESC
       LIMIT $${i} OFFSET $${i + 1}`,
      [...params, limit, offset]
    );
    res.json(paginate(rows.rows, parseInt(total.rows[0].count), page, limit));
  } catch (err) { next(err); }
});

router.post('/invoices', requireRole('admin'), async (req, res, next) => {
  try {
    const { studentId, feeStructureId, semesterId, amountDue, dueDate } = req.body;
    const result = await query(
      `INSERT INTO student_invoices (student_id, fee_structure_id, semester_id, amount_due, due_date, status)
       VALUES ($1, $2, $3, $4, $5, 'pending') RETURNING *`,
      [studentId, feeStructureId, semesterId, amountDue, dueDate]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) { next(err); }
});

router.get('/invoices/student/:studentId', async (req, res, next) => {
  try {
    if (req.user.role === 'student' && req.user.id !== parseInt(req.params.studentId)) {
      return res.status(403).json({ error: 'Access denied' });
    }
    const result = await query(
      `SELECT si.*, s.name as semester_name, fs.description,
              si.amount_due - si.amount_paid as balance
       FROM student_invoices si
       JOIN semesters s ON s.id = si.semester_id
       JOIN fee_structures fs ON fs.id = si.fee_structure_id
       WHERE si.student_id = $1 ORDER BY si.due_date DESC`,
      [req.params.studentId]
    );
    res.json(result.rows);
  } catch (err) { next(err); }
});

// ── Payments ───────────────────────────────────────────────────────────────────
router.post('/payments', async (req, res, next) => {
  try {
    const { invoiceId, amount, paymentMethod, paymentDate } = req.body;
    const studentId = req.user.role === 'student' ? req.user.id : req.body.studentId;
    const ref = uuidv4().split('-')[0].toUpperCase();

    await transaction(async (client) => {
      const invoice = await client.query(
        'SELECT * FROM student_invoices WHERE id = $1 FOR UPDATE', [invoiceId]
      );
      if (!invoice.rows.length) throw { statusCode: 404, message: 'Invoice not found' };

      await client.query(
        `INSERT INTO payments (invoice_id, student_id, amount, payment_method, reference_number, payment_date, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'pending')`,
        [invoiceId, studentId, amount, paymentMethod || 'bank_transfer', ref, paymentDate || new Date()]
      );
    });

    res.status(201).json({ message: 'Payment submitted for verification', referenceNumber: ref });
  } catch (err) { next(err); }
});

router.patch('/payments/:id/verify', requireRole('admin'), async (req, res, next) => {
  try {
    const { status } = req.body; // 'verified' or 'rejected'
    if (!['verified', 'rejected'].includes(status)) {
      return res.status(400).json({ error: 'status must be verified or rejected' });
    }

    await transaction(async (client) => {
      const payment = await client.query(
        `UPDATE payments SET status = $1, verified_by = $2 WHERE id = $3 RETURNING *`,
        [status, req.user.id, req.params.id]
      );
      if (!payment.rows.length) throw { statusCode: 404, message: 'Payment not found' };

      if (status === 'verified') {
        await client.query(
          `UPDATE student_invoices
           SET amount_paid = amount_paid + $1,
               status = CASE
                 WHEN amount_paid + $1 >= amount_due THEN 'paid'
                 WHEN amount_paid + $1 > 0 THEN 'partial'
                 ELSE status
               END
           WHERE id = $2`,
          [payment.rows[0].amount, payment.rows[0].invoice_id]
        );
      }
    });

    res.json({ message: `Payment ${status}` });
  } catch (err) { next(err); }
});

router.get('/payments/student/:studentId', async (req, res, next) => {
  try {
    if (req.user.role === 'student' && req.user.id !== parseInt(req.params.studentId)) {
      return res.status(403).json({ error: 'Access denied' });
    }
    const result = await query(
      `SELECT p.*, si.amount_due, si.semester_id, s.name as semester_name
       FROM payments p
       JOIN student_invoices si ON si.id = p.invoice_id
       JOIN semesters s ON s.id = si.semester_id
       WHERE p.student_id = $1 ORDER BY p.payment_date DESC`,
      [req.params.studentId]
    );
    res.json(result.rows);
  } catch (err) { next(err); }
});

module.exports = router;
