export type TeeShot = "F" | "L" | "R" | "B" | "H" | "OB" | "-";

export type TeeObMode = "OB-drop" | "OB-retee";

export type OtherShot = "2nd" | "3rd+";

export type PenaltyKind =
  | "hazard"
  | "unplayable"
  | "OB-drop"
  | "OB-retee"
  | "lost-drop"
  | "lost-rehit";

export type RecoveryShot = "2nd" | "3rd" | "4th+";

export type ApproachMiss = "short" | "long" | "left" | "right";

/**
 * Stepper fields. "swings" is what Drey enters; "shotsToGreen" is kept for older code and tests
 * (setting it sets swings so that shots to green comes out at that value).
 */
export type CountField = "swings" | "shotsToGreen" | "chips" | "fringePutts" | "putts";

/** Contact on one full swing or chip (v6). */
export type ContactKind = "good" | "fat" | "thin" | "shank" | "toeheel" | "other";

/** Per-shot contact for a hole (v6), see contact.ts. */
export interface HoleContact {
  /** One tag per full swing in order (index 0 = tee shot). Missing entries are "good". */
  swings: ContactKind[];
  /** One tag per chip in order (index 0 = Chip 1). Missing entries are "good". */
  chips: ContactKind[];
  /** "Didn't track contact": the hole exports "na", not all good. */
  notTracked: boolean;
  /**
   * Older hole edited, contact never logged: a hole played before v6 (no `contact`) that was
   * edited in v6. Exports "na" until Drey taps the Contact row (a tag or "Didn't track").
   */
  legacy?: boolean;
}

export interface OtherPenalty {
  shot: OtherShot;
  kind: PenaltyKind;
}

export interface HoleDraft {
  tee: TeeShot | null;
  teeObMode: TeeObMode;
  penalties: OtherPenalty[];
  recovery: RecoveryShot[];
  /**
   * Full swings (v4): every real full swing incl. the tee shot, re-tee swings and whiffs;
   * not chips, fringe putts, putts or penalty strokes.
   */
  swings: number;
  /**
   * False on a fresh hole: the swings stepper shows par − 2 as a greyed suggestion and the
   * first tee / swings / GIR tap sets swings to par − 2 before applying itself.
   */
  swingsSet: boolean;
  /**
   * shots_to_green = swings + chips + fringePutts. Stored and kept in sync whenever one of those
   * three changes. A hole migrated from v1-v3 keeps its stored value until one of them is edited
   * (an old hole can have shots to green below chips + fringe putts), so its CSV never changes.
   */
  shotsToGreen: number;
  approachMiss: ApproachMiss | null;
  chips: number;
  fringePutts: number;
  putts: number;
  score: number;
  scoreManual: boolean;
  /**
   * Optional (v6). Absent on holes saved before contact tracking and on holes never played since;
   * such holes export a blank contact column. Never touches score, penalties or shots to green.
   */
  contact?: HoleContact;
}

export interface RoundState {
  /** Built-in id ("pinewoods"), a custom course id, or "custom". */
  courseId: string;
  /** What was picked at the start, so the CSV and pars survive edits to the saved course. */
  course: Course;
  date: string;
  draft: HoleDraft[];
  current: number;
}

export interface Course {
  id: string;
  /** Display name. */
  name: string;
  /** CSV course column: no commas. */
  csvName: string;
  /** CSV tees column: tee name lowercased, trimmed, no commas ("blue"). */
  tees: string;
  /** Total yards, or null when not given (exports as an empty field). */
  yards: number | null;
  pars: number[];
  /** Display tee name ("Blue"). Defaults to `tees`. */
  teeName?: string;
  /** Course rating / slope: stored with the course only, never in the CSV. */
  rating?: number | null;
  slope?: number | null;
}

/** A course Drey typed in ("Type it myself"), saved under its own storage key. */
export interface CustomCourse {
  id: string;
  name: string;
  teeName: string;
  yards: number | null;
  rating: number | null;
  slope: number | null;
  pars: number[];
}
