/**
 * Pure helpers for the round flow UI: top bar, hole strip, Next-hole check,
 * quick-tap GIR, which optional rows show, and the friendly date label.
 * Nothing here changes stored data or the CSV.
 */
import {
  clamp,
  countsAsPlayed,
  formulaScore,
  girState,
  hasScore,
  isEmptyHole,
  isPlayed,
  LIMITS,
  needsAttention,
  needsPutts,
  needsScore,
  roundHasEntries,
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

/** Holes to flag: played with score 0 (needsScore) and not played but with entries (needsAttention). */
export interface HolesToCheck {
  needsScore: number;
  needsAttention: number;
  total: number;
}

export function holesToCheck(state: RoundState): HolesToCheck {
  let score = 0;
  let attention = 0;
  for (const hole of state.draft) {
    if (needsScore(hole)) score += 1;
    else if (needsAttention(hole)) attention += 1;
  }
  return { needsScore: score, needsAttention: attention, total: score + attention };
}

/**
 * The red flag in the top bar and summary. Only score-0 holes: "1 hole needs a score" (as before).
 * Any hole with entries but no shots to green: "1 hole needs checking" / "2 holes need checking"
 * (counting every flagged hole).
 */
export function flagText(check: HolesToCheck): string {
  if (check.needsAttention === 0) return needsScoreText(check.needsScore);
  return check.total === 1 ? "1 hole needs checking" : `${check.total} holes need checking`;
}

/** Summary note: "1 hole needs checking. It isn't in your total until you fix it." */
export function flagNote(check: HolesToCheck): string {
  return check.total === 1
    ? `${flagText(check)}. It isn't in your total until you fix it.`
    : `${flagText(check)}. They aren't in your total until you fix them.`;
}

export interface NineStatus {
  /** Played holes with a score (see hasScore). */
  played: number;
  /** Sum of those holes' scores. */
  total: number;
  complete: boolean;
}

export function nineStatus(holes: HoleDraft[]): NineStatus {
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
 * "Out 43" / "In 38" once all nine are played and scored; part way "Front 9: 4 of 9 done" /
 * "Back 9: 2 of 9 done" (a flagged hole keeps it there until fixed); nothing before the first
 * scored hole of that nine.
 */
export function nineLabels(state: RoundState): string[] {
  const label = (total: string, partial: string, nine: NineStatus): string | null => {
    if (nine.played === 0) return null;
    return nine.complete ? `${total} ${nine.total}` : `${partial}: ${nine.played} of 9 done`;
  };
  return [
    label("Out", "Front 9", nineStatus(state.draft.slice(0, 9))),
    label("In", "Back 9", nineStatus(state.draft.slice(9, 18))),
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

/** Where a move off the current hole goes: a hole index, Finish, or the Round summary button. */
export type LeaveTarget = number | "finish" | "summary";

/**
 * Why the leave-hole check stops the golfer.
 * - "attention": entries but no shots to green, or a played hole with no putts and no score set
 *   by hand (see needsAttention). Checked first.
 *   Choices: Clear this hole / Keep it, plus Use calculated score only when that is above 0
 *   and differs from the score, plus "I holed out" on a no-putts hole.
 * - "mismatch": score is not shots + penalties + putts (includes a played hole at score 0).
 *   Choices: Use calculated score / Keep.
 */
export type LeaveCheck =
  | { kind: "mismatch"; score: number; calculated: number }
  | { kind: "attention"; hole: number; score: number; calculated: number };

/**
 * Should leaving the current hole for `to` (Next, Previous, a strip cell, Finish or Round
 * summary) stop on the check panel first? Staying on the same hole never does.
 */
export function shouldCheckBeforeLeaving(state: RoundState, to: LeaveTarget): LeaveCheck | null {
  if (to === state.current) return null;
  const hole = state.draft[state.current];
  if (!hole) return null;
  if (needsAttention(hole)) {
    return { kind: "attention", hole: state.current + 1, score: hole.score, calculated: formulaScore(hole) };
  }
  const mismatch = nextHoleMismatch(hole);
  return mismatch ? { kind: "mismatch", ...mismatch } : null;
}

/** Offer "Use calculated score" on the attention panel only when it is a real, different score. */
export function offerCalculated(check: LeaveCheck): boolean {
  return check.calculated > 0 && check.calculated !== check.score;
}

/**
 * "Hole 1 has a score of 2 but no shots to green." (or "...has entries..." when the score is 0).
 * No putts yet: "Hole 1 has 2 shots but no putts yet. Add putts, or type the score yourself if you holed out."
 */
export function attentionMessage(holeNumber: number, hole: HoleDraft): string {
  if (needsPutts(hole)) {
    const shots = `${hole.shotsToGreen} ${hole.shotsToGreen === 1 ? "shot" : "shots"}`;
    return `Hole ${holeNumber} has ${shots} but no putts yet. Add putts, or type the score yourself if you holed out.`;
  }
  return hole.score > 0
    ? `Hole ${holeNumber} has a score of ${hole.score} but no shots to green.`
    : `Hole ${holeNumber} has entries but no shots to green.`;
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

/** Strip colour. A needsAttention hole stays "empty" (neutral); the strip adds its "!" mark. */
export type HoleTone = "good" | "bogey" | "double" | "needs" | "empty";

export function holeTone(hole: HoleDraft, par: number): HoleTone {
  if (!countsAsPlayed(hole)) return "empty";
  if (needsScore(hole)) return "needs";
  const diff = hole.score - par;
  if (diff <= 0) return "good";
  if (diff === 1) return "bogey";
  return "double";
}

/**
 * Open straight into the saved round when it is today's round (Manila date) and has entries;
 * otherwise open on the start screen, which offers "Resume round" for any saved round.
 */
export function openOnRound(saved: RoundState | null, today: string): boolean {
  return saved !== null && saved.date === today && roundHasEntries(saved);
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

/* ---------- B3: leave-check panel buttons stay on the hole ---------- */

/** What a leave-check panel button did to the current hole. The panel closes; the golfer stays put. */
export type PanelChoice = "holed-out" | "use-calculated" | "keep" | "clear-hole";

/** The panel buttons' data-action values (stable: test scripts click them). */
export const PANEL_ACTIONS: Record<string, PanelChoice> = {
  "panel-holed-out": "holed-out",
  "panel-use-calculated": "use-calculated",
  "panel-keep": "keep",
  "panel-clear-hole": "clear-hole",
};

/** The panel choice behind a data-action, or null for any other action. */
export function panelChoice(action: string): PanelChoice | null {
  return Object.prototype.hasOwnProperty.call(PANEL_ACTIONS, action) ? PANEL_ACTIONS[action] : null;
}

/** The short, non-tappable note that briefly takes the closed panel's place. */
export function panelDoneText(choice: PanelChoice): string {
  switch (choice) {
    case "holed-out":
      return "Score saved";
    case "use-calculated":
      return "Calculated score used";
    case "keep":
      return "Kept";
    case "clear-hole":
      return "Hole cleared";
  }
}

/** How long (ms) that note holds the panel's spot, so a stray 2nd/3rd tap lands on it. */
export const PANEL_DONE_MS = 600;

/**
 * Holes the golfer chose "Keep it" / "Keep N" for, by hole index, each with a snapshot of the
 * hole's data at that moment. Memory only, never saved. The choice holds while the hole is
 * unchanged; any edit (or undo) to the hole brings the leave check back.
 */
export type KeptHoles = Readonly<Record<number, string>>;

/**
 * A stable text form of a hole's data (key order doesn't matter). Contact tags are left out:
 * they never change the score, so tagging a shot doesn't bring a kept hole's check back.
 */
export function holeSnapshot(hole: HoleDraft): string {
  const { contact: _contact, ...scored } = hole;
  const canon = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(canon);
    if (value && typeof value === "object") {
      const out: Record<string, unknown> = {};
      for (const key of Object.keys(value).sort()) out[key] = canon((value as Record<string, unknown>)[key]);
      return out;
    }
    return value;
  };
  return JSON.stringify(canon(scored));
}

export function keepHole(kept: KeptHoles, index: number, hole: HoleDraft): KeptHoles {
  return { ...kept, [index]: holeSnapshot(hole) };
}

export function isKept(kept: KeptHoles, index: number, hole: HoleDraft | undefined): boolean {
  return hole !== undefined && kept[index] !== undefined && kept[index] === holeSnapshot(hole);
}

/** The leave check, unless the golfer already chose to keep this hole as it is. */
export function leaveCheck(state: RoundState, to: LeaveTarget, kept: KeptHoles): LeaveCheck | null {
  const check = shouldCheckBeforeLeaving(state, to);
  if (!check || isKept(kept, state.current, state.draft[state.current])) return null;
  return check;
}

/* ---------- Hole order: any starting hole (hole 10, hole 4, shotgun starts) ---------- */

/**
 * Holes other than the current one with nothing entered yet (see isEmptyHole). Derived from the
 * round only: the starting hole is never stored. A hole with entries that still needs checking
 * counts as entered (the summary flags it).
 */
export function holesLeft(state: RoundState): number {
  return state.draft.filter((hole, index) => index !== state.current && isEmptyHole(hole)).length;
}

/**
 * Where Next goes: the following hole; from hole 18 round to hole 1 while any other hole is still
 * empty (a round started on hole 10 or 4). Null when there is nowhere sensible to go (hole 18 with
 * every other hole entered: Finish round is the way on). One step per tap, so skipped holes can
 * never loop.
 */
export function nextHole(state: RoundState): number | null {
  if (state.current < 17) return state.current + 1;
  return holesLeft(state) > 0 ? 0 : null;
}

/** Where Previous goes: the hole before; from hole 1 back to hole 18 only once hole 18 has entries. */
export function prevHole(state: RoundState): number | null {
  if (state.current > 0) return state.current - 1;
  const last = state.draft[17];
  return last && !isEmptyHole(last) ? 17 : null;
}

/**
 * The Finish round button. "primary": every other hole is entered and this one is too (or this is
 * hole 18, as before), wherever the round started. "secondary": hole 18 while other holes are
 * still empty (Next goes on to hole 1, but a short round can still finish here). Null: not shown.
 */
export function finishButton(state: RoundState): "primary" | "secondary" | null {
  const hole = state.draft[state.current];
  const onLast = state.current === 17;
  if (holesLeft(state) === 0 && (onLast || (hole !== undefined && !isEmptyHole(hole)))) return "primary";
  return onLast ? "secondary" : null;
}

/**
 * Confirmation before finishing an unfinished round. Counts every hole with nothing entered,
 * including the current one, using the same entered rule as Finish (isEmptyHole).
 */
export function earlyFinishMessage(state: RoundState): string | null {
  const left = state.draft.filter(isEmptyHole).length;
  if (left === 0) return null;
  return `${left} ${left === 1 ? "hole" : "holes"} left. Finish anyway?`;
}

/** Next / Previous button text and accessible name. A wrap names the hole it goes to. */
export function navLabels(state: RoundState): {
  prev: { text: string; aria: string; to: number | null };
  next: { text: string; aria: string; to: number | null };
} {
  const prevTo = prevHole(state);
  const nextTo = nextHole(state);
  const prevWraps = prevTo !== null && prevTo > state.current;
  const nextWraps = nextTo !== null && nextTo < state.current;
  return {
    prev: {
      to: prevTo,
      text: prevWraps ? `\u2039 Hole ${prevTo + 1}` : "\u2039 Previous",
      aria: prevWraps ? `Previous hole: hole ${prevTo + 1}` : "Previous hole",
    },
    next: {
      to: nextTo,
      text: nextWraps ? `Next: Hole ${nextTo + 1} \u203a` : "Next hole \u203a",
      aria: nextWraps ? `Next hole: hole ${nextTo + 1}` : "Next hole",
    },
  };
}
