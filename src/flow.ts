/**
 * Pure helpers for the round flow UI: top bar, hole strip, Next-hole check,
 * quick-tap GIR, More detail, and the friendly date label.
 * Nothing here changes stored data or the CSV.
 */
import {
  clamp,
  formulaScore,
  girState,
  hasScore,
  isPlayed,
  LIMITS,
  needsScore,
  showApproachMiss,
  teePenalty,
  totalPenalties,
} from "./logic";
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
  /** Played holes still at score 0. Not in diff or thru, but flagged. */
  needsScore: number;
  label: string;
}

/** Score vs par over played holes that have a score (see hasScore). thru = number of those holes. */
export function scoreToPar(state: RoundState, course: Course): ToPar {
  let diff = 0;
  let thru = 0;
  let missing = 0;
  state.draft.forEach((hole, index) => {
    if (needsScore(hole)) missing += 1;
    if (!hasScore(hole)) return;
    thru += 1;
    diff += hole.score - (course.pars[index] ?? 4);
  });
  return { diff, thru, needsScore: missing, label: `${formatToPar(diff)} thru ${thru}` };
}

/** "1 hole needs a score" / "2 holes need a score". */
export function needsScoreText(count: number): string {
  return count === 1 ? "1 hole needs a score" : `${count} holes need a score`;
}

/** Summary note: "1 hole needs a score. It isn't in your total until you fix it." */
export function needsScoreNote(count: number): string {
  return count === 1
    ? `${needsScoreText(count)}. It isn't in your total until you fix it.`
    : `${needsScoreText(count)}. They aren't in your total until you fix them.`;
}

export interface NineStatus {
  /** Played holes with a score (see hasScore). */
  played: number;
  /** Sum of those holes' scores. */
  total: number;
  complete: boolean;
}

function nineStatus(holes: HoleDraft[]): NineStatus {
  const scored = holes.filter(hasScore);
  return {
    played: scored.length,
    total: scored.reduce((sum, hole) => sum + hole.score, 0),
    complete: scored.length === holes.length,
  };
}

/** Out (1-9) / In (10-18) totals, each only once all nine holes are played and scored. */
export function nineTotals(state: RoundState): { out: number | null; inn: number | null } {
  const out = nineStatus(state.draft.slice(0, 9));
  const inn = nineStatus(state.draft.slice(9, 18));
  return { out: out.complete ? out.total : null, inn: inn.complete ? inn.total : null };
}

/**
 * The Out / In text shared by the top bar and the summary:
 * "Out 43" once all nine are played and scored, "Out — (4 of 9)" part way (a score-0 hole
 * keeps it there until fixed), nothing before the first scored hole.
 */
export function nineLabels(state: RoundState): string[] {
  const label = (name: string, nine: NineStatus): string | null => {
    if (nine.played === 0) return null;
    return nine.complete ? `${name} ${nine.total}` : `${name} — (${nine.played} of 9)`;
  };
  return [
    label("Out", nineStatus(state.draft.slice(0, 9))),
    label("In", nineStatus(state.draft.slice(9, 18))),
  ].filter((text): text is string => text !== null);
}

/**
 * Leave-hole check: the score is not shots to green + penalties + putts.
 * An auto score always matches, so this only fires for a score changed by hand,
 * including a played hole lowered to 0.
 */
export function nextHoleMismatch(hole: HoleDraft): { score: number; calculated: number } | null {
  const calculated = formulaScore(hole);
  if (calculated === hole.score) return null;
  return { score: hole.score, calculated };
}

/**
 * Should leaving hole `from` for `to` (Next, Previous, a strip cell, or Finish = "finish")
 * stop on the check panel first? Staying on the same hole never does.
 */
export function shouldCheckBeforeLeaving(
  state: RoundState,
  to: number | "finish",
): { score: number; calculated: number } | null {
  if (to === state.current) return null;
  const hole = state.draft[state.current];
  return hole ? nextHoleMismatch(hole) : null;
}

/** "1 shot + 1 penalty + 2 putts = 4", singular and plural done right. */
export function scoreEquation(hole: HoleDraft): string {
  const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
  const penalties = totalPenalties(hole);
  return `${count(hole.shotsToGreen, "shot", "shots")} + ${count(penalties, "penalty", "penalties")} + ${count(
    hole.putts,
    "putt",
    "putts",
  )} = ${formulaScore(hole)}`;
}

/** The Green-in-regulation button is lit only on a played hole that really is a GIR (girState "hit"). */
export function girButtonOn(par: number, hole: HoleDraft): boolean {
  return isPlayed(hole) && girState(par, hole) === "hit";
}

/** Shots to green for a green in regulation: par − 2, kept inside the stepper limits. */
export function girShots(par: number): number {
  const [min, max] = LIMITS.shotsToGreen;
  return clamp(par - 2, min, max);
}

export type HoleTone = "good" | "bogey" | "double" | "needs" | "empty";

export function holeTone(hole: HoleDraft, par: number): HoleTone {
  if (!isPlayed(hole)) return "empty";
  if (needsScore(hole)) return "needs";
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
