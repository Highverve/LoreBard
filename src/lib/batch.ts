import { AT_ONCE, inParallel } from "./pool";
import { batchEstimate, estimate, left, runSpeed, tally, type TextKind } from "./pace";

/**
 * Writes the picked ideas several at a time, saving each as it's done, with a
 * busy line naming the ones being written and the time left.
 */
export async function writeBatch<T>(args: {
  picked: T[];
  kind: TextKind;
  nameOf: (idea: T) => string;
  limit?: number;
  signal: AbortSignal;
  setRunning: (s: string) => void;
  write: (idea: T, index: number) => Promise<void>;
}) {
  const { picked, kind, nameOf, signal } = args;
  const limit = args.limit ?? AT_ONCE;
  const doing = new Set<string>();
  let done = 0;
  const speed = runSpeed();
  const show = () => {
    const rest = picked.length - done;
    // Once some are done, the run's own speed says best how long the rest take.
    const secs = limit > 1 ? batchEstimate(kind, rest, done ? speed() : 0) : estimate([[kind, rest]]);
    args.setRunning(`Writing ${[...doing].join(", ")} (${done} of ${picked.length} done)${left(secs)}…`);
  };
  const learn = tally(kind, limit > 1);
  await inParallel(
    picked,
    limit,
    async (idea, n) => {
      doing.add(nameOf(idea));
      show();
      try {
        await args.write(idea, n);
        done++;
      } finally {
        doing.delete(nameOf(idea));
        if (doing.size) show();
      }
    },
    signal,
  );
  learn(done);
}

