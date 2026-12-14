// Translates a MongoDB duplicate key error (E11000) into the domain error
// codes our controllers already map to 409. Any other error is rethrown as-is.
export const rethrowDuplicateKeyError = (error) => {
  if (error?.code === 11000) {
    const fields = Object.keys(error.keyPattern || error.keyValue || {});
    if (fields.includes("phone")) throw new Error("PHONE_EXISTS");
    if (fields.includes("email")) throw new Error("EMAIL_EXISTS");
  }
  throw error;
};
