const multer = require('multer');

// Store uploaded files in memory buffer for quick parsing and SHA-256 calculation
const storage = multer.memoryStorage();

// File filter: accept CSV, ZIP, Excel (.xlsx/.xls), or generic binary/text statement uploads
const ALLOWED_EXTENSIONS = ['.csv', '.zip', '.xlsx', '.xls', '.txt'];
const ALLOWED_MIMES = new Set([
  'text/csv',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/csv',
  'application/zip',
  'application/x-zip-compressed',
  'multipart/x-zip',
  'text/plain',
  'application/octet-stream',
  '*/*',
]);

const fileFilter = (req, file, cb) => {
  const lowerName = (file.originalname || '').toLowerCase();
  const hasAllowedExtension = ALLOWED_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
  const hasAllowedMime = !file.mimetype || ALLOWED_MIMES.has(file.mimetype.toLowerCase());

  if (hasAllowedExtension || hasAllowedMime) {
    cb(null, true);
  } else {
    const error = new Error('Invalid file type. Please upload a CSV, ZIP, or Excel statement file.');
    error.statusCode = 400;
    cb(error, false);
  }
};

const uploadCsv = multer({
  storage,
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB limit
  },
  fileFilter,
});

module.exports = uploadCsv;

