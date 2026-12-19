import type { Course, CustomCourse } from "./types";

/**
 * Built-in courses. Add a course here (one object) and it shows up in the course picker.
 * csvName must have no comma; tees is the CSV tee value (lowercase); teeName is what Drey sees.
 */
export const COURSES: Course[] = [
  {
    id: "pinewoods",
    name: "Pinewoods G&CC, Baguio",
    csvName: "Pinewoods G&CC Baguio",
    tees: "blue",
    teeName: "Blue",
    yards: 5557,
    pars: [4, 4, 4, 4, 4, 3, 5, 4, 3, 5, 4, 3, 5, 5, 4, 3, 4, 4],
  },
  {
    id: "camp-john-hay",
    name: "Camp John Hay Golf Club, Baguio",
    csvName: "Camp John Hay Golf Club Baguio",
    tees: "blue",
    teeName: "Blue",
    yards: 5517,
    rating: 67.3,
    slope: 125,
    pars: [5, 4, 4, 3, 4, 3, 4, 4, 4, 4, 3, 4, 3, 4, 3, 5, 5, 3],
  },
];

/** The start-screen course option for typing a course in. */
export const CUSTOM_CHOICE = "__custom";

/** Built-in course by id; anything unknown falls back to the first built-in (Pinewoods). */
export function courseById(id: string): Course {
  return COURSES.find((course) => course.id === id) ?? COURSES[0];
}

export function isBuiltinId(id: string): boolean {
  return COURSES.some((course) => course.id === id);
}

/** CSV-safe text: commas removed (the built-in csvName rule), whitespace collapsed, trimmed. */
export function csvSafe(text: string): string {
  return text.replace(/,/g, "").replace(/\s+/g, " ").trim();
}

/** CSV tees value: tee name trimmed, lowercased, commas removed. "Blue" -> "blue". */
export function teesCsv(teeName: string): string {
  return csvSafe(teeName).toLowerCase();
}

/** Display tee name of a course (falls back to the CSV value). */
export function teeNameOf(course: Course): string {
  return course.teeName ?? course.tees;
}

/** Tap a par cell: 4 -> 5 -> 3 -> 4. Anything else goes back to 4. */
export function cyclePar(par: number): number {
  if (par === 4) return 5;
  if (par === 5) return 3;
  return 4;
}

export function defaultPars(): number[] {
  return Array.from({ length: 18 }, () => 4);
}

export function parTotal(pars: number[]): number {
  return pars.reduce((sum, par) => sum + par, 0);
}

/** A real calendar date written YYYY-MM-DD. */
export function isValidIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1900 || year > 2999 || month < 1 || month > 12 || day < 1) return false;
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day <= days;
}

export function validPars(pars: unknown): pars is number[] {
  return (
    Array.isArray(pars) &&
    pars.length === 18 &&
    pars.every((par) => typeof par === "number" && Number.isInteger(par) && par >= 3 && par <= 6)
  );
}

/** What the start screen / course form needs before Create Scorecard (or Save course) is allowed. */
export interface SetupErrors {
  date?: string;
  name?: string;
  tee?: string;
  pars?: string;
  yards?: string;
  rating?: string;
  slope?: string;
}

/** Optional number field: "" -> null, a number in range -> that number, anything else -> undefined (invalid). */
export function parseOptional(text: string, min: number, max: number, integer: boolean): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return undefined;
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < min || value > max) return undefined;
  if (integer && !Number.isInteger(value)) return undefined;
  return value;
}

export const YARDS_RANGE = [1, 9999] as const;
export const RATING_RANGE = [40, 90] as const;
export const SLOPE_RANGE = [55, 155] as const;

/** The "Type it myself" form, as typed (text fields stay strings until saved). */
export interface CourseForm {
  /** The custom course being edited, or null for a new one. */
  id: string | null;
  name: string;
  teeName: string;
  yards: string;
  rating: string;
  slope: string;
  pars: number[];
}

export function emptyCourseForm(): CourseForm {
  return { id: null, name: "", teeName: "", yards: "", rating: "", slope: "", pars: defaultPars() };
}

export function courseFormFrom(course: CustomCourse): CourseForm {
  return {
    id: course.id,
    name: course.name,
    teeName: course.teeName,
    yards: course.yards === null ? "" : String(course.yards),
    rating: course.rating === null ? "" : String(course.rating),
    slope: course.slope === null ? "" : String(course.slope),
    pars: course.pars.slice(),
  };
}

/** 9999 -> "9,999" (fixed en-US grouping, whatever the phone's locale). */
function fmt(n: number): string {
  return n.toLocaleString("en-US");
}

/**
 * What the custom course form still needs, for the hint under a disabled Save course button:
 * "Still needed: course name, tee name." plus "Fix: yards." for a bad optional number.
 * Empty when the form is valid.
 */
export function missingText(errors: SetupErrors): string {
  const needed = [
    errors.date ? "date" : "",
    errors.name ? "course name" : "",
    errors.tee ? "tee name" : "",
    errors.pars ? "all 18 pars" : "",
  ].filter(Boolean);
  const fix = [errors.yards ? "yards" : "", errors.rating ? "rating" : "", errors.slope ? "slope" : ""].filter(Boolean);
  const parts: string[] = [];
  if (needed.length) parts.push(`Still needed: ${needed.join(", ")}.`);
  if (fix.length) parts.push(`Fix ${fix.join(", ")} (see above).`);
  return parts.join(" ");
}

/** Required: course name, tee name, 18 pars. Optional yards / rating / slope must be valid if given. */
export function validateCourseForm(form: CourseForm): SetupErrors {
  const errors: SetupErrors = {};
  if (csvSafe(form.name) === "") errors.name = "Type the course name";
  if (teesCsv(form.teeName) === "") errors.tee = "Type the tee name";
  if (!validPars(form.pars)) errors.pars = "Set all 18 pars";
  if (parseOptional(form.yards, YARDS_RANGE[0], YARDS_RANGE[1], true) === undefined) {
    errors.yards = `Yards: type a whole number from ${fmt(YARDS_RANGE[0])} to ${fmt(YARDS_RANGE[1])}, or leave it blank`;
  }
  if (parseOptional(form.rating, RATING_RANGE[0], RATING_RANGE[1], false) === undefined) {
    errors.rating = `Rating: type a number from ${RATING_RANGE[0]} to ${RATING_RANGE[1]} (like 70.5), or leave it blank`;
  }
  if (parseOptional(form.slope, SLOPE_RANGE[0], SLOPE_RANGE[1], true) === undefined) {
    errors.slope = `Slope: type a whole number from ${SLOPE_RANGE[0]} to ${SLOPE_RANGE[1]}, or leave it blank`;
  }
  return errors;
}

/** The custom course a valid form describes (null if the form is not valid). */
export function customFromForm(form: CourseForm, newId: string): CustomCourse | null {
  if (Object.keys(validateCourseForm(form)).length > 0) return null;
  return {
    id: form.id ?? newId,
    name: form.name.replace(/\s+/g, " ").trim(),
    teeName: form.teeName.replace(/\s+/g, " ").trim(),
    yards: parseOptional(form.yards, YARDS_RANGE[0], YARDS_RANGE[1], true) ?? null,
    rating: parseOptional(form.rating, RATING_RANGE[0], RATING_RANGE[1], false) ?? null,
    slope: parseOptional(form.slope, SLOPE_RANGE[0], SLOPE_RANGE[1], true) ?? null,
    pars: form.pars.slice(),
  };
}

/** The round's course snapshot for a saved custom course. */
export function courseFromCustom(custom: CustomCourse): Course {
  return {
    id: custom.id,
    name: custom.name,
    csvName: csvSafe(custom.name),
    tees: teesCsv(custom.teeName),
    teeName: custom.teeName,
    yards: custom.yards,
    pars: custom.pars.slice(),
    rating: custom.rating,
    slope: custom.slope,
  };
}

/**
 * The round's course snapshot for a course (built-in, or a saved custom one) with the tee name Drey typed.
 * The built-in yards belong to its own tees: with any other tee name yards is left blank
 * (never made up). The default tee gives back the built-in exactly (Pinewoods -> "blue", 5557).
 */
export function courseFromBuiltin(builtin: Course, teeName: string): Course {
  const tees = teesCsv(teeName);
  if (tees === "" || tees === builtin.tees) return { ...builtin, pars: builtin.pars.slice() };
  const other: Course = {
    ...builtin,
    tees,
    teeName: teeName.replace(/\s+/g, " ").trim(),
    yards: null,
    pars: builtin.pars.slice(),
  };
  // Rating and slope belong to the course's own tees too.
  if ("rating" in builtin) other.rating = null;
  if ("slope" in builtin) other.slope = null;
  return other;
}

/** Start screen check: date, course name, all 18 pars and tee name. */
export function validateStart(date: string, course: Course | null, teeName: string): SetupErrors {
  const errors: SetupErrors = {};
  if (!isValidIsoDate(date)) errors.date = "Pick the date";
  if (!course || csvSafe(course.name) === "") errors.name = "Pick a course";
  if (course && !validPars(course.pars)) errors.pars = "Set all 18 pars";
  if (teesCsv(teeName) === "") errors.tee = "Type the tee name";
  return errors;
}
