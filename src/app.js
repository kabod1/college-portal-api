const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const compression = require('compression');
const rateLimit = require('express-rate-limit');

const logger = require('./utils/logger');
const errorHandler = require('./middleware/errorHandler');

// Route imports
const authRoutes = require('./modules/auth/auth.routes');
const studentRoutes = require('./modules/students/students.routes');
const staffRoutes = require('./modules/staff/staff.routes');
const courseRoutes = require('./modules/courses/courses.routes');
const gradeRoutes = require('./modules/grades/grades.routes');
const attendanceRoutes = require('./modules/attendance/attendance.routes');
const feeRoutes = require('./modules/fees/fees.routes');
const assignmentRoutes = require('./modules/assignments/assignments.routes');
const announcementRoutes = require('./modules/announcements/announcements.routes');
const leaveRoutes = require('./modules/leave/leave.routes');
const timetableRoutes = require('./modules/timetable/timetable.routes');
const adminRoutes = require('./modules/admin/admin.routes');
const notificationRoutes = require('./modules/notifications/notifications.routes');
const documentRoutes = require('./modules/documents/documents.routes');

const app = express();

// ── Security & Middleware ──────────────────────────────────────────────────────
app.use(helmet());
app.use(compression());
app.use(cors({
  origin: [
    process.env.FRONTEND_URL,
    'http://localhost:5500',
    'http://127.0.0.1:5500',
    'http://localhost:3001',
  ],
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

app.use(morgan('combined', {
  stream: { write: (msg) => logger.info(msg.trim()) },
}));

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// ── Rate Limiting ─────────────────────────────────────────────────────────────
const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  message: { error: 'Too many requests. Please try again later.' },
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: { error: 'Too many login attempts. Please try again in 15 minutes.' },
});

app.use('/api/', globalLimiter);
app.use('/api/v1/auth/login', authLimiter);
app.use('/api/v1/auth/forgot-password', authLimiter);

// ── Health Check ──────────────────────────────────────────────────────────────
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'Cyprus College Group API',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
  });
});

// ── API Routes ────────────────────────────────────────────────────────────────
const v1 = '/api/v1';

app.use(`${v1}/auth`, authRoutes);
app.use(`${v1}/students`, studentRoutes);
app.use(`${v1}/staff`, staffRoutes);
app.use(`${v1}/courses`, courseRoutes);
app.use(`${v1}/grades`, gradeRoutes);
app.use(`${v1}/attendance`, attendanceRoutes);
app.use(`${v1}/fees`, feeRoutes);
app.use(`${v1}/assignments`, assignmentRoutes);
app.use(`${v1}/announcements`, announcementRoutes);
app.use(`${v1}/leave`, leaveRoutes);
app.use(`${v1}/timetable`, timetableRoutes);
app.use(`${v1}/admin`, adminRoutes);
app.use(`${v1}/notifications`, notificationRoutes);
app.use(`${v1}/documents`, documentRoutes);

// ── 404 ───────────────────────────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({ error: `Route ${req.method} ${req.path} not found` });
});

// ── Error Handler ─────────────────────────────────────────────────────────────
app.use(errorHandler);

module.exports = app;
