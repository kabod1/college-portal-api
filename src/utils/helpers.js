/**
 * Build a paginated response
 */
function paginate(rows, total, page, limit) {
  return {
    data: rows,
    pagination: {
      total,
      page,
      limit,
      pages: Math.ceil(total / limit),
      hasNext: page * limit < total,
      hasPrev: page > 1,
    },
  };
}

/**
 * Parse pagination params from query string
 */
function getPagination(query) {
  const page = Math.max(1, parseInt(query.page) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit) || 20));
  const offset = (page - 1) * limit;
  return { page, limit, offset };
}

/**
 * Create an AppError with a status code
 */
function createError(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

/**
 * Compute letter grade and GPA points from a percentage score
 */
function computeGrade(score) {
  if (score >= 90) return { letter: 'A+', points: 4.0 };
  if (score >= 85) return { letter: 'A', points: 4.0 };
  if (score >= 80) return { letter: 'A-', points: 3.7 };
  if (score >= 77) return { letter: 'B+', points: 3.3 };
  if (score >= 73) return { letter: 'B', points: 3.0 };
  if (score >= 70) return { letter: 'B-', points: 2.7 };
  if (score >= 67) return { letter: 'C+', points: 2.3 };
  if (score >= 63) return { letter: 'C', points: 2.0 };
  if (score >= 60) return { letter: 'C-', points: 1.7 };
  if (score >= 50) return { letter: 'D', points: 1.0 };
  return { letter: 'F', points: 0.0 };
}

/**
 * Generate a student/staff number
 */
function generateStudentNumber(collegeSlug, year) {
  const prefix = {
    ledra: 'LC',
    culinary: 'CSCA',
    sae: 'CIAE',
  }[collegeSlug] || 'CCG';
  const random = Math.floor(Math.random() * 9000) + 1000;
  return `${prefix}-${year}-${random}`;
}

module.exports = { paginate, getPagination, createError, computeGrade, generateStudentNumber };
