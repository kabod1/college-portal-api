/**
 * Database seeder — demo data for Ledra College, School of Culinary Arts, SAE
 * Usage: npm run seed
 * WARNING: This will truncate and re-seed all tables. Development only.
 */
require('dotenv').config();
const bcrypt = require('bcryptjs');
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false,
});

async function seed() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    console.log('Seeding database...\n');

    // ── 1. COLLEGES ──────────────────────────────────────────
    const collegesRes = await client.query(`
      INSERT INTO colleges (slug, name, short_name, contact_email, contact_phone, address, city, accreditations)
      VALUES
        ('ledra',    'Ledra College',                    'Ledra',  'info@ledra.ac.cy',       '+357 22 000001', '1 Ledra Avenue, Nicosia 1015', 'Nicosia', ARRAY['CYQAA','DIPAE']),
        ('culinary', 'School of Culinary Arts',           'SCA',    'info@culinary.ledra.ac.cy', '+357 22 000002', '12 Gourmet Street, Nicosia 2010', 'Nicosia', ARRAY['CYQAA','City & Guilds']),
        ('sae',      'School of Automotive Engineering', 'SAE',    'info@saeautoeng.com',    '+357 22 210141', '33D, Dali Industrial Area, 2540 Nicosia', 'Nicosia', ARRAY['CYQAA','DIPAE','City & Guilds','EQF'])
      ON CONFLICT (slug) DO NOTHING
      RETURNING id, slug
    `);
    const collegeMap = {};
    for (const r of collegesRes.rows) collegeMap[r.slug] = r.id;

    // If colleges already exist, fetch them
    if (Object.keys(collegeMap).length === 0) {
      const existing = await client.query('SELECT id, slug FROM colleges');
      for (const r of existing.rows) collegeMap[r.slug] = r.id;
    } else {
      // Patch any missing colleges
      const existing = await client.query('SELECT id, slug FROM colleges');
      for (const r of existing.rows) if (!collegeMap[r.slug]) collegeMap[r.slug] = r.id;
    }

    console.log('Colleges:', collegeMap);

    // ── 2. ACADEMIC YEAR ─────────────────────────────────────
    const ayRes = await client.query(`
      INSERT INTO academic_years (label, start_date, end_date, is_current)
      VALUES ('2025-2026', '2025-09-01', '2026-06-30', TRUE)
      ON CONFLICT DO NOTHING
      RETURNING id
    `);
    let ayId;
    if (ayRes.rows.length) {
      ayId = ayRes.rows[0].id;
    } else {
      const r = await client.query("SELECT id FROM academic_years WHERE is_current = TRUE LIMIT 1");
      ayId = r.rows[0].id;
    }
    console.log('Academic Year ID:', ayId);

    // ── 3. SEMESTERS ─────────────────────────────────────────
    const semRes = await client.query(`
      INSERT INTO semesters (academic_year_id, college_id, name, start_date, end_date, is_current)
      VALUES
        ($1, $2, 'Semester 1', '2025-09-01', '2026-01-31', FALSE),
        ($1, $2, 'Semester 2', '2026-02-01', '2026-06-30', TRUE),
        ($1, $3, 'Semester 1', '2025-09-01', '2026-01-31', FALSE),
        ($1, $3, 'Semester 2', '2026-02-01', '2026-06-30', TRUE),
        ($1, $4, 'Semester 1', '2025-09-01', '2026-01-31', FALSE),
        ($1, $4, 'Semester 2', '2026-02-01', '2026-06-30', TRUE)
      ON CONFLICT DO NOTHING
      RETURNING id, college_id, is_current
    `, [ayId, collegeMap.ledra, collegeMap.culinary, collegeMap.sae]);

    // Get current semester per college
    const semMap = {};
    for (const r of semRes.rows) {
      if (r.is_current) semMap[r.college_id] = r.id;
    }
    // Fallback: fetch if already seeded
    if (Object.keys(semMap).length < 3) {
      const sems = await client.query('SELECT id, college_id FROM semesters WHERE is_current = TRUE');
      for (const r of sems.rows) semMap[r.college_id] = r.id;
    }
    console.log('Semester map:', semMap);

    // ── 4. USERS ─────────────────────────────────────────────
    const hash = await bcrypt.hash('demo1234', 12);

    const usersData = [
      // Admins
      [collegeMap.ledra,    'admin@ledra.ac.cy',          hash, 'admin',   'Alex',    'Georgiou'],
      [collegeMap.sae,      'admin@saeautoeng.com',        hash, 'admin',   'Maria',   'Charalambous'],
      [collegeMap.culinary, 'admin@culinary.ledra.ac.cy', hash, 'admin',   'Nikos',   'Petrou'],
      // Staff
      [collegeMap.ledra,    'staff@ledra.ac.cy',           hash, 'staff',   'Elena',   'Papadopoulos'],
      [collegeMap.sae,      'staff@saeautoeng.com',        hash, 'staff',   'Kostas',  'Andreou'],
      [collegeMap.culinary, 'staff@culinary.ledra.ac.cy', hash, 'staff',   'Sofia',   'Ioannou'],
      // Students
      [collegeMap.ledra,    'student@ledra.ac.cy',         hash, 'student', 'Andreas', 'Kyriakou'],
      [collegeMap.sae,      'student@saeautoeng.com',      hash, 'student', 'Giorgos', 'Stavrou'],
      [collegeMap.culinary, 'student@culinary.ledra.ac.cy',hash, 'student', 'Anna',    'Nicolaou'],
    ];

    const userIds = {};
    for (const [cid, email, pw, role, fn, ln] of usersData) {
      const r = await client.query(`
        INSERT INTO users (college_id, email, password_hash, role, first_name, last_name)
        VALUES ($1, $2, $3, $4, $5, $6)
        ON CONFLICT (email) DO UPDATE SET updated_at = NOW()
        RETURNING id, email, role
      `, [cid, email, pw, role, fn, ln]);
      userIds[email] = r.rows[0].id;
    }
    console.log('Users created.');

    // ── 5. STUDENT PROFILES ──────────────────────────────────
    await client.query(`
      INSERT INTO student_profiles (user_id, student_number, program, year_of_study, academic_year_id, enrollment_date)
      VALUES
        ($1, 'LC-2024-0342', 'BA Business Administration', 2, $4, '2024-09-01'),
        ($2, 'SAE-2024-0115', 'CYQAA Diploma Automotive Engineering', 1, $4, '2024-09-01'),
        ($3, 'SCA-2024-0071', 'City & Guilds Level 3 Professional Cookery', 1, $4, '2024-09-01')
      ON CONFLICT (user_id) DO NOTHING
    `, [
      userIds['student@ledra.ac.cy'],
      userIds['student@saeautoeng.com'],
      userIds['student@culinary.ledra.ac.cy'],
      ayId
    ]);

    // ── 6. STAFF PROFILES ────────────────────────────────────
    await client.query(`
      INSERT INTO staff_profiles (user_id, staff_number, department, position, employment_type, hire_date)
      VALUES
        ($1, 'LC-ST-0042',  'Business & Law',      'Senior Lecturer',  'full-time', '2018-09-01'),
        ($2, 'SAE-ST-0011', 'Automotive Engineering','Lead Instructor', 'full-time', '2020-01-15'),
        ($3, 'SCA-ST-0007', 'Culinary Arts',        'Chef Instructor',  'full-time', '2021-03-01')
      ON CONFLICT (user_id) DO NOTHING
    `, [
      userIds['staff@ledra.ac.cy'],
      userIds['staff@saeautoeng.com'],
      userIds['staff@culinary.ledra.ac.cy'],
    ]);
    console.log('Profiles created.');

    // ── 7. PROGRAMS ──────────────────────────────────────────
    const progRes = await client.query(`
      INSERT INTO programs (college_id, code, title, level, duration_years, credits, accreditation, is_active)
      VALUES
        ($1, 'LC-BA-BUS',  'BA Business Administration',              'Bachelor', 3,   180, 'CYQAA Level 6', TRUE),
        ($1, 'LC-DIP-IT',  'Higher Diploma Information Technology',   'Diploma',  2,   120, 'CYQAA Level 5', TRUE),
        ($2, 'SCA-CG3',    'City & Guilds Level 3 Professional Cookery','Diploma',1.5, 60,  'City & Guilds', TRUE),
        ($2, 'SCA-CG4',    'City & Guilds Level 4 Culinary Management','Diploma', 2,   90,  'City & Guilds', TRUE),
        ($3, 'SAE-DIP-AUT','CYQAA Diploma Automotive Engineering',    'Diploma',  2,   120, 'CYQAA/DIPAE Level 5', TRUE),
        ($3, 'SAE-CG2',    'City & Guilds Level 2 Motor Vehicle',     'Certificate',1, 40,  'City & Guilds', TRUE),
        ($3, 'SAE-CG3',    'City & Guilds Level 3 Automotive',        'Diploma',  1.5, 60,  'City & Guilds', TRUE)
      ON CONFLICT (code) DO NOTHING
      RETURNING id, code
    `, [collegeMap.ledra, collegeMap.culinary, collegeMap.sae]);
    console.log('Programs created:', progRes.rows.length);

    // ── 8. COURSES ───────────────────────────────────────────
    const staffLedraId = userIds['staff@ledra.ac.cy'];
    const staffSaeId   = userIds['staff@saeautoeng.com'];
    const staffScaId   = userIds['staff@culinary.ledra.ac.cy'];
    const semLedra = semMap[collegeMap.ledra];
    const semSae   = semMap[collegeMap.sae];
    const semSca   = semMap[collegeMap.culinary];

    const coursesRes = await client.query(`
      INSERT INTO courses (college_id, semester_id, lecturer_id, code, title, credits, max_capacity)
      VALUES
        ($1, $4, $7, 'BUS301', 'Business Law',                     3, 30),
        ($1, $4, $7, 'BUS201', 'Principles of Marketing',          3, 30),
        ($1, $4, $7, 'ACC201', 'Financial Accounting',             3, 25),
        ($2, $5, $8, 'AUT101', 'Introduction to Automotive Systems',3,20),
        ($2, $5, $8, 'AUT201', 'Engine Diagnostics & Repair',      3, 20),
        ($2, $5, $8, 'AUT301', 'Advanced Electrical Systems',      3, 18),
        ($3, $6, $9, 'CUL101', 'Culinary Fundamentals',            3, 15),
        ($3, $6, $9, 'CUL201', 'Patisserie & Baking',              3, 15),
        ($3, $6, $9, 'CUL301', 'Kitchen Management',               3, 15)
      ON CONFLICT (code) DO NOTHING
      RETURNING id, code, college_id
    `, [
      collegeMap.ledra, collegeMap.culinary, collegeMap.sae,
      semLedra, semSae, semSca,
      staffLedraId, staffSaeId, staffScaId
    ]);
    console.log('Courses created:', coursesRes.rows.length);

    // ── 9. ENROLLMENTS ───────────────────────────────────────
    const allCourses = await client.query('SELECT id, code, college_id FROM courses');
    const ledraStudId  = userIds['student@ledra.ac.cy'];
    const saeStudId    = userIds['student@saeautoeng.com'];
    const scaStudId    = userIds['student@culinary.ledra.ac.cy'];

    for (const c of allCourses.rows) {
      let studentId = null;
      if (c.college_id === collegeMap.ledra)    studentId = ledraStudId;
      if (c.college_id === collegeMap.sae)      studentId = saeStudId;
      if (c.college_id === collegeMap.culinary) studentId = scaStudId;
      if (!studentId) continue;

      const semId = semMap[c.college_id];
      await client.query(`
        INSERT INTO enrollments (student_id, course_id, semester_id, status)
        VALUES ($1, $2, $3, 'enrolled')
        ON CONFLICT DO NOTHING
      `, [studentId, c.id, semId]);
    }
    console.log('Enrollments created.');

    // ── 10. TIMETABLE SLOTS ──────────────────────────────────
    const ledraCourseCodes = ['BUS301','BUS201','ACC201'];
    const saeCourseCodes   = ['AUT101','AUT201','AUT301'];
    const scaCourseCodes   = ['CUL101','CUL201','CUL301'];
    const allCoursesFull   = await client.query('SELECT id, code FROM courses');
    const courseCodeToId   = {};
    for (const r of allCoursesFull.rows) courseCodeToId[r.code] = r.id;

    const slots = [
      [courseCodeToId['BUS301'], 0, '09:00', '11:00', 'LT-A1',   'lecture'],
      [courseCodeToId['BUS201'], 1, '11:00', '13:00', 'LT-A2',   'lecture'],
      [courseCodeToId['ACC201'], 2, '09:00', '11:00', 'LT-B1',   'lecture'],
      [courseCodeToId['AUT101'], 0, '08:00', '10:00', 'Workshop 1','lecture'],
      [courseCodeToId['AUT201'], 1, '10:00', '12:30', 'Workshop 2','lab'],
      [courseCodeToId['AUT301'], 3, '09:00', '11:00', 'Workshop 1','lecture'],
      [courseCodeToId['CUL101'], 0, '08:00', '12:00', 'Kitchen A', 'lab'],
      [courseCodeToId['CUL201'], 2, '08:00', '12:00', 'Pastry Lab','lab'],
      [courseCodeToId['CUL301'], 4, '10:00', '12:00', 'Lecture Room 1','lecture'],
    ];

    for (const [cid, dow, st, et, room, type] of slots) {
      if (!cid) continue;
      await client.query(`
        INSERT INTO timetable_slots (course_id, day_of_week, start_time, end_time, room, slot_type)
        VALUES ($1, $2, $3, $4, $5, $6)
        ON CONFLICT DO NOTHING
      `, [cid, dow, st, et, room, type]);
    }
    console.log('Timetable slots created.');

    // ── 11. ANNOUNCEMENTS ────────────────────────────────────
    const adminLedraId = userIds['admin@ledra.ac.cy'];
    await client.query(`
      INSERT INTO announcements (college_id, created_by, title, body, target_role, is_pinned)
      VALUES
        ($1, $2, 'Welcome to Semester 2 2025-2026',
         'Welcome back! Please check the academic calendar for important deadlines this semester.',
         'all', TRUE),
        ($1, $2, 'Library Extended Hours',
         'The library will be open until 21:00 on weekdays during exam period.',
         'student', FALSE)
      ON CONFLICT DO NOTHING
    `, [collegeMap.ledra, adminLedraId]);
    console.log('Announcements created.');

    // ── 12. FEE STRUCTURES ───────────────────────────────────
    await client.query(`
      INSERT INTO fee_structures (college_id, academic_year_id, fee_type, amount, description, is_active)
      VALUES
        ($1, $4, 'tuition',      4500.00, 'Annual tuition fee — BA Business Administration', TRUE),
        ($1, $4, 'registration',  150.00, 'Annual registration fee', TRUE),
        ($2, $4, 'tuition',      3800.00, 'Annual tuition — Culinary Arts programmes', TRUE),
        ($2, $4, 'registration',  100.00, 'Annual registration fee', TRUE),
        ($3, $4, 'tuition',      4200.00, 'Annual tuition — SAE Automotive programmes', TRUE),
        ($3, $4, 'registration',  120.00, 'Annual registration fee', TRUE)
      ON CONFLICT DO NOTHING
    `, [collegeMap.ledra, collegeMap.culinary, collegeMap.sae, ayId]);
    console.log('Fee structures created.');

    // ── 13. STUDENT INVOICES ─────────────────────────────────
    const invoiceDate = new Date();
    invoiceDate.setMonth(invoiceDate.getMonth() + 1);
    const dueStr = invoiceDate.toISOString().split('T')[0];

    await client.query(`
      INSERT INTO student_invoices (student_id, academic_year_id, invoice_number, description, amount_due, due_date, status)
      VALUES
        ($1, $4, 'INV-2026-0001', 'Semester 2 Tuition — BA Business Administration', 2250.00, $5, 'pending'),
        ($2, $4, 'INV-2026-0002', 'Semester 2 Tuition — Automotive Engineering',      2100.00, $5, 'partial'),
        ($3, $4, 'INV-2026-0003', 'Semester 2 Tuition — Culinary Arts Level 3',       1900.00, $5, 'paid')
      ON CONFLICT DO NOTHING
    `, [ledraStudId, saeStudId, scaStudId, ayId, dueStr]);
    console.log('Invoices created.');

    // ── 14. NOTIFICATIONS ────────────────────────────────────
    const allStudents = [ledraStudId, saeStudId, scaStudId];
    for (const sid of allStudents) {
      await client.query(`
        INSERT INTO notifications (user_id, title, body, type)
        VALUES ($1, 'Welcome to the Student Portal', 'Your portal is now active. Explore your dashboard.', 'info')
        ON CONFLICT DO NOTHING
      `, [sid]);
    }
    console.log('Notifications created.');

    await client.query('COMMIT');
    console.log('\n✓ Seed complete — all demo data inserted successfully.');
    console.log('\nDemo login credentials (password: demo1234):');
    console.log('  Student (Ledra):     student@ledra.ac.cy');
    console.log('  Student (SAE):       student@saeautoeng.com');
    console.log('  Student (Culinary):  student@culinary.ledra.ac.cy');
    console.log('  Staff (Ledra):       staff@ledra.ac.cy');
    console.log('  Admin (Ledra):       admin@ledra.ac.cy');

  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Seed failed:', err.message);
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

seed().catch(err => {
  console.error(err);
  process.exit(1);
});
