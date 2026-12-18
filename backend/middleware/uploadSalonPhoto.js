import multer from "multer";

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES, files: 1, fields: 5, parts: 8 },
  fileFilter: (req, file, callback) => {
    if (!ALLOWED_TYPES.includes(file.mimetype)) {
      const error = new Error("Only JPG, PNG and WEBP images are allowed");
      error.code = "UNSUPPORTED_MEDIA_TYPE";
      return callback(error);
    }
    callback(null, true);
  },
});

const fail = (res, status, code, message) =>
  res.status(status).json({ success: false, error: { code, message } });

// Multipart field `photo` (one image, 5 MB) plus text fields `purpose` and
// `revision`. The content itself is verified again by the service.
const uploadSalonPhoto = (req, res, next) => {
  upload.single("photo")(req, res, (error) => {
    if (!error) return next();

    switch (error.code) {
      case "LIMIT_FILE_SIZE":
        return fail(res, 413, "FILE_TOO_LARGE", "The photo must be smaller than 5 MB");
      case "LIMIT_UNEXPECTED_FILE":
      case "LIMIT_FILE_COUNT":
      case "LIMIT_PART_COUNT":
        return fail(res, 400, "TOO_MANY_FILES", "Send exactly one image in the field `photo`");
      case "UNSUPPORTED_MEDIA_TYPE":
        return fail(res, 415, "UNSUPPORTED_MEDIA_TYPE", error.message);
      default:
        return fail(res, 400, "UPLOAD_FAILED", "The upload could not be read");
    }
  });
};

export default uploadSalonPhoto;
