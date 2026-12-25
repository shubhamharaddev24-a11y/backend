const cloudinary = require('cloudinary').v2;
const multer = require('multer');
const crypto = require('crypto');
const { CloudinaryStorage } = require('multer-storage-cloudinary');
const ApiError = require('../utils/ApiError');
const fs = require('fs');
const path = require('path');

// Strict allow-lists (SVG intentionally excluded to prevent stored XSS)
const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.mp4', '.mov']);
const ALLOWED_MIMETYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/gif',
  'image/webp',
  'video/mp4',
  'video/quicktime'
]);

const makeSafeFilename = (prefix = 'media') => {
  const safePrefix = String(prefix).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20) || 'media';
  return `${safePrefix}-${Date.now()}-${crypto.randomBytes(8).toString('hex')}`;
};

// Determine if we should use Cloudinary based on environment credentials
const useCloudinary = process.env.CLOUDINARY_API_KEY &&
                      !process.env.CLOUDINARY_API_KEY.includes('your-cloudinary') &&
                      process.env.CLOUDINARY_CLOUD_NAME &&
                      !process.env.CLOUDINARY_CLOUD_NAME.includes('your-cloudinary');

let storage;

if (useCloudinary) {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET
  });

  storage = new CloudinaryStorage({
    cloudinary,
    params: {
      folder: 'shubham-photos',
      allowed_formats: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'mp4', 'mov'],
      public_id: (req, file) => makeSafeFilename(file.fieldname)
    }
  });
} else {
  const uploadDir = process.env.NODE_ENV === 'production'
    ? path.join('/tmp', 'public/uploads')
    : path.join(__dirname, '../../public/uploads');

  try {
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
  } catch (err) {
    console.warn('⚠️ Could not create local upload directory:', err.message);
  }

  storage = multer.diskStorage({
    destination: (req, file, cb) => {
      cb(null, uploadDir);
    },
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase();
      const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : '.bin';
      cb(null, `${makeSafeFilename(file.fieldname)}${safeExt}`);
    }
  });
}

// Initialize multer with strict extension + MIME validation
const upload = multer({
  storage,
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB limit
    files: 10
  },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const mime = String(file.mimetype || '').toLowerCase();

    if (ALLOWED_EXTENSIONS.has(ext) && ALLOWED_MIMETYPES.has(mime)) {
      return cb(null, true);
    }
    return cb(new ApiError(400, 'Invalid file type. Only JPG, PNG, GIF, WebP, MP4, and MOV files are allowed.'));
  }
});

exports.uploadSingle = (fieldName) => upload.single(fieldName);
exports.uploadMultiple = (fieldName, maxCount = 5) => upload.array(fieldName, maxCount);

exports.getFileUrl = (file, req) => {
  if (useCloudinary) {
    return file.path;
  }
  const host = req.get('host');
  return `${req.protocol}://${host}/uploads/${file.filename}`;
};

exports.deleteFile = async (publicId) => {
  if (!useCloudinary) {
    try {
      const filePath = path.join(__dirname, '../../public/uploads', path.basename(String(publicId)));
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
      return { result: 'ok' };
    } catch (err) {
      console.error('Error deleting local file:', err.message);
      return { result: 'failed' };
    }
  }

  try {
    return await cloudinary.uploader.destroy(publicId);
  } catch (error) {
    console.error('Error deleting file from Cloudinary:', error.message);
    throw new ApiError(500, 'Failed to delete file');
  }
};

exports.getFileInfo = async (publicId) => {
  if (!useCloudinary) {
    return { public_id: publicId, local: true };
  }

  try {
    return await cloudinary.api.resource(publicId);
  } catch (error) {
    console.error('Error getting file info from Cloudinary:', error.message);
    throw new ApiError(404, 'File not found');
  }
};
