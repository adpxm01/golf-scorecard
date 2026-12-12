import { courseById } from "./courses";
import { emptyRound, normalizeHole, todayLocal } from "./logic";
import type { RoundState } from "./types";

export const STORAGE_KEY = "drey-golf-scorecard-v1";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function defaultStorage(): StorageLike {
  if (typeof localStorage === "undefined") {
    throw new Error("localStorage is not available");
  }
  return localStorage;
}

export function saveState(state: RoundState, storage: StorageLike = defaultStorage()): boolean {
  try {
    storage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        v: 1,
        courseId: state.courseId,
        date: state.date,
        current: state.current,
        draft: state.draft,
      }),
    );
    return true;
  } catch {
    return false;
  }
}

export function clearState(storage: StorageLike = defaultStorage()): void {
  try {
    storage.removeItem(STORAGE_KEY);
  } catch {
    /* Private mode can refuse storage. The form is still cleared in memory. */
  }
}

export function loadState(storage: StorageLike = defaultStorage(), today = todayLocal()): RoundState | null {
  try {
    return parseRound(storage.getItem(STORAGE_KEY), today);
  } catch {
    return null;
  }
}

export function parseRound(raw: string | null, today = todayLocal()): RoundState | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!data || typeof data !== "object") return null;
  const record = data as {
    v?: unknown;
    courseId?: unknown;
    date?: unknown;
    current?: unknown;
    draft?: unknown;
  };
  if (record.v !== 1 || !Array.isArray(record.draft) || record.draft.length !== 18) return null;
  const courseId = courseById(typeof record.courseId === "string" ? record.courseId : "").id;
  const date = typeof record.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(record.date) ? record.date : today;
  const current =
    typeof record.current === "number" && record.current >= 0 && record.current <= 17
      ? Math.round(record.current)
      : 0;
  const base = emptyRound(date, courseId);
  base.current = current;
  base.draft = record.draft.map((hole) => normalizeHole(hole));
  return base;
}
