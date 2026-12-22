/**
 * How fast the language model wrote its last runs, for the little graph under
 * the status line. Kept in the data folder (state/speeds.json).
 */
import { create } from "zustand";
import { readState, writeState } from "./storage";
import { modelLabel } from "./status";

/** How many runs the graph shows. */
export const RUNS = 15;

export interface SpeedRun {
  /** Tokens a second on average, all requests running together. */
  rate: number;
  model: string;
  at: number;
}

export const useSpeeds = create<{ runs: SpeedRun[] }>(() => ({ runs: [] }));

void readState<{ runs: SpeedRun[] }>("speeds").then((saved) => {
  // Runs made before the file was read come after its own.
  if (Array.isArray(saved?.runs)) useSpeeds.setState((s) => ({ runs: [...saved.runs, ...s.runs].slice(-RUNS) }));
});

export function recordRun(rate: number, model: string) {
  if (!Number.isFinite(rate) || rate <= 0) return;
  const runs = [...useSpeeds.getState().runs, { rate: Math.round(rate * 10) / 10, model: modelLabel(model), at: Date.now() }].slice(-RUNS);
  useSpeeds.setState({ runs });
  void writeState("speeds", { runs }).catch(() => {});
}
