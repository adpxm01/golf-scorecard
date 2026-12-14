/**
 * Pure helpers for the round flow UI: top bar, hole strip, Next-hole check,
 * quick-tap GIR, More detail, and the friendly date label.
 * Nothing here changes stored data or the CSV.
 */
import { clamp, formulaScore, isEntered, LIMITS, showApproachMiss, teePenalty } from "./logic";
import type { Course, HoleDraft, RoundState, TeeObMode } from "./types";

const MINUS = "−";

/** "+3", "E", "−2" (true minus sign). */
export function formatToPar(diff: number): string {
  if (diff === 0) return "E";
  if (diff > 0) return `+${diff}`;
  return `${MINUS}${Math.abs(diff)}`;
}

export interface ToPar {
  diff: number;
  thru: number;
  label: string;
}

/** Score vs par over the entered holes only. thru = number of entered holes. */
export function scoreToPar(state: RoundState, course: Course): ToPar {
  let diff = 0;
  let thru = 0;
  state.draft.forEach((hole, index) => {
    if (!isEntered(hole)) return;
    thru += 1;
    diff += hole.score - (course.pars[index] ?? 4);
  });
  return { diff, thru, label: `${formatToPar(diff)} thru ${thru}` };
}

/** Out (1-9) / In (10-18) totals, each only once all nine holes are entered. */
export function nineTotals(state: RoundState): { out: number | null; inn: number | null } {
  const total = (holes: HoleDraft[]): number | null =>
    holes.every(isEntered) ? holes.reduce((sum, hole) => sum + hole.score, 0) : null;
  return { out: total(state.draft.slice(0, 9)), inn: total(state.draft.slice(9, 18)) };
}

/** Next-hole check: an entered hole whose score is not shots to green + penalties + putts. */
export function nextHoleMismatch(hole: HoleDraft): { score: number; calculated: number } | null {
  if (!isEntered(hole)) return null;
  const calculated = formulaScore(hole);
  if (calculated === hole.score) return null;
  return { score: hole.score, calculated };
}

/** Shots to green for a green in regulation: par − 2, kept inside the stepper limits. */
export function girShots(par: number): number {
  const [min, max] = LIMITS.shotsToGreen;
  return clamp(par - 2, min, max);
}

export type HoleTone = "good" | "bogey" | "double" | "empty";

export function holeTone(hole: HoleDraft, par: number): HoleTone {
  if (!isEntered(hole)) return "empty";
  const diff = hole.score - par;
  if (diff <= 0) return "good";
  if (diff === 1) return "bogey";
  return "double";
}

/** True when the hole has anything entered that lives behind More detail. */
export function hasDetailData(par: number, hole: HoleDraft): boolean {
  return (
    hole.penalties.length > 0 ||
    hole.recovery.length > 0 ||
    hole.chips > 0 ||
    hole.fringePutts > 0 ||
    (hole.approachMiss !== null && showApproachMiss(par, hole))
  );
}

/** More detail is forced open for a hazard or OB tee shot, or when detail data exists. */
export function detailForcedOpen(par: number, hole: HoleDraft): boolean {
  return hole.tee === "H" || hole.tee === "OB" || hasDetailData(par, hole);
}

/** "OB drop +2" / "Re-tee +1", straight from the tee penalty math. */
export function obModeLabel(hole: HoleDraft, mode: TeeObMode): string {
  const strokes = teePenalty({ ...hole, tee: "OB", teeObMode: mode }).strokes;
  return `${mode === "OB-drop" ? "OB drop" : "Re-tee"} +${strokes}`;
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12-14" -> "Mon, Dec 14, 2026" as a local date. Anything invalid comes back unchanged. */
export function friendlyDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  date.setFullYear(year); // years 0-99 would otherwise map to 1900-1999
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return value;
  return `${DAYS[date.getDay()]}, ${MONTHS[month - 1]} ${day}, ${year}`;
}
