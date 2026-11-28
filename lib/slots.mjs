// Lets only so many runs go at once; the others wait their turn, in the order they came.

/**
 * A gate that lets at most `max` runs go at once.
 * @param {number} max how many runs may go at once
 * @returns {<T>(fn: () => T | Promise<T>, onWait?: () => void) => Promise<T>} runs fn when a slot is free.
 *   onWait is called once, before waiting, when no slot is free. The slot is freed when fn ends, whether it
 *   returns or throws; its result or error goes to the caller.
 */
export function slots(max) {
  let busy = 0;
  const queue = [];
  // A freed slot passes straight to the first waiting run, so a newcomer cannot take it first.
  const next = () => {
    const waiter = queue.shift();
    if (waiter) waiter();
    else busy--;
  };
  return async (fn, onWait = () => {}) => {
    if (busy >= max) {
      onWait();
      await new Promise((resolve) => queue.push(resolve));
    } else busy++;
    try { return await fn(); } finally { next(); }
  };
}
