/**
 * Undo / Redo for the round: a pure history of whole RoundState snapshots, kept in memory only
 * (it does not survive a reload). Every edit to the round is recorded, clears and course/date
 * changes included. Moving between holes replaces the present without a step.
 */
export const HISTORY_CAP = 100;

export interface History<T> {
  past: T[];
  present: T;
  future: T[];
}

export function createHistory<T>(present: T): History<T> {
  return { past: [], present, future: [] };
}

/** An edit: the old present goes on the undo stack (capped), the redo stack is dropped. */
export function record<T>(history: History<T>, next: T, cap = HISTORY_CAP): History<T> {
  if (next === history.present) return history;
  const past = [...history.past, history.present];
  if (past.length > cap) past.splice(0, past.length - cap);
  return { past, present: next, future: [] };
}

/** Not an edit (e.g. moving to another hole): change the present, keep both stacks. */
export function replacePresent<T>(history: History<T>, next: T): History<T> {
  return { ...history, present: next };
}

export function canUndo<T>(history: History<T>): boolean {
  return history.past.length > 0;
}

export function canRedo<T>(history: History<T>): boolean {
  return history.future.length > 0;
}

export function undo<T>(history: History<T>): History<T> {
  if (!canUndo(history)) return history;
  const past = history.past.slice(0, -1);
  return { past, present: history.past[history.past.length - 1], future: [history.present, ...history.future] };
}

export function redo<T>(history: History<T>): History<T> {
  if (!canRedo(history)) return history;
  const [next, ...future] = history.future;
  return { past: [...history.past, history.present], present: next, future };
}
