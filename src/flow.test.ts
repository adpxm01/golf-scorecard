import { describe, expect, it } from "vitest";
import { COURSES } from "./courses";
import {
  detailForcedOpen,
  formatToPar,
  friendlyDate,
  girShots,
  hasDetailData,
  holeTone,
  nextHoleMismatch,
  nineTotals,
  obModeLabel,
  scoreToPar,
} from "./flow";
import {
  addPenalty,
  emptyHole,
  emptyRound,
  LIMITS,
  setCount,
  setTee,
  setTeeObMode,
  stepScore,
  teePenalty,
  toggleApproach,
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

  it("counts only entered holes for both the total and thru", () => {
    const round = emptyRound("2026-12-14");
    expect(scoreToPar(round, course)).toEqual({ diff: 0, thru: 0, label: "E thru 0" });
    round.draft[0] = scored(3, 2); // par 4, score 5
    round.draft[2] = scored(2, 2); // par 4, score 4
    round.draft[5] = scored(1, 1); // par 3, score 2
    expect(scoreToPar(round, course)).toEqual({ diff: 0, thru: 3, label: "E thru 3" });
    round.draft[6] = scored(4, 3); // par 5, score 7
    expect(scoreToPar(round, course).label).toBe("+2 thru 4");
    round.draft[6] = scored(2, 1); // par 5, score 3
    expect(scoreToPar(round, course).label).toBe("−2 thru 4");
  });
});

describe("Out and In totals", () => {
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

describe("More detail", () => {
  it("opens for hazard or OB tee shots and for any detail data", () => {
    expect(detailForcedOpen(4, emptyHole())).toBe(false);
    expect(detailForcedOpen(4, setTee(emptyHole(), "F"))).toBe(false);
    expect(detailForcedOpen(4, setTee(emptyHole(), "H"))).toBe(true);
    expect(detailForcedOpen(4, setTee(emptyHole(), "OB"))).toBe(true);
    expect(hasDetailData(4, addPenalty(emptyHole()))).toBe(true);
    expect(hasDetailData(4, toggleRecovery(emptyHole(), "2nd"))).toBe(true);
    expect(hasDetailData(4, setCount(emptyHole(), "chips", 1))).toBe(true);
    expect(hasDetailData(4, setCount(emptyHole(), "fringePutts", 1))).toBe(true);
    const missed = toggleApproach(setCount(emptyHole(), "shotsToGreen", 4), "short");
    expect(hasDetailData(4, missed)).toBe(true);
    expect(hasDetailData(4, scored(2, 2))).toBe(false);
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
