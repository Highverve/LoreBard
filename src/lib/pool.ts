/**
 * Several generation requests at once. LM Studio answers up to four
 * predictions together (its "parallel" setting), and together they finish far
 * sooner than one after another. Measured 2026-12-21 writing full characters
 * with Cydonia 24B on an RX 7800 XT: one alone took 80 s; three at once 86 s
 * (2.8 times as fast); four at once 106 s (3 times).
 */

/** How many characters, creatures or quests are written at the same time. */
export const AT_ONCE = 4;

/** How much faster `n` things go written together than one by one, for estimates. */
export function batchGain(n: number): number {
  return [1, 1, 1.9, 2.8, 3][Math.max(0, Math.min(n, AT_ONCE))] ?? 3;
}

/**
 * Runs `fn` for each item, at most `limit` at a time. No new ones start once
 * `signal` aborts; the first error is thrown after the running ones finish.
 */
export async function inParallel<T>(items: T[], limit: number, fn: (item: T, index: number) => Promise<void>, signal?: AbortSignal): Promise<void> {
  let next = 0;
  let failure: unknown;
  const worker = async () => {
    while (next < items.length && !signal?.aborted && failure === undefined) {
      const i = next++;
      try {
        await fn(items[i], i);
      } catch (err) {
        failure ??= err;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  if (failure !== undefined) throw failure;
}
