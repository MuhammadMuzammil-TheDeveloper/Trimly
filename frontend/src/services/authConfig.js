// Each request gets fresh headers. Additional headers stay local to the caller.
export default function authConfig(token) {
  return { headers: { Authorization: `Bearer ${token}` } };
}
