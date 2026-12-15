import { describe, expect, it } from "vitest";
import { COURSES } from "./courses";
import {
  blockPanelRepeatTap,
  formatToPar,
  friendlyDate,
  girShots,
  girButtonOn,
  holeTone,
  needsScoreNote,
  needsScoreText,
  attentionMessage,
  flagNote,
  flagText,
  holesToCheck,
  nextHoleMismatch,
  offerCalculated,
  nineLabels,
  nineTotals,
  obModeLabel,
  openOnRound,
  scoreEquation,
  scoreToPar,
  shouldCheckBeforeLeaving,
} from "./flow";
import {
  addPenalty,
  emptyHole,
  emptyRound,
  LIMITS,
  setPenaltyKind,
  setCount,
  setTee,
  setTeeObMode,
  stepScore,
  teePenalty,
  toggleRecovery,
  useCalculatedScore,
} from "./logic";
import type { HoleDraft } from "./types";

const course = COURSES[0];

function scored(shotsToGreen: number, putts: number): HoleDraft {
  return setCount(setCount(emptyHole(), "shotsToGreen", shotsToGreen), "putts", putts);
}

describe("score vs par so far", () => {
  it("formats over, even, and under with a true minus sign", () => {
    expect(formatToPar(3)).toBe("+3");
    expect(formatToPar(0)).toBe("E");
    expect(formatToPar(-2)).toBe("−2");
    expect(formatToPar(-2)).not.toContain("-");
  });

  it("counts only played holes for both the total and thru", () => {
    const round = emptyRound("2026-12-14");
    expect(scoreToPar(round, course)).toEqual({ diff: 0, thru: 0, needsScore: 0, label: "E thru 0" });
    round.draft[0] = scored(3, 2); // par 4, score 5
    round.draft[2] = scored(2, 2); // par 4, score 4
    round.draft[5] = scored(1, 1); // par 3, score 2
    expect(scoreToPar(round, course)).toEqual({ diff: 0, thru: 3, needsScore: 0, label: "E thru 3" });
    round.draft[6] = scored(4, 3); // par 5, score 7
    expect(scoreToPar(round, course).label).toBe("+2 thru 4");
    round.draft[6] = scored(2, 1); // par 5, score 3
    expect(scoreToPar(round, course).label).toBe("−2 thru 4");
  });
});

describe("half-filled and score-0 holes in the top bar", () => {
  it("does not count putts, a penalty or a tee shot alone as played", () => {
    const round = emptyRound("2026-12-14");
    round.draft[1] = setCount(emptyHole(), "putts", 2); // QA: was "−2 thru 1"
    round.draft[2] = addPenalty(emptyHole()); // QA: was "−3 thru 1"
    round.draft[3] = setTee(emptyHole(), "H");
    round.draft[4] = setTee(emptyHole(), "OB");
    expect(scoreToPar(round, course).label).toBe("E thru 0");
    expect(holeTone(round.draft[1], 4)).toBe("empty");
  });

  it("leaves a played hole lowered to 0 out of the total and thru, but flags it", () => {
    const round = emptyRound("2026-12-14");
    // QA repro: hole 1 Fairway, GIR, 2 putts, score lowered to 0 showed "−4 thru 1".
    const fairwayGir = setCount(setCount(setTee(emptyHole(), "F"), "shotsToGreen", 2), "putts", 2);
    round.draft[0] = stepScore(fairwayGir, -4);
    expect(round.draft[0].score).toBe(0);
    expect(scoreToPar(round, course)).toEqual({ diff: 0, thru: 0, needsScore: 1, label: "E thru 0" });
    round.draft[1] = scored(3, 2); // par 4, score 5
    const toPar = scoreToPar(round, course);
    expect(toPar.thru).toBe(1);
    expect(toPar.needsScore).toBe(1);
    expect(toPar.label).toBe("+1 thru 1");
    expect(holeTone(round.draft[0], 4)).toBe("needs");
    expect(needsScoreText(1)).toBe("1 hole needs a score");
    expect(needsScoreText(2)).toBe("2 holes need a score");
    expect(needsScoreNote(1)).toBe("1 hole needs a score. It isn't in your total until you fix it.");
    expect(needsScoreNote(2)).toBe("2 holes need a score. They aren't in your total until you fix them.");
  });
});

describe("Out and In totals", () => {
  it("uses the same label for the top bar and the summary", () => {
    const round = emptyRound("2026-12-14");
    expect(nineLabels(round)).toEqual([]);
    for (let i = 0; i < 4; i += 1) round.draft[i] = scored(3, 2);
    round.draft[6] = setCount(emptyHole(), "putts", 2); // not played
    expect(nineLabels(round)).toEqual(["Front 9: 4 of 9 done"]);
    for (let i = 4; i < 9; i += 1) round.draft[i] = scored(3, 2);
    round.draft[12] = scored(3, 2);
    expect(nineLabels(round)).toEqual(["Out 45", "Back 9: 1 of 9 done"]);
    for (let i = 9; i < 18; i += 1) round.draft[i] = scored(2, 2);
    expect(nineLabels(round)).toEqual(["Out 45", "In 36"]);
  });

  it("keeps a nine at \"n of 9 done\" while one of its holes needs a score", () => {
    const round = emptyRound("2026-12-14");
    for (let i = 0; i < 9; i += 1) round.draft[i] = scored(3, 2);
    expect(nineLabels(round)).toEqual(["Out 45"]);
    round.draft[4] = stepScore(scored(3, 2), -5);
    expect(nineLabels(round)).toEqual(["Front 9: 8 of 9 done"]);
    expect(nineTotals(round).out).toBeNull();
    round.draft[4] = scored(3, 2);
    expect(nineLabels(round)).toEqual(["Out 45"]);
  });

  it("shows each nine only once all nine holes are entered", () => {
    const round = emptyRound("2026-12-14");
    expect(nineTotals(round)).toEqual({ out: null, inn: null });
    for (let i = 0; i < 8; i += 1) round.draft[i] = scored(3, 2);
    expect(nineTotals(round).out).toBeNull();
    round.draft[8] = scored(2, 1);
    expect(nineTotals(round)).toEqual({ out: 8 * 5 + 3, inn: null });
    for (let i = 9; i < 18; i += 1) round.draft[i] = scored(4, 2);
    expect(nineTotals(round)).toEqual({ out: 43, inn: 54 });
  });
});

describe("Next-hole mismatch check", () => {
  it("ignores empty holes and holes whose score follows the formula", () => {
    expect(nextHoleMismatch(emptyHole())).toBeNull();
    expect(nextHoleMismatch(scored(3, 2))).toBeNull();
  });

  it("fires for a played hole lowered to score 0", () => {
    const zero = stepScore(scored(2, 2), -4);
    expect(nextHoleMismatch(zero)).toEqual({ score: 0, calculated: 4 });
  });

  it("runs before Next, Previous, a strip cell or Finish, but not when staying put", () => {
    const round = emptyRound("2026-12-14");
    round.current = 3;
    round.draft[3] = stepScore(scored(3, 2), 1);
    const expected = { kind: "mismatch", score: 6, calculated: 5 };
    expect(shouldCheckBeforeLeaving(round, 4)).toEqual(expected); // Next
    expect(shouldCheckBeforeLeaving(round, 2)).toEqual(expected); // Previous
    expect(shouldCheckBeforeLeaving(round, 15)).toEqual(expected); // strip cell
    expect(shouldCheckBeforeLeaving(round, "finish")).toEqual(expected);
    expect(shouldCheckBeforeLeaving(round, "summary")).toEqual(expected); // Round summary button
    expect(shouldCheckBeforeLeaving(round, 3)).toBeNull();
    round.draft[3] = useCalculatedScore(round.draft[3]);
    expect(shouldCheckBeforeLeaving(round, 4)).toBeNull();
  });

  it("flags a manual score that disagrees with shots + penalties + putts", () => {
    const hole = stepScore(scored(3, 2), 1);
    expect(nextHoleMismatch(hole)).toEqual({ score: 6, calculated: 5 });
    const ob = stepScore(setTee(scored(3, 2), "OB"), -1);
    expect(nextHoleMismatch(ob)).toEqual({ score: 6, calculated: 5 + teePenalty(ob).strokes });
    expect(nextHoleMismatch(useCalculatedScore(hole))).toBeNull();
  });
});

describe("GIR quick tap", () => {
  it("is par minus 2, clamped to the shots-to-green limits", () => {
    expect(girShots(3)).toBe(1);
    expect(girShots(4)).toBe(2);
    expect(girShots(5)).toBe(3);
    expect(girShots(1)).toBe(LIMITS.shotsToGreen[0]);
    expect(girShots(40)).toBe(LIMITS.shotsToGreen[1]);
  });

  it("feeds the normal setter so the score follows", () => {
    const hole = setCount(setCount(emptyHole(), "shotsToGreen", girShots(4)), "putts", 2);
    expect(hole.score).toBe(4);
    expect(hole.scoreManual).toBe(false);
  });
});

describe("score equation", () => {
  it("uses singular and plural correctly", () => {
    expect(scoreEquation(addPenalty(scored(1, 1)))).toBe("1 shot + 1 penalty + 1 putt = 3");
    expect(scoreEquation(scored(3, 2))).toBe("3 shots + 0 penalties + 2 putts = 5");
    expect(scoreEquation(emptyHole())).toBe("0 shots + 0 penalties + 0 putts = 0");
    const two = setPenaltyKind(addPenalty(scored(1, 0)), 0, "OB-drop");
    expect(scoreEquation(two)).toBe("1 shot + 2 penalties + 0 putts = 3");
  });
});

describe("GIR button highlight", () => {
  it("lights only for a real green in regulation", () => {
    expect(girButtonOn(4, emptyHole())).toBe(false);
    expect(girButtonOn(4, scored(2, 2))).toBe(true);
    // QA: OB tee with shots to green = par − 2 is not a GIR.
    const ob = setCount(setTee(emptyHole(), "OB"), "shotsToGreen", girShots(4));
    expect(girButtonOn(4, ob)).toBe(false);
    expect(girButtonOn(4, setCount(setTee(emptyHole(), "H"), "shotsToGreen", 2))).toBe(false);
    expect(girButtonOn(4, scored(3, 2))).toBe(false);
  });

  it("stays off on an OB re-tee hole with 0 shots to green (not played)", () => {
    const retee = setTeeObMode(setTee(emptyHole(), "OB"), "OB-retee");
    expect(retee.shotsToGreen).toBe(0);
    expect(girButtonOn(4, retee)).toBe(false);
    expect(girButtonOn(5, retee)).toBe(false);
  });
});

describe("hole tone for the strip", () => {
  it("groups par or better, bogey, double or worse, and empty", () => {
    expect(holeTone(emptyHole(), 4)).toBe("empty");
    expect(holeTone(scored(1, 1), 4)).toBe("good");
    expect(holeTone(scored(2, 2), 4)).toBe("good");
    expect(holeTone(scored(3, 2), 4)).toBe("bogey");
    expect(holeTone(scored(4, 2), 4)).toBe("double");
    expect(holeTone(scored(6, 3), 4)).toBe("double");
  });
});

describe("optional rows on the hole screen", () => {
  it("opens straight into today's round only when it has entries", () => {
    const round = emptyRound("2026-12-15");
    expect(openOnRound(null, "2026-12-15")).toBe(false);
    expect(openOnRound(round, "2026-12-15")).toBe(false);
    round.draft[0] = scored(2, 2);
    expect(openOnRound(round, "2026-12-15")).toBe(true);
    expect(openOnRound(round, "2026-12-16")).toBe(false);
  });

  it("labels the OB choices from the tee penalty math", () => {
    const ob = setTee(emptyHole(), "OB");
    expect(obModeLabel(ob, "OB-drop")).toBe(`OB drop +${teePenalty(setTeeObMode(ob, "OB-drop")).strokes}`);
    expect(obModeLabel(ob, "OB-retee")).toBe(`Re-tee +${teePenalty(setTeeObMode(ob, "OB-retee")).strokes}`);
  });
});

describe("friendly date", () => {
  it("formats YYYY-MM-DD as a local date", () => {
    expect(friendlyDate("2026-12-14")).toBe("Mon, Dec 14, 2026");
    expect(friendlyDate("2026-01-01")).toBe("Thu, Jan 1, 2026");
    expect(friendlyDate("2024-02-29")).toBe("Thu, Feb 29, 2024");
  });

  it("shows anything invalid as it came", () => {
    expect(friendlyDate("2026-02-30")).toBe("2026-02-30");
    expect(friendlyDate("2026-13-01")).toBe("2026-13-01");
    expect(friendlyDate("14/12/2026")).toBe("14/12/2026");
    expect(friendlyDate("")).toBe("");
  });
});

describe("holes that need checking (entries but no shots to green)", () => {
  // QA B1: 2 shots + 2 putts (score 4), then shots to green lowered back to 0.
  const lowered = (): HoleDraft => setCount(scored(2, 2), "shotsToGreen", 0);

  it("flags the hole in the top bar and summary and keeps it out of the total", () => {
    const round = emptyRound("2026-12-14");
    round.draft[0] = lowered();
    expect(round.draft[0].score).toBe(2);
    expect(scoreToPar(round, course).thru).toBe(0);
    expect(nineLabels(round)).toEqual([]);
    expect(holeTone(round.draft[0], 4)).toBe("empty"); // neutral colour; the strip adds "!"
    const check = holesToCheck(round);
    expect(check).toEqual({ needsScore: 0, needsAttention: 1, total: 1 });
    expect(flagText(check)).toBe("1 hole needs checking");
    expect(flagNote(check)).toBe("1 hole needs checking. It isn't in your total until you fix it.");
  });

  it("counts both kinds together, and keeps the old words for score-0 holes only", () => {
    const round = emptyRound("2026-12-14");
    round.draft[0] = stepScore(scored(2, 2), -4); // played, score 0
    expect(flagText(holesToCheck(round))).toBe("1 hole needs a score");
    round.draft[1] = setCount(emptyHole(), "putts", 2); // putts only
    round.draft[2] = setTee(emptyHole(), "F"); // tee only
    const check = holesToCheck(round);
    expect(check).toEqual({ needsScore: 1, needsAttention: 2, total: 3 });
    expect(flagText(check)).toBe("3 holes need checking");
    expect(flagNote(check)).toBe("3 holes need checking. They aren't in your total until you fix them.");
  });

  it("says plainly what is wrong", () => {
    expect(attentionMessage(1, lowered())).toBe("Hole 1 has a score of 2 but no shots to green.");
    expect(attentionMessage(7, setTee(emptyHole(), "F"))).toBe("Hole 7 has entries but no shots to green.");
  });
});

describe("should the golfer be stopped before leaving the hole?", () => {
  const targets = [4, 2, 15, "finish", "summary"] as const;

  it("stops on a hole that needs checking, for every way off the hole", () => {
    const round = emptyRound("2026-12-14");
    round.current = 3;
    round.draft[3] = setCount(scored(2, 2), "shotsToGreen", 0);
    for (const to of targets) {
      expect(shouldCheckBeforeLeaving(round, to)).toEqual({ kind: "attention", hole: 4, score: 2, calculated: 2 });
    }
    expect(shouldCheckBeforeLeaving(round, 3)).toBeNull(); // staying put
  });

  it("does not offer a calculated score of 0, or one equal to the score", () => {
    const round = emptyRound("2026-12-14");
    round.draft[0] = setTee(emptyHole(), "F"); // score 0, calculated 0
    const teeOnly = shouldCheckBeforeLeaving(round, 1);
    expect(teeOnly).toEqual({ kind: "attention", hole: 1, score: 0, calculated: 0 });
    expect(offerCalculated(teeOnly!)).toBe(false);
    round.draft[0] = stepScore(emptyHole(), 5); // score typed in, calculated 0
    expect(offerCalculated(shouldCheckBeforeLeaving(round, 1)!)).toBe(false);
    round.draft[0] = setCount(scored(2, 2), "shotsToGreen", 0); // score 2 = calculated 2
    expect(offerCalculated(shouldCheckBeforeLeaving(round, 1)!)).toBe(false);
    round.draft[0] = stepScore(setCount(emptyHole(), "putts", 2), 3); // score 5, calculated 2
    expect(offerCalculated(shouldCheckBeforeLeaving(round, 1)!)).toBe(true);
  });

  it("lets the golfer go from an empty, a played or a fixed hole", () => {
    const round = emptyRound("2026-12-14");
    for (const to of targets) expect(shouldCheckBeforeLeaving(round, to)).toBeNull();
    round.draft[0] = scored(2, 2);
    for (const to of targets) expect(shouldCheckBeforeLeaving(round, to)).toBeNull();
  });

  it("still stops on a mismatch (including score 0) before the Round summary", () => {
    const round = emptyRound("2026-12-14");
    round.draft[0] = stepScore(scored(2, 2), 2);
    expect(shouldCheckBeforeLeaving(round, "summary")).toEqual({ kind: "mismatch", score: 6, calculated: 4 });
    round.draft[0] = stepScore(scored(2, 2), -4);
    expect(shouldCheckBeforeLeaving(round, "summary")).toEqual({ kind: "mismatch", score: 0, calculated: 4 });
  });
});

describe("blockPanelRepeatTap (B3)", () => {
  it("blocks a same-spot second tap at 100 ms", () => {
    expect(blockPanelRepeatTap(100, 0, 2)).toBe(true);
    expect(blockPanelRepeatTap(100, 12, 1)).toBe(true);
  });
  it("allows a tap elsewhere at 100/200/300 ms", () => {
    for (const ms of [100, 200, 300]) expect(blockPanelRepeatTap(ms, 120, 1)).toBe(false);
  });
  it("allows the same spot after 500 ms", () => {
    expect(blockPanelRepeatTap(500, 0, 1)).toBe(false);
  });
  it("blocks a triple tap on the same spot (timer refreshed by the swallowed second tap)", () => {
    // second tap 150 ms after the panel tap is swallowed and refreshes the guard;
    // third tap is 150 ms after that (300 ms after the panel tap) -> still blocked.
    expect(blockPanelRepeatTap(150, 3, 2)).toBe(true);
    expect(blockPanelRepeatTap(150, 5, 3)).toBe(true);
  });
  it("never blocks a keyboard-activated click", () => {
    expect(blockPanelRepeatTap(50, 0, 0)).toBe(false);
  });
});
