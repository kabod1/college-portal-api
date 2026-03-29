const bcrypt = require('bcryptjs');
const { query, transaction } = require('../../config/db');
const { paginate, createError, generateStudentNumber } = require('../../utils/helpers');

async function listStudents({ page, limit, offset, college_id, program, year, search, status }) {
  const conditions = ['u.role = $1'];
  const params = ['student'];
  let i = 2;

  if (college_id) { conditions.push(`u.college_id = $${i++}`); params.push(college_id); }
  if (program) { conditions.push(`sp.program ILIKE $${i++}`); params.push(`%${program}%`); }
  if (year) { conditions.push(`sp.year_of_study = $${i++}`); params.push(year); }
  if (status) { conditions.push(`sp.enrollment_status = $${i++}`); params.push(status); }
  if (search) {
    conditions.push(`(u.first_name ILIKE $${i} OR u.last_name ILIKE $${i} OR u.email ILIKE $${i} OR sp.student_number ILIKE $${i})`);
    params.push(`%${search}%`); i++;
  }

  const where = conditions.join(' AND ');
  const countResult = await query(
    `SELECT COUNT(*) FROM users u LEFT JOIN student_profiles sp ON sp.user_id = u.id WHERE ${where}`,
    params
  );

  const rows = await query(
    `SELECT u.id, u.email, u.first_name, u.last_name, u.college_id,
            sp.student_number, sp.program, sp.year_of_study, sp.enrollment_status,
            c.name as college_name
     FROM users u
     LEFT JOIN student_profiles sp ON sp.user_id = u.id
     LEFT JOIN colleges c ON c.id = u.college_id
     WHERE ${where}
     ORDER BY u.last_name, u.first_name
     LIMIT $${i} OFFSET $${i + 1}`,
    [...params, limit, offset]
  );

  return paginate(rows.rows, parseInt(countResult.rows[0].count), page, limit);
}

async function createStudent(data) {
  const { email, password, firstName, lastName, collegeId, program, yearOfStudy = 1, phone, dateOfBirth } = data;

  return transaction(async (client) => {
    const collegeResult = await client.query('SELECT slug FROM colleges WHERE id = $1', [collegeId]);
    if (!collegeResult.rows.length) throw createError('College not found', 404);

    const hash = await bcrypt.hash(password, 12);
    const year = new Date().getFullYear();
    const studentNumber = generateStudentNumber(collegeResult.rows[0].slug, year);

    const userResult = await client.query(
      `INSERT INTO users (email, password_hash, role, college_id, first_name, last_name, phone)
       VALUES ($1, $2, 'student', $3, $4, $5, $6) RETURNING id`,
      [email.toLowerCase(), hash, collegeId, firstName, lastName, phone || null]
    );

    const userId = userResult.rows[0].id;

    await client.query(
      `INSERT INTO student_profiles (user_id, student_number, program, year_of_study, enrollment_status, date_of_birth)
       VALUES ($1, $2, $3, $4, 'active', $5)`,
      [userId, studentNumber, program, yearOfStudy, dateOfBirth || null]
    );

    return { id: userId, studentNumber, email: email.toLowerCase(), firstName, lastName };
  });
}

async function getStudentById(id) {
  const result = await query(
    `SELECT u.id, u.email, u.first_name, u.last_name, u.phone, u.avatar_url, u.last_login,
            sp.student_number, sp.program, sp.year_of_study, sp.enrollment_status,
            sp.date_of_birth, sp.address, sp.guardian_name, sp.guardian_phone,
            c.name as college_name, c.slug as college_slug,
            ay.label as academic_year
     FROM users u
     LEFT JOIN student_profiles sp ON sp.user_id = u.id
     LEFT JOIN colleges c ON c.id = u.college_id
     LEFT JOIN academic_years ay ON ay.college_id = u.college_id AND ay.is_current = TRUE
     WHERE u.id = $1 AND u.role = 'student'`,
    [id]
  );
  return result.rows[0] || null;
}

async function updateStudent(id, data) {
  const { firstName, lastName, phone, address, guardianName, guardianPhone, program, yearOfStudy, enrollmentStatus } = data;

  await transaction(async (client) => {
    if (firstName || lastName || phone) {
      await client.query(
        `UPDATE users SET
           first_name = COALESCE($1, first_name),
           last_name = COALESCE($2, last_name),
           phone = COALESCE($3, phone)
         WHERE id = $4`,
        [firstName, lastName, phone, id]
      );
    }
    await client.query(
      `UPDATE student_profiles SET
         program = COALESCE($1, program),
         year_of_study = COALESCE($2, year_of_study),
         enrollment_status = COALESCE($3, enrollment_status),
         address = COALESCE($4, address),
         guardian_name = COALESCE($5, guardian_name),
         guardian_phone = COALESCE($6, guardian_phone)
       WHERE user_id = $7`,
      [program, yearOfStudy, enrollmentStatus, address, guardianName, guardianPhone, id]
    );
  });

  return getStudentById(id);
}

async function deactivateStudent(id) {
  await query('UPDATE users SET is_active = FALSE WHERE id = $1', [id]);
}

async function getStudentCourses(studentId, semesterId) {
  const params = [studentId];
  let semesterFilter = '';
  if (semesterId) { semesterFilter = 'AND e.semester_id = $2'; params.push(semesterId); }

  const result = await query(
    `SELECT c.id, c.code, c.title, c.credits, c.description,
            u.first_name || ' ' || u.last_name as lecturer_name,
            e.id as enrollment_id, e.status as enrollment_status,
            s.name as semester_name
     FROM enrollments e
     JOIN courses c ON c.id = e.course_id
     JOIN users u ON u.id = c.lecturer_id
     JOIN semesters s ON s.id = e.semester_id
     WHERE e.student_id = $1 ${semesterFilter}
     ORDER BY c.code`,
    params
  );
  return result.rows;
}

async function getStudentGrades(studentId, semesterId) {
  const params = [studentId];
  let semFilter = '';
  if (semesterId) { semFilter = 'AND e.semester_id = $2'; params.push(semesterId); }

  const result = await query(
    `SELECT c.code, c.title, c.credits,
            g.assessment_type, g.score, g.max_score, g.weight, g.remarks, g.graded_at,
            fg.total_score, fg.letter_grade, fg.gpa_points, fg.status as grade_status
     FROM enrollments e
     JOIN courses c ON c.id = e.course_id
     LEFT JOIN grades g ON g.enrollment_id = e.id
     LEFT JOIN final_grades fg ON fg.enrollment_id = e.id
     WHERE e.student_id = $1 ${semFilter}
     ORDER BY c.code, g.assessment_type`,
    params
  );
  return result.rows;
}

async function getStudentAttendance(studentId, semesterId) {
  const params = [studentId];
  let semFilter = '';
  if (semesterId) { semFilter = 'AND e.semester_id = $2'; params.push(semesterId); }

  const result = await query(
    `SELECT c.code, c.title,
            COUNT(ar.id) FILTER (WHERE ar.status = 'present') as present,
            COUNT(ar.id) FILTER (WHERE ar.status = 'absent') as absent,
            COUNT(ar.id) FILTER (WHERE ar.status = 'late') as late,
            COUNT(ar.id) FILTER (WHERE ar.status = 'excused') as excused,
            COUNT(ar.id) as total_sessions,
            ROUND(
              COUNT(ar.id) FILTER (WHERE ar.status IN ('present','late'))::numeric
              / NULLIF(COUNT(ar.id), 0) * 100, 1
            ) as attendance_pct
     FROM enrollments e
     JOIN courses c ON c.id = e.course_id
     JOIN attendance_sessions ats ON ats.course_id = c.id
     LEFT JOIN attendance_records ar ON ar.session_id = ats.id AND ar.student_id = $1
     WHERE e.student_id = $1 ${semFilter}
     GROUP BY c.id, c.code, c.title
     ORDER BY c.code`,
    params
  );
  return result.rows;
}

async function getStudentInvoices(studentId) {
  const result = await query(
    `SELECT si.id, si.amount_due, si.amount_paid, si.due_date, si.status,
            s.name as semester_name, fs.description as fee_description,
            si.amount_due - si.amount_paid as balance
     FROM student_invoices si
     JOIN fee_structures fs ON fs.id = si.fee_structure_id
     JOIN semesters s ON s.id = si.semester_id
     WHERE si.student_id = $1
     ORDER BY si.due_date DESC`,
    [studentId]
  );
  return result.rows;
}

async function getStudentDocuments(studentId) {
  const result = await query(
    `SELECT d.id, d.doc_type, d.file_name, d.file_url, d.is_verified, d.created_at,
            u.first_name || ' ' || u.last_name as uploaded_by_name
     FROM documents d
     LEFT JOIN users u ON u.id = d.uploaded_by
     WHERE d.owner_id = $1
     ORDER BY d.created_at DESC`,
    [studentId]
  );
  return result.rows;
}

module.exports = {
  listStudents, createStudent, getStudentById, updateStudent,
  deactivateStudent, getStudentCourses, getStudentGrades,
  getStudentAttendance, getStudentInvoices, getStudentDocuments,
};
