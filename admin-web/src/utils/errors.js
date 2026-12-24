// Turns an Axios error from the TRIMLY API into a readable message.
export const getErrorMessage = (error, fallback = "Something went wrong. Please try again.") => {
  if (!error) return fallback;
  if (error.code === "ECONNABORTED") return "The server took too long to respond. Please try again.";
  if (!error.response) return "Cannot reach the TRIMLY server. Check that the backend is running.";

  const data = error.response.data;
  return data?.error?.message || data?.message || fallback;
};

export const getErrorCode = (error) => error?.response?.data?.error?.code || null;
