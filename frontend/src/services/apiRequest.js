import api from './api';

// Uses the existing Axios client and refresh interceptor. Returns the inner data once.
export async function request(token, method, path, input, key) {
  if (!token) throw new Error('Your session has expired.');
  const headers = { Authorization: 'Bearer ' + token };
  if (key) headers['Idempotency-Key'] = key;
  const response = await api.request({
    method, url: '/api/' + path, headers,
    ...(method === 'GET' ? { params: input } : { data: input }),
  });
  const body = response.data;
  if (!body?.success || body.data == null) {
    throw new Error(body?.error?.message || body?.message || 'The server did not confirm this action.');
  }
  return body.data;
}

export const requestId = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
