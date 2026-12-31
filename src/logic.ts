import { contactCsv, fitContact, parseContact } from "./contact";
import { courseById } from "./courses";
import type {
  ApproachMiss,
  CountField,
  Course,
  HoleDraft,
  OtherPenalty,
  OtherShot,
  PenaltyKind,
  RecoveryShot,
  RoundState,
  TeeObMode,
  TeeShot,
} from "./types";

export const CSV_HEADER =
  "date,course,tees,yards,hole,par,score,putts,shots_to_green,penalties,tee_shot,chips,fringe_putts,penalty_details,recovery,approach_miss,contact";

export const REHIT_HINT =
  "Re-teeing or re-hitting is +1 because that extra swing is already in Full swings.";

export const LIMITS: Record<CountField | "score", readonly [number, number]> = {
  swings: [0, 15],
  /** swings + chips + fringe putts at their maximums. */
  shotsToGreen: [0, 29],
  chips: [0, 8],
  fringePutts: [0, 6],
  putts: [0, 8],
  score: [0, 80],
};

export const PENALTY_STROKES: Record<PenaltyKind, number> = {
  hazard: 1,
  unplayable: 1,
  "OB-drop": 2,
  "OB-retee": 1,
  "lost-drop": 2,
  "lost-rehit": 1,
};

export const PENALTY_OPTIONS: { kind: PenaltyKind; label: string }[] = [
  { kind: "hazard", label: "Hazard (+1)" },
  { kind: "unplayable", label: "Unplayable (+1)" },
  { kind: "OB-drop", label: "OB drop (+2)" },
  { kind: "OB-retee", label: "OB re-hit (+1)" },
  { kind: "lost-drop", label: "Lost drop (+2)" },
  { kind: "lost-rehit", label: "Lost re-hit (+1)" },
];

export const RECOVERY_ORDER: RecoveryShot[] = ["2nd", "3rd", "4th+"];

export const APPROACH_OPTIONS: ApproachMiss[] = ["short", "long", "left", "right"];

const TEE_SHOTS = new Set<TeeShot>(["F", "L", "R", "B", "H", "OB", "-"]);
const OTHER_SHOTS = new Set<OtherShot>(["2nd", "3rd+"]);
const APPROACHES = new Set<ApproachMiss>(APPROACH_OPTIONS);

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Today's date in the Philippines (Asia/Manila, UTC+8, no daylight saving), whatever zone the
 * phone or PC is set to.
 */
export function todayManila(now = new Date()): string {
  const manila = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  const year = manila.getUTCFullYear();
  const month = String(manila.getUTCMonth() + 1).padStart(2, "0");
  const day = String(manila.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function todayLocal(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function emptyHole(): HoleDraft {
  return {
    tee: null,
    teeObMode: "OB-drop",
    penalties: [],
    recovery: [],
    swings: 0,
    swingsSet: false,
    shotsToGreen: 0,
    approachMiss: null,
    chips: 0,
    fringePutts: 0,
    putts: 0,
    score: 0,
    scoreManual: false,
  };
}

/** A fresh round. Pass a built-in id (default Pinewoods) or a course snapshot. */
export function emptyRound(date: string, course: string | Course = courseById("").id): RoundState {
  const snapshot = typeof course === "string" ? courseById(course) : course;
  return {
    courseId: typeof course === "string" ? snapshot.id : course.id,
    course: { ...snapshot, pars: snapshot.pars.slice() },
    date,
    draft: Array.from({ length: 18 }, () => emptyHole()),
    current: 0,
  };
}

export function teePenalty(hole: HoleDraft): { strokes: number; token: string | null } {
  if (hole.tee === "H") return { strokes: 1, token: "tee:hazard" };
  if (hole.tee === "OB") {
    if (hole.teeObMode === "OB-retee") return { strokes: 1, token: "tee:OB-retee" };
    return { strokes: 2, token: "tee:OB-drop" };
  }
  return { strokes: 0, token: null };
}

export function teePenaltyLabel(hole: HoleDraft): string {
  const tee = teePenalty(hole);
  if (tee.token === "tee:hazard") return "Tee shot penalty: +1 (Hazard)";
  if (tee.token === "tee:OB-drop") return "Tee shot penalty: +2 (OB drop)";
  if (tee.token === "tee:OB-retee") return "Tee shot penalty: +1 (OB re-tee)";
  return "Tee shot penalty: 0";
}

export function otherPenaltyStrokes(hole: HoleDraft): number {
  return hole.penalties.reduce((sum, penalty) => sum + PENALTY_STROKES[penalty.kind], 0);
}

export function totalPenalties(hole: HoleDraft): number {
  return teePenalty(hole).strokes + otherPenaltyStrokes(hole);
}

export function formulaScore(hole: HoleDraft): number {
  return hole.shotsToGreen + totalPenalties(hole) + hole.putts;
}

/** A played hole with no putts: it was holed out from off the green, or putts are still to come. */
function noPutts(hole: HoleDraft): boolean {
  return isPlayed(hole) && hole.putts === 0;
}

/**
 * A score Drey set himself that equals the formula. Only possible on a played hole with 0 putts
 * (see holedOut): that is how a hole-out is confirmed.
 */
function isConfirmedHoleOut(hole: HoleDraft): boolean {
  return hole.scoreManual && hole.score === formulaScore(hole) && noPutts(hole);
}

/**
 * Keep the score in step with the formula after an edit (`prev` is the hole before the edit).
 * An automatic score always follows the formula. A manual score that differs is kept (the
 * mismatch check flags it). A manual score equal to the formula stays manual only on a played
 * 0-putt hole (a confirmed hole-out, see holedOut); a confirmed hole-out keeps following the
 * formula on later edits.
 */
function syncScore(hole: HoleDraft, prev: HoleDraft): HoleDraft {
  const expected = formulaScore(hole);
  if (!hole.scoreManual || hole.score === expected || isConfirmedHoleOut(prev)) {
    return { ...hole, score: expected, scoreManual: hole.scoreManual && noPutts(hole) };
  }
  return hole;
}

/**
 * The one "played" rule used by the top bar, Out/In, the hole strip, the summary,
 * Tiger 5 and the leave-hole check. (The CSV always exports all 18 rows; the only CSV effect is
 * that a needsAttention() hole exports a blank score, see buildCsv.)
 *
 * A hole is PLAYED when at least one shot to the green is recorded (shotsToGreen >= 1):
 * every hole needs a stroke to reach the green or hole out.
 *
 * A played hole whose score is 0 still counts as played; it is flagged by needsScore() and kept
 * out of score totals, vs par, Out/In and "thru" (see hasScore()).
 *
 * A hole that is NOT played but has something entered (a score, putts, a penalty, a tee choice...)
 * is flagged by needsAttention(), so it is never dropped without a warning. So is a played hole
 * with 0 putts and no score typed by hand (see needsPutts).
 *
 * isPlayed() is only the raw "has a shot to the green" test. Every count, total and stat uses
 * countsAsPlayed() (played and not flagged by needsAttention).
 */
export function isPlayed(hole: HoleDraft): boolean {
  return hole.shotsToGreen >= 1;
}

/**
 * "No putts yet": a played hole (shotsToGreen >= 1) with 0 putts whose score was NOT set by hand
 * (scoreManual false). Example: tap only Fairway on a fresh par 4 -> 2 swings, 0 putts, score 2.
 * That is not a clean eagle: the hole needs putts, or a score Drey sets himself (he holed out).
 * Adding putts or setting the score (stepScore, holedOut, or Use calculated score) clears it.
 * Part of needsAttention(); see there for how flagged holes are treated.
 */
export function needsPutts(hole: HoleDraft): boolean {
  return noPutts(hole) && !hole.scoreManual;
}

/**
 * "Needs attention" (shown as "needs checking"), one of two cases:
 * 1. A hole that is NOT played (shotsToGreen 0) but has a score above 0 or any other entry:
 *    putts, chips, fringe putts, a penalty, a punch-out, an approach miss, or a tee choice.
 *    (teeObMode is not an entry: it is only read when tee === "OB".)
 *    Example: 2 shots + 2 putts, then shots lowered back to 0 -> score 2, no shots to green.
 * 2. A played hole with no putts and no score set by hand (see needsPutts).
 *
 * Derived only, never stored. Like needsScore() it is flagged in the top bar, the summary and
 * the hole strip, and stops the golfer on the leave-hole check. It stays out of every total,
 * vs par, Out/In and "thru" until fixed. The CSV still exports every hole, but a needsAttention
 * hole exports a BLANK score field (every other column unchanged), see buildCsv.
 */
export function needsAttention(hole: HoleDraft): boolean {
  if (isPlayed(hole)) return needsPutts(hole);
  return (
    hole.score > 0 ||
    hole.putts > 0 ||
    hole.chips > 0 ||
    hole.fringePutts > 0 ||
    hole.penalties.length > 0 ||
    hole.recovery.length > 0 ||
    hole.approachMiss !== null ||
    hole.tee !== null
  );
}

/** "Clear this hole": back to the empty defaults (same as a hole never touched). */
export function clearHole(): HoleDraft {
  return emptyHole();
}

/**
 * The rule every count uses (top bar, thru, vs par, Out/In, strip colour, summary stats,
 * up-and-downs): a played hole that needsAttention() does not flag.
 */
export function countsAsPlayed(hole: HoleDraft): boolean {
  return isPlayed(hole) && !needsAttention(hole);
}

/** A played hole with no score yet (score lowered to 0). Flagged everywhere, never added to totals. */
export function needsScore(hole: HoleDraft): boolean {
  return countsAsPlayed(hole) && hole.score <= 0;
}

/** A counted hole with a real score (>= 1): the only holes in score totals, vs par, Out/In and thru. */
export function hasScore(hole: HoleDraft): boolean {
  return countsAsPlayed(hole) && hole.score >= 1;
}

/**
 * Once a hole is a green in regulation for its par, an approach miss no longer applies
 * (it is not exported), so it is cleared back to the empty value (null, as in emptyHole).
 */
export function clearApproachIfGir(par: number, hole: HoleDraft): HoleDraft {
  if (hole.approachMiss === null || girState(par, hole) !== "hit") return hole;
  return { ...hole, approachMiss: null };
}

/** GIR needs a real shot or penalty. A blank hole is not a green in regulation. */
export function girState(par: number, hole: HoleDraft): "hit" | "miss" | "unknown" {
  if (hole.shotsToGreen <= 0 && totalPenalties(hole) <= 0) return "unknown";
  return hole.shotsToGreen + totalPenalties(hole) <= par - 2 ? "hit" : "miss";
}

export function showApproachMiss(par: number, hole: HoleDraft): boolean {
  return hole.shotsToGreen > 0 && hole.shotsToGreen + totalPenalties(hole) > par - 2;
}

export function shortGameShots(hole: HoleDraft): number {
  return hole.chips + hole.fringePutts;
}

export function hasRehit(hole: HoleDraft): boolean {
  if (hole.tee === "OB" && hole.teeObMode === "OB-retee") return true;
  return hole.penalties.some((penalty) => penalty.kind === "OB-retee" || penalty.kind === "lost-rehit");
}

export function showSmartHint(hole: HoleDraft): boolean {
  if (!hole.scoreManual) return false;
  if (Math.abs(hole.score - formulaScore(hole)) !== 1) return false;
  return hasRehit(hole);
}

export function mismatchMessage(hole: HoleDraft): string | null {
  const expected = formulaScore(hole);
  if (hole.score === expected) return null;
  return `Score is ${hole.score}, but shots to green + penalties + putts = ${expected}.`;
}

/**
 * teeObMode is left alone when the tee changes, so going back to OB brings back the last
 * OB choice (drop or re-tee). It is only read when tee === "OB" (teePenalty, penaltyDetails,
 * hasRehit), so a remembered mode on a non-OB hole never changes the score or the CSV.
 */
export function setTee(hole: HoleDraft, tee: TeeShot): HoleDraft {
  return syncScore({ ...hole, tee }, hole);
}

export function setTeeObMode(hole: HoleDraft, mode: TeeObMode): HoleDraft {
  return syncScore({ ...hole, teeObMode: mode }, hole);
}

export function addPenalty(hole: HoleDraft): HoleDraft {
  const penalties = [...hole.penalties, { shot: "2nd" as const, kind: "hazard" as const }];
  return syncScore({ ...hole, penalties }, hole);
}

export function setPenaltyShot(hole: HoleDraft, index: number, shot: OtherShot): HoleDraft {
  if (!hole.penalties[index]) return hole;
  const penalties = hole.penalties.map((penalty, i) => (i === index ? { ...penalty, shot } : penalty));
  return syncScore({ ...hole, penalties }, hole);
}

export function setPenaltyKind(hole: HoleDraft, index: number, kind: PenaltyKind): HoleDraft {
  if (!hole.penalties[index]) return hole;
  const penalties = hole.penalties.map((penalty, i) => (i === index ? { ...penalty, kind } : penalty));
  return syncScore({ ...hole, penalties }, hole);
}

export function removePenalty(hole: HoleDraft, index: number): HoleDraft {
  if (!hole.penalties[index]) return hole;
  return syncScore({ ...hole, penalties: hole.penalties.filter((_, i) => i !== index) }, hole);
}

export function toggleRecovery(hole: HoleDraft, shot: "None" | RecoveryShot): HoleDraft {
  if (shot === "None") return { ...hole, recovery: [] };
  const next = hole.recovery.includes(shot)
    ? hole.recovery.filter((token) => token !== shot)
    : [...hole.recovery, shot];
  return { ...hole, recovery: RECOVERY_ORDER.filter((token) => next.includes(token)) };
}

export function toggleApproach(hole: HoleDraft, miss: ApproachMiss): HoleDraft {
  return { ...hole, approachMiss: hole.approachMiss === miss ? null : miss };
}

/** Rule A: shots to green = swings + chips + fringe putts (penalty strokes not included). */
export function shotsToGreenOf(hole: Pick<HoleDraft, "swings" | "chips" | "fringePutts">): number {
  const [min, max] = LIMITS.shotsToGreen;
  return clamp(hole.swings + hole.chips + hole.fringePutts, min, max);
}

/** Recompute the stored shots to green from its parts. Called whenever swings, chips or fringe putts change. */
function syncShots(hole: HoleDraft): HoleDraft {
  return { ...hole, shotsToGreen: shotsToGreenOf(hole) };
}

export function setCount(hole: HoleDraft, field: CountField, value: number): HoleDraft {
  const [min, max] = LIMITS[field];
  const n = clamp(Math.round(value), min, max);
  if (field === "putts") return syncScore({ ...hole, putts: n }, hole);
  if (field === "shotsToGreen") {
    // Older entry point: set swings so that shots to green comes out at n.
    const [smin, smax] = LIMITS.swings;
    const swings = clamp(n - hole.chips - hole.fringePutts, smin, smax);
    return syncScore(syncShots({ ...hole, swings, swingsSet: true }), hole);
  }
  if (field === "swings") return syncScore(syncShots({ ...hole, swings: n, swingsSet: true }), hole);
  return syncScore(syncShots({ ...hole, [field]: n }), hole);
}

/** The swings stepper's starting value: par − 2 (never below 0). */
export function startingSwings(par: number): number {
  const [min, max] = LIMITS.swings;
  return clamp(par - 2, min, max);
}

/** What the swings stepper shows: the real count, or par − 2 greyed on a fresh hole. */
export function shownSwings(par: number, hole: HoleDraft): number {
  return hole.swingsSet ? hole.swings : startingSwings(par);
}

/**
 * First interaction on a fresh hole (tee shot, swings +/− or GIR): swings start at par − 2.
 * After that swings only change when Drey taps them. Nothing else ever moves swings:
 * not a re-tee, not a penalty (Drey taps what he actually hit).
 */
export function startSwings(par: number, hole: HoleDraft): HoleDraft {
  if (hole.swingsSet) return hole;
  return syncScore(syncShots({ ...hole, swings: startingSwings(par), swingsSet: true }), hole);
}

/** Tee shot tap: start swings at par − 2 on a fresh hole, then set the tee (penalties follow as before). */
export function tapTee(par: number, hole: HoleDraft, tee: TeeShot): HoleDraft {
  return setTee(startSwings(par, hole), tee);
}

/** Swings +/−: on a fresh hole start from par − 2, then apply the step. */
export function stepSwings(par: number, hole: HoleDraft, delta: number): HoleDraft {
  const started = startSwings(par, hole);
  return setCount(started, "swings", started.swings + delta);
}

/**
 * Swings for a green in regulation (Tiger's rule, same as girState): shots to green + penalties
 * = par − 2, so swings = par − 2 − penalties − chips − fringe putts.
 * No penalty: unchanged (never below 1). With a penalty: null when no GIR is possible
 * (target below 1); the quick button is hidden then.
 */
export function girSwings(par: number, hole: HoleDraft): number | null {
  const [, max] = LIMITS.swings;
  const penalties = totalPenalties(hole);
  const target = par - 2 - penalties - hole.chips - hole.fringePutts;
  if (penalties > 0 && target < 1) return null;
  return clamp(target, 1, max);
}

/** "On in regulation" quick tap. Does nothing when no GIR is possible on the hole. */
export function tapGir(par: number, hole: HoleDraft): HoleDraft {
  const swings = girSwings(par, hole);
  if (swings === null) return hole;
  return setCount(startSwings(par, hole), "swings", swings);
}

export function stepCount(hole: HoleDraft, field: CountField, delta: number): HoleDraft {
  return setCount(hole, field, hole[field] + delta);
}

/** True when nothing at all is entered on the hole (the remembered OB mode does not count). */
export function isEmptyHole(hole: HoleDraft): boolean {
  return !isPlayed(hole) && !needsAttention(hole) && hole.score === 0 && hole.swings === 0;
}

/** A round with anything entered on any hole. */
export function roundHasEntries(state: RoundState): boolean {
  return state.draft.some((hole) => !isEmptyHole(hole));
}

/** Score +/-: a manual score. On a played 0-putt hole any score set this way counts as typed (see needsPutts). */
export function stepScore(hole: HoleDraft, delta: number): HoleDraft {
  const [min, max] = LIMITS.score;
  const score = clamp(hole.score + delta, min, max);
  return { ...hole, score, scoreManual: score !== formulaScore(hole) || noPutts(hole) };
}

/** Use calculated score. On a played 0-putt hole this is Drey choosing that score, so it stays set by hand. */
export function useCalculatedScore(hole: HoleDraft): HoleDraft {
  return { ...hole, score: formulaScore(hole), scoreManual: noPutts(hole) };
}

/** "I holed out": keep the calculated score of a played 0-putt hole as Drey's own (clears needsPutts). */
export function holedOut(hole: HoleDraft): HoleDraft {
  if (!noPutts(hole)) return hole;
  return { ...hole, score: formulaScore(hole), scoreManual: true };
}

export function penaltyDetails(hole: HoleDraft): string {
  if (totalPenalties(hole) <= 0) return "";
  const parts: string[] = [];
  const tee = teePenalty(hole);
  if (tee.token) parts.push(tee.token);
  for (const penalty of hole.penalties) parts.push(`${penalty.shot}:${penalty.kind}`);
  return parts.join(";");
}

export function recoveryCsv(hole: HoleDraft): string {
  if (hole.recovery.length === 0) return "0";
  return RECOVERY_ORDER.filter((token) => hole.recovery.includes(token)).join(";");
}

export function approachMissCsv(par: number, hole: HoleDraft): string {
  if (!showApproachMiss(par, hole) || !hole.approachMiss) return "";
  return hole.approachMiss;
}

/**
 * The one CSV builder: Copy round and the #csv-preview box both use it.
 * A needsAttention() hole (entries but no shots to green) exports a blank score; every other
 * column, every played hole (score 0 included) and every fully empty hole export as stored.
 * Columns 1-16 are exactly the pre-v6 export; v6 only appends the "contact" column.
 */
export function buildCsv(state: RoundState, course: Course): string {
  const rows = state.draft.map((hole, index) => {
    const par = course.pars[index];
    return [
      state.date,
      course.csvName,
      course.tees,
      course.yards === null ? "" : String(course.yards),
      String(index + 1),
      String(par),
      needsAttention(hole) ? "" : String(hole.score),
      String(hole.putts),
      String(hole.shotsToGreen),
      String(totalPenalties(hole)),
      hole.tee ?? "",
      String(hole.chips),
      String(hole.fringePutts),
      penaltyDetails(hole),
      recoveryCsv(hole),
      approachMissCsv(par, hole),
      // 17th column, always last. Unplayed/empty holes: blank. See contactCsv for the rest.
      isPlayed(hole) ? contactCsv(hole) : "",
    ].join(",");
  });
  return `${CSV_HEADER}\n${rows.join("\n")}\n`;
}

export interface Summary {
  /** Counted holes (see countsAsPlayed). */
  holesEntered: number;
  /** Played holes that still have score 0 (see needsScore). They are not in the totals. */
  needsScore: number;
  /** Played holes with a score (see hasScore): the holes in score, parPlayed, vsPar, out, inn. */
  holesScored: number;
  score: number;
  parPlayed: number;
  vsPar: number;
  out: number;
  inn: number;
  fairwaysHit: number;
  fairwaysPossible: number;
  girHit: number;
  girPossible: number;
  putts: number;
  threePutts: number;
  chips: number;
  fringePutts: number;
  twoChipHoles: number;
  /** Up-and-downs made (X in "X/Y"). See summarize. */
  upAndDowns: number;
  /** Up-and-down attempts (Y in "X/Y"). */
  upAndDownAttempts: number;
  punchOuts: number;
  punchAfterTee: number;
  punchAfterSecond: number;
  penaltyStrokes: number;
  teePenaltyStrokes: number;
  otherPenaltyStrokes: number;
  doubles: number;
  bogeysOnPar5: number;
}

export function summarize(state: RoundState, course: Course): Summary {
  const summary: Summary = {
    holesEntered: 0,
    needsScore: 0,
    holesScored: 0,
    score: 0,
    parPlayed: 0,
    vsPar: 0,
    out: 0,
    inn: 0,
    fairwaysHit: 0,
    fairwaysPossible: 0,
    girHit: 0,
    girPossible: 0,
    putts: 0,
    threePutts: 0,
    chips: 0,
    fringePutts: 0,
    twoChipHoles: 0,
    upAndDowns: 0,
    upAndDownAttempts: 0,
    punchOuts: 0,
    punchAfterTee: 0,
    punchAfterSecond: 0,
    penaltyStrokes: 0,
    teePenaltyStrokes: 0,
    otherPenaltyStrokes: 0,
    doubles: 0,
    bogeysOnPar5: 0,
  };

  // Every stat counts countsAsPlayed() holes only; half-filled and flagged holes stay out.
  state.draft.forEach((hole, index) => {
    if (!countsAsPlayed(hole)) return;
    const par = course.pars[index] ?? 4;
    if (hasScore(hole)) {
      summary.holesScored += 1;
      summary.score += hole.score;
      summary.parPlayed += par;
      if (index < 9) summary.out += hole.score;
      else summary.inn += hole.score;
    }

    const tee = teePenalty(hole);
    const other = otherPenaltyStrokes(hole);
    summary.teePenaltyStrokes += tee.strokes;
    summary.otherPenaltyStrokes += other;
    summary.penaltyStrokes += tee.strokes + other;

    for (const token of hole.recovery) {
      summary.punchOuts += 1;
      if (token === "2nd") summary.punchAfterTee += 1;
      else summary.punchAfterSecond += 1;
    }

    if (needsScore(hole)) summary.needsScore += 1;
    summary.holesEntered += 1;
    summary.putts += hole.putts;
    summary.chips += hole.chips;
    summary.fringePutts += hole.fringePutts;
    if (hole.putts >= 3) summary.threePutts += 1;
    if (hole.score - par >= 2) summary.doubles += 1;
    if (par === 5 && hole.score >= 6) summary.bogeysOnPar5 += 1;

    if (par === 4 || par === 5) {
      summary.fairwaysPossible += 1;
      if (hole.tee === "F") summary.fairwaysHit += 1;
    }

    const gir = girState(par, hole);
    if (gir !== "unknown") {
      summary.girPossible += 1;
      if (gir === "hit") summary.girHit += 1;
    }

    const shortGame = shortGameShots(hole);
    if (gir === "miss" && shortGame >= 2) summary.twoChipHoles += 1;
    // Up-and-downs (Tiger's rule, v4 round 2), counted holes with a score only (hasScore):
    // chance Y = green missed in regulation (girState "miss") AND chips + fringe putts >= 1;
    // save X = a chance where chips + fringe putts + putts <= 2, whatever the score vs par.
    // A missed green with no chip or fringe putt is not a chance.
    if (hasScore(hole) && gir === "miss" && shortGame >= 1) {
      summary.upAndDownAttempts += 1;
      if (shortGame + hole.putts <= 2) summary.upAndDowns += 1;
    }
  });

  summary.vsPar = summary.score - summary.parPlayed;
  return summary;
}

export function coursePar(course: Course): number {
  return course.pars.reduce((sum, par) => sum + par, 0);
}

function isPenaltyKind(value: unknown): value is PenaltyKind {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(PENALTY_STROKES, value);
}

function parsePenalties(value: unknown): OtherPenalty[] {
  if (!Array.isArray(value)) return [];
  const penalties: OtherPenalty[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const shot = (item as { shot?: unknown }).shot;
    const kind = (item as { kind?: unknown }).kind;
    if (!OTHER_SHOTS.has(shot as OtherShot) || !isPenaltyKind(kind)) continue;
    penalties.push({ shot: shot as OtherShot, kind });
  }
  return penalties;
}

export function normalizeHole(value: unknown): HoleDraft {
  if (!value || typeof value !== "object") return emptyHole();
  const raw = value as Partial<HoleDraft>;
  const tee = TEE_SHOTS.has(raw.tee as TeeShot) ? (raw.tee as TeeShot) : null;
  const teeObMode: TeeObMode = raw.teeObMode === "OB-retee" ? "OB-retee" : "OB-drop";
  const recovery = RECOVERY_ORDER.filter(
    (token) => Array.isArray(raw.recovery) && raw.recovery.includes(token),
  );
  const approachMiss = APPROACHES.has(raw.approachMiss as ApproachMiss)
    ? (raw.approachMiss as ApproachMiss)
    : null;
  const chips = finiteInt(raw.chips, LIMITS.chips);
  const fringePutts = finiteInt(raw.fringePutts, LIMITS.fringePutts);
  const hasStoredShots = typeof raw.shotsToGreen === "number" && Number.isFinite(raw.shotsToGreen);
  const storedShots = finiteInt(raw.shotsToGreen, LIMITS.shotsToGreen);
  let swings: number;
  let swingsSet: boolean;
  let shotsToGreen: number;
  if (typeof raw.swings === "number" && Number.isFinite(raw.swings)) {
    // Saved by v4: swings is stored. Shots to green is stored too (normally swings + chips +
    // fringe putts; a migrated hole that was never edited keeps its old value).
    swings = finiteInt(raw.swings, LIMITS.swings);
    swingsSet = raw.swingsSet === true || swings > 0;
    shotsToGreen = hasStoredShots ? storedShots : shotsToGreenOf({ swings, chips, fringePutts });
  } else {
    // Saved by v1-v3 (no swings): swings = max(0, shotsToGreen − chips − fringePutts). The old
    // stored shots to green stays the source of truth until swings, chips or fringe putts are
    // edited, so the CSV of an old round is byte-identical.
    swings = clamp(storedShots - chips - fringePutts, LIMITS.swings[0], LIMITS.swings[1]);
    swingsSet = storedShots > 0;
    shotsToGreen = storedShots;
  }
  const putts = finiteInt(raw.putts, LIMITS.putts);
  // v1-v3 counted a played 0-putt hole as scored. Keep it that way (same CSV after the update):
  // it comes in as a score set by hand, so needsPutts() does not flag it.
  const legacyHoleOut = !(typeof raw.swings === "number") && shotsToGreen > 0 && putts === 0;
  const base: HoleDraft = {
    tee,
    teeObMode,
    penalties: parsePenalties(raw.penalties),
    recovery,
    swings,
    swingsSet,
    shotsToGreen,
    approachMiss,
    chips,
    fringePutts,
    putts,
    score: finiteInt(raw.score, LIMITS.score),
    scoreManual: raw.scoreManual === true,
  };
  // v6 contact: only kept when it was saved; an older hole gets no `contact` key at all.
  const contact = parseContact((value as { contact?: unknown }).contact);
  if (contact) return fitContact({ ...normalizeScore(base, legacyHoleOut), contact });
  return normalizeScore(base, legacyHoleOut);
}

function normalizeScore(base: HoleDraft, legacyHoleOut: boolean): HoleDraft {
  if (!base.scoreManual) {
    const synced = syncScore(base, base);
    return legacyHoleOut ? { ...synced, scoreManual: true } : synced;
  }
  const expected = formulaScore(base);
  if (base.score === expected) return { ...base, scoreManual: noPutts(base) };
  return base;
}

function finiteInt(value: unknown, bounds: readonly [number, number]): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return clamp(Math.round(value), bounds[0], bounds[1]);
}
