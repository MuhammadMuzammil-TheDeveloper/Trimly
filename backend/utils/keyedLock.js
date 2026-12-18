// Runs tasks that share a key one after another (single server process).
const tails = new Map();

export const withLock = async (key, task) => {
  const previous = tails.get(key) || Promise.resolve();
  const run = previous.then(task, task);
  const tail = run.catch(() => {});
  tails.set(key, tail);

  try {
    return await run;
  } finally {
    if (tails.get(key) === tail) tails.delete(key);
  }
};
