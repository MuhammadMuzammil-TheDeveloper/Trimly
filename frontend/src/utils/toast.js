// The app's one toast queue. Screens call toast.success/error/warning/info;
// components/shared/ToastHost draws whatever is current.
const DURATIONS = { success: 2500, info: 3000, warning: 3500, error: 4000 };
const WAITING_LIMIT = 2;

let current = null;
let waiting = [];
let timer = null;
let lastId = 0;
const listeners = new Set();
const emit = () => listeners.forEach(listener => listener());

const next = () => {
  if (timer) clearTimeout(timer);
  timer = null;
  current = waiting.shift() || null;
  if (current) {
    timer = setTimeout(next, current.duration);
    timer?.unref?.(); // lets the Node tests finish
  }
  emit();
};

const show = (type, message, duration) => {
  if (!message) return;
  // The same message is never stacked twice.
  if (current?.message === message || waiting.some(item => item.message === message)) return;
  lastId += 1;
  waiting = [...waiting, { id: lastId, type, message, duration: duration || DURATIONS[type] }].slice(-WAITING_LIMIT);
  if (!current) next();
};

export const toast = {
  success: (message, duration) => show('success', message, duration),
  error: (message, duration) => show('error', message, duration),
  warning: (message, duration) => show('warning', message, duration),
  info: (message, duration) => show('info', message, duration),
};
export const subscribeToast = listener => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export const currentToast = () => current;
export const resetToasts = () => { waiting = []; next(); };

export const NO_INTERNET = 'Please check your internet connection.';
const TECHNICAL = /[{}<>]|\b\w*Error\b:?|Cast to|E\d{4,}|ObjectId|status code|undefined|null|ECONN|\bat \w+\.|^[A-Z0-9_]+$|auth\//;

// A server message is shown only when a person can understand it.
export function friendlyMessage(error, fallback = 'Something went wrong. Please try again.') {
  if (error?.isAxiosError && !error.response) return NO_INTERNET;
  if (error?.response?.status >= 500) return fallback;
  const text = typeof error === 'string' ? error
    : error?.response?.data?.error?.message || error?.response?.data?.message;
  if (typeof text !== 'string') return fallback;
  if (/network error|network-request-failed|timeout of \d+/i.test(text)) return NO_INTERNET;
  return text.length > 140 || TECHNICAL.test(text) ? fallback : text;
}
