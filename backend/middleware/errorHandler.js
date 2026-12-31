// Everything the routes did not answer goes out in the usual JSON envelope,
// never as an HTML page with a stack trace.
const send = (res, status, code, message) =>
  res.status(status).json({ success: false, error: { code, message } });

export const notFound = (req, res) =>
  send(res, 404, "NOT_FOUND", "This address does not exist");

// eslint-disable-next-line no-unused-vars
export const errorHandler = (error, req, res, next) => {
  if (res.headersSent) return next(error);

  if (error.type === "entity.parse.failed") {
    return send(res, 400, "INVALID_JSON", "The request body is not valid JSON");
  }
  if (error.type === "entity.too.large") {
    return send(res, 413, "PAYLOAD_TOO_LARGE", "The request body is too large");
  }
  const status = error.status || error.statusCode;
  if (status >= 400 && status < 500) {
    return send(res, status, "BAD_REQUEST", "The request could not be processed");
  }

  console.error("Unhandled error:", error);
  return send(res, 500, "INTERNAL_ERROR", "Internal server error");
};
