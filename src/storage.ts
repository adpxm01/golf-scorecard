import { courseById, csvSafe, teesCsv, validPars } from "./courses";
import { emptyRound, normalizeHole, todayManila } from "./logic";
import type { Course, CustomCourse, RoundState } from "./types";

/** The round. Same key and same "v": 1 as the live version: v4 only adds fields. */
export const STORAGE_KEY = "drey-golf-scorecard-v1";
/** Drey's typed-in courses. */
export const COURSES_KEY = "drey-golf-courses-v1";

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
        course: state.course,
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

export function loadState(storage: StorageLike = defaultStorage(), today = todayManila()): RoundState | null {
  try {
    return parseRound(storage.getItem(STORAGE_KEY), today);
  } catch {
    return null;
  }
}

function finiteOrNull(value: unknown, min: number, max: number): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max ? value : null;
}

/**
 * A saved course snapshot (v4 rounds). Anything missing or malformed gives null and the round
 * falls back to the built-in course for its courseId (how v1-v3 rounds load).
 */
export function parseCourse(value: unknown): Course | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.name !== "string" || csvSafe(raw.name) === "") return null;
  if (!validPars(raw.pars)) return null;
  const teeName = typeof raw.teeName === "string" ? raw.teeName : typeof raw.tees === "string" ? raw.tees : "";
  const tees = typeof raw.tees === "string" ? teesCsv(raw.tees) : teesCsv(teeName);
  if (tees === "") return null;
  const course: Course = {
    id: typeof raw.id === "string" && raw.id ? raw.id : "custom",
    name: raw.name,
    csvName: typeof raw.csvName === "string" && csvSafe(raw.csvName) ? csvSafe(raw.csvName) : csvSafe(raw.name),
    tees,
    yards: finiteOrNull(raw.yards, 0, 99999),
    pars: (raw.pars as number[]).slice(),
  };
  if (typeof raw.teeName === "string") course.teeName = raw.teeName;
  if ("rating" in raw) course.rating = finiteOrNull(raw.rating, 0, 200);
  if ("slope" in raw) course.slope = finiteOrNull(raw.slope, 0, 200);
  return course;
}

export function parseRound(raw: string | null, today = todayManila()): RoundState | null {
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
    course?: unknown;
  };
  if (record.v !== 1 || !Array.isArray(record.draft) || record.draft.length !== 18) return null;
  const savedId = typeof record.courseId === "string" ? record.courseId : "";
  const date = typeof record.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(record.date) ? record.date : today;
  const current =
    typeof record.current === "number" && record.current >= 0 && record.current <= 17
      ? Math.round(record.current)
      : 0;
  // v1-v3 rounds have no snapshot: courseId "pinewoods" (or anything unknown) -> built-in Pinewoods,
  // so their CSV is unchanged.
  const snapshot = parseCourse(record.course);
  const base = snapshot ? emptyRound(date, snapshot) : emptyRound(date, courseById(savedId).id);
  if (snapshot && savedId) base.courseId = savedId;
  base.current = current;
  base.draft = record.draft.map((hole) => normalizeHole(hole));
  return base;
}

/* ---------- Custom courses ---------- */

function parseCustom(value: unknown): CustomCourse | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.id !== "string" || !raw.id) return null;
  if (typeof raw.name !== "string" || csvSafe(raw.name) === "") return null;
  if (typeof raw.teeName !== "string" || teesCsv(raw.teeName) === "") return null;
  if (!validPars(raw.pars)) return null;
  return {
    id: raw.id,
    name: raw.name,
    teeName: raw.teeName,
    yards: finiteOrNull(raw.yards, 0, 99999),
    rating: finiteOrNull(raw.rating, 0, 200),
    slope: finiteOrNull(raw.slope, 0, 200),
    pars: (raw.pars as number[]).slice(),
  };
}

/** Saved custom courses. Junk entries are skipped; never throws. */
export function loadCustomCourses(storage: StorageLike = defaultStorage()): CustomCourse[] {
  try {
    const raw = storage.getItem(COURSES_KEY);
    if (!raw) return [];
    const data = JSON.parse(raw) as { v?: unknown; courses?: unknown };
    if (!data || typeof data !== "object" || !Array.isArray(data.courses)) return [];
    const seen = new Set<string>();
    const courses: CustomCourse[] = [];
    for (const item of data.courses) {
      const course = parseCustom(item);
      if (!course || seen.has(course.id)) continue;
      seen.add(course.id);
      courses.push(course);
    }
    return courses;
  } catch {
    return [];
  }
}

export function saveCustomCourses(courses: CustomCourse[], storage: StorageLike = defaultStorage()): boolean {
  try {
    storage.setItem(COURSES_KEY, JSON.stringify({ v: 1, courses }));
    return true;
  } catch {
    return false;
  }
}

/** Add a new course or replace the one with the same id (edit). Returns the new list. */
export function upsertCustomCourse(courses: CustomCourse[], course: CustomCourse): CustomCourse[] {
  const index = courses.findIndex((item) => item.id === course.id);
  if (index === -1) return [...courses, course];
  return courses.map((item, i) => (i === index ? course : item));
}
