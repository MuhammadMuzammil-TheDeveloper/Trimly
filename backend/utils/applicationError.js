// An error that already knows its HTTP answer: status, stable code, message
// and optional field details. Controllers turn it into the standard envelope.
export class ApplicationError extends Error {
  constructor(statusCode, code, message, details = undefined) {
    super(message);
    this.name = "ApplicationError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export const sendApplicationError = (res, error, context = "salon application") => {
  if (error instanceof ApplicationError) {
    return res.status(error.statusCode).json({
      success: false,
      error: {
        code: error.code,
        message: error.message,
        ...(error.details && { details: error.details }),
      },
    });
  }
  // Never show raw database or library errors.
  console.error(`[${context}]`, error?.message || error);
  return res.status(500).json({
    success: false,
    error: { code: "SERVER_ERROR", message: "Internal server error" },
  });
};
