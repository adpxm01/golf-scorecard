import { describe, expect, it } from "vitest";
import { COURSES } from "./courses";
import {
  CSV_HEADER,
  LIMITS,
  PENALTY_OPTIONS,
  PENALTY_STROKES,
  REHIT_HINT,
  addPenalty,
  approachMissCsv,
  clearApproachIfGir,
  buildCsv,
  coursePar,
  emptyHole,
  emptyRound,
  formulaScore,
  girState,
  isPlayed,
  clearHole,
  mismatchMessage,
  needsAttention,
  needsScore,
  normalizeHole,
  penaltyDetails,
  recoveryCsv,
  removePenalty,
  setCount,
  setPenaltyKind,
  setPenaltyShot,
  setTee,
  setTeeObMode,
  showApproachMiss,
  showSmartHint,
  stepCount,
  stepScore,
  summarize,
  teePenalty,
  teePenaltyLabel,
  todayLocal,
  toggleApproach,
  toggleRecovery,
  totalPenalties,
  useCalculatedScore,
} from "./logic";
import { clearState, loadState, parseRound, saveState, STORAGE_KEY, type StorageLike } from "./storage";
import type { HoleDraft } from "./types";

const course = COURSES[0];
const DATE = "2026-12-12";

function memory(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

function played(partial: Partial<HoleDraft>): HoleDraft {
  const hole = normalizeHole({ ...emptyHole(), ...partial, scoreManual: partial.scoreManual === true });
  if (partial.scoreManual) {
    return {
      ...hole,
      score: partial.score ?? hole.score,
      scoreManual: (partial.score ?? hole.score) !== formulaScore({ ...hole, score: partial.score ?? hole.score }),
    };
  }
  return hole;
}

describe("course preset", () => {
  it("matches Drey's Pinewoods card", () => {
    expect(course).toEqual({
      id: "pinewoods",
      name: "Pinewoods G&CC, Baguio",
      csvName: "Pinewoods G&CC Baguio",
      tees: "blue",
      teeName: "Blue",
      yards: 5557,
      pars: [4, 4, 4, 4, 4, 3, 5, 4, 3, 5, 4, 3, 5, 5, 4, 3, 4, 4],
    });
    expect(course.csvName.includes(",")).toBe(false);
    expect(course.pars).toHaveLength(18);
    expect(coursePar(course)).toBe(72);
  });
});

describe("penalty strokes", () => {
  it("auto-adds the right strokes for every kind", () => {
    expect(PENALTY_STROKES).toEqual({
      hazard: 1,
      unplayable: 1,
      "OB-drop": 2,
      "OB-retee": 1,
      "lost-drop": 2,
      "lost-rehit": 1,
    });
    for (const option of PENALTY_OPTIONS) {
      expect(option.label).toContain(`+${PENALTY_STROKES[option.kind]}`);
    }
  });

  it("drives the tee-shot penalty from the tee result", () => {
    let hole = emptyHole();
    expect(teePenalty(hole)).toEqual({ strokes: 0, token: null });
    expect(teePenaltyLabel(hole)).toBe("Tee shot penalty: 0");

    hole = setTee(hole, "H");
    expect(teePenalty(hole)).toEqual({ strokes: 1, token: "tee:hazard" });
    expect(teePenaltyLabel(hole)).toBe("Tee shot penalty: +1 (Hazard)");
    expect(hole.score).toBe(1);

    hole = setTee(hole, "OB");
    expect(hole.teeObMode).toBe("OB-drop");
    expect(teePenalty(hole)).toEqual({ strokes: 2, token: "tee:OB-drop" });
    expect(teePenaltyLabel(hole)).toBe("Tee shot penalty: +2 (OB drop)");
    expect(hole.score).toBe(2);

    hole = setTeeObMode(hole, "OB-retee");
    expect(teePenalty(hole)).toEqual({ strokes: 1, token: "tee:OB-retee" });
    expect(teePenaltyLabel(hole)).toBe("Tee shot penalty: +1 (OB re-tee)");
    expect(hole.score).toBe(1);

    for (const tee of ["F", "L", "R", "B", "-"] as const) {
      const reset = setTee(hole, tee);
      expect(teePenalty(reset).strokes).toBe(0);
      expect(teePenaltyLabel(reset)).toBe("Tee shot penalty: 0");
      expect(reset.score).toBe(0);
    }
  });

  it("remembers the OB re-tee choice when the golfer leaves OB and comes back", () => {
    let hole = setTee(emptyHole(), "OB");
    expect(hole.teeObMode).toBe("OB-drop");
    hole = setTeeObMode(hole, "OB-retee");
    hole = setTee(hole, "OB");
    expect(hole.teeObMode).toBe("OB-retee");
    hole = setTee(hole, "F");
    expect(totalPenalties(hole)).toBe(0);
    hole = setTee(hole, "OB");
    expect(hole.teeObMode).toBe("OB-retee");
    expect(totalPenalties(hole)).toBe(1);
  });

  it("a remembered OB mode on a non-OB hole changes neither the score nor the CSV", () => {
    const base = setCount(setCount(setTee(emptyHole(), "F"), "shotsToGreen", 3), "putts", 2);
    const remembered = setTee(setTeeObMode(setTee(base, "OB"), "OB-retee"), "F");
    expect(remembered.teeObMode).toBe("OB-retee");
    expect(remembered.score).toBe(base.score);
    expect(penaltyDetails(remembered)).toBe("");
    const a = emptyRound(DATE);
    const b = emptyRound(DATE);
    a.draft[0] = base;
    b.draft[0] = remembered;
    expect(buildCsv(b, course)).toBe(buildCsv(a, course));
  });

  it("adds non-tee penalties and totals them with the tee penalty", () => {
    let hole = setTee(emptyHole(), "H");
    hole = addPenalty(hole);
    expect(hole.penalties).toEqual([{ shot: "2nd", kind: "hazard" }]);
    expect(totalPenalties(hole)).toBe(2);

    hole = setPenaltyShot(hole, 0, "3rd+");
    hole = setPenaltyKind(hole, 0, "OB-drop");
    hole = addPenalty(hole);
    hole = setPenaltyKind(hole, 1, "lost-drop");
    hole = addPenalty(hole);
    hole = setPenaltyKind(hole, 2, "unplayable");
    hole = addPenalty(hole);
    hole = setPenaltyKind(hole, 3, "OB-retee");
    hole = addPenalty(hole);
    hole = setPenaltyKind(hole, 4, "lost-rehit");

    expect(otherStrokes(hole)).toBe(2 + 2 + 1 + 1 + 1);
    expect(totalPenalties(hole)).toBe(1 + 7);
    expect(penaltyDetails(hole)).toBe(
      "tee:hazard;3rd+:OB-drop;2nd:lost-drop;2nd:unplayable;2nd:OB-retee;2nd:lost-rehit",
    );

    hole = removePenalty(hole, 1);
    expect(penaltyDetails(hole)).toBe("tee:hazard;3rd+:OB-drop;2nd:unplayable;2nd:OB-retee;2nd:lost-rehit");
    expect(hole.score).toBe(formulaScore(hole));
  });
});

describe("score formula", () => {
  it("adds shots, penalties, and putts, and follows changes until overridden", () => {
    let hole = setTee(emptyHole(), "OB");
    hole = setCount(hole, "shotsToGreen", 4);
    hole = setCount(hole, "putts", 2);
    expect(formulaScore(hole)).toBe(8);
    expect(hole.score).toBe(8);
    expect(hole.scoreManual).toBe(false);

    hole = stepScore(hole, 1);
    expect(hole.score).toBe(9);
    expect(hole.scoreManual).toBe(true);
    expect(mismatchMessage(hole)).toBe("Score is 9, but shots to green + penalties + putts = 8.");

    hole = setCount(hole, "putts", 3);
    expect(formulaScore(hole)).toBe(9);
    expect(hole.score).toBe(9);
    expect(hole.scoreManual).toBe(false);
    expect(mismatchMessage(hole)).toBeNull();
  });

  it("clamps steppers", () => {
    let hole = setCount(emptyHole(), "shotsToGreen", 15);
    hole = stepCount(hole, "shotsToGreen", 1);
    // v4: shots to green is swings + chips + fringe putts; swings stop at their own limit.
    expect(hole.shotsToGreen).toBe(LIMITS.swings[1]);
    hole = setCount(hole, "chips", 99);
    hole = setCount(hole, "fringePutts", -3);
    hole = setCount(hole, "putts", 8);
    expect(hole.chips).toBe(8);
    expect(hole.fringePutts).toBe(0);
    expect(hole.putts).toBe(8);
    hole = stepScore(hole, -100);
    expect(hole.score).toBe(0);
  });

  it("returns to the calculated score", () => {
    let hole = setCount(setCount(emptyHole(), "shotsToGreen", 3), "putts", 1);
    hole = stepScore(hole, 2);
    hole = useCalculatedScore(hole);
    expect(hole.score).toBe(4);
    expect(hole.scoreManual).toBe(false);
    // v4 round 2: on a played 0-putt hole the chosen score counts as set by hand (a hole-out).
    let out = setCount(emptyHole(), "shotsToGreen", 3);
    out = useCalculatedScore(stepScore(out, 2));
    expect(out.score).toBe(3);
    expect(out.scoreManual).toBe(true);
  });
});

describe("recovery and approach", () => {
  it("multi-selects recovery shots and clears them with None", () => {
    let hole = emptyHole();
    expect(recoveryCsv(hole)).toBe("0");
    hole = toggleRecovery(hole, "4th+");
    hole = toggleRecovery(hole, "2nd");
    hole = toggleRecovery(hole, "3rd");
    expect(hole.recovery).toEqual(["2nd", "3rd", "4th+"]);
    expect(recoveryCsv(hole)).toBe("2nd;3rd;4th+");
    hole = toggleRecovery(hole, "3rd");
    expect(recoveryCsv(hole)).toBe("2nd;4th+");
    hole = toggleRecovery(hole, "2nd");
    expect(hole.recovery).toEqual(["4th+"]);
    expect(recoveryCsv(hole)).toBe("4th+");
    hole = toggleRecovery(hole, "None");
    expect(hole.recovery).toEqual([]);
    expect(recoveryCsv(hole)).toBe("0");
  });

  it("shows approach miss only on a missed green once a shot is recorded", () => {
    const gir = setCount(setTee(emptyHole(), "F"), "shotsToGreen", 2);
    expect(girState(4, gir)).toBe("hit");
    expect(showApproachMiss(4, gir)).toBe(false);
    expect(approachMissCsv(4, toggleApproach(gir, "left"))).toBe("");

    let miss = setCount(emptyHole(), "shotsToGreen", 3);
    expect(showApproachMiss(4, miss)).toBe(true);
    miss = toggleApproach(miss, "short");
    expect(miss.approachMiss).toBe("short");
    miss = toggleApproach(miss, "short");
    expect(miss.approachMiss).toBeNull();
    miss = toggleApproach(miss, "long");
    expect(approachMissCsv(4, miss)).toBe("long");

    const noShot = setTee(emptyHole(), "H");
    expect(showApproachMiss(4, noShot)).toBe(false);
  });
});

describe("smart hint", () => {
  it("fires only for a manual score that is off by 1 with a re-tee or re-hit", () => {
    let hole = setTeeObMode(setTee(emptyHole(), "OB"), "OB-retee");
    hole = setCount(hole, "shotsToGreen", 4);
    hole = setCount(hole, "putts", 2);
    expect(formulaScore(hole)).toBe(7);
    expect(showSmartHint(hole)).toBe(false);

    hole = stepScore(hole, 1);
    expect(showSmartHint(hole)).toBe(true);
    expect(REHIT_HINT).toMatch(/already in Full swings/);

    hole = stepScore(hole, 1);
    expect(Math.abs(hole.score - formulaScore(hole))).toBe(2);
    expect(showSmartHint(hole)).toBe(false);

    let drop = setTee(emptyHole(), "OB");
    drop = setCount(drop, "shotsToGreen", 4);
    drop = stepScore(drop, 1);
    expect(showSmartHint(drop)).toBe(false);

    let lost = addPenalty(setCount(emptyHole(), "shotsToGreen", 4));
    lost = setPenaltyKind(lost, 0, "lost-rehit");
    lost = stepScore(lost, -1);
    expect(showSmartHint(lost)).toBe(true);

    let rehit = addPenalty(setCount(emptyHole(), "shotsToGreen", 3));
    rehit = setPenaltyKind(rehit, 0, "OB-retee");
    rehit = setPenaltyShot(rehit, 0, "3rd+");
    rehit = stepScore(rehit, 1);
    expect(showSmartHint(rehit)).toBe(true);

    let hazard = setTee(emptyHole(), "H");
    hazard = stepScore(hazard, 1);
    expect(showSmartHint(hazard)).toBe(false);
  });
});

describe("round summary and Tiger 5", () => {
  it("counts score, fairways, GIR, putts, short game, punch-outs, and penalties", () => {
    const round = emptyRound(DATE);
    // Pars: 4, 4, 4, 4, 4, 3, 5, 4, 3. Hole 9 is touched but unscored.
    round.draft[0] = played({ tee: "F", shotsToGreen: 2, putts: 2 });
    round.draft[1] = played({ tee: "L", shotsToGreen: 3, putts: 2, chips: 1 });
    round.draft[2] = played({
      tee: "R",
      shotsToGreen: 4,
      putts: 3,
      chips: 2,
      recovery: ["3rd", "4th+"],
    });
    round.draft[3] = played({ tee: "F", shotsToGreen: 2, putts: 1 });
    round.draft[4] = played({ tee: "B", shotsToGreen: 3, putts: 1, chips: 1, recovery: ["2nd"] });
    round.draft[5] = played({ tee: "-", shotsToGreen: 2, putts: 2, chips: 1, fringePutts: 1 });
    round.draft[6] = played({ tee: "F", shotsToGreen: 4, putts: 2 });
    round.draft[7] = played({ tee: "OB", teeObMode: "OB-drop", shotsToGreen: 4, putts: 2 });
    round.draft[8] = played({ tee: "F" });

    const summary = summarize(round, course);

    expect(summary.holesEntered).toBe(8);
    expect(summary.score).toBe(4 + 5 + 7 + 3 + 4 + 4 + 6 + 8);
    expect(summary.parPlayed).toBe(4 + 4 + 4 + 4 + 4 + 3 + 5 + 4);
    expect(summary.vsPar).toBe(9);
    expect(summary.out).toBe(41);
    expect(summary.inn).toBe(0);

    expect(summary.fairwaysHit).toBe(3);
    expect(summary.fairwaysPossible).toBe(7);
    expect(summary.girHit).toBe(2);
    expect(summary.girPossible).toBe(8);
    expect(summary.putts).toBe(15);
    expect(summary.threePutts).toBe(1);
    expect(summary.chips).toBe(5);
    expect(summary.fringePutts).toBe(1);
    expect(summary.twoChipHoles).toBe(2);
    expect(summary.upAndDowns).toBe(1);
    expect(summary.punchOuts).toBe(3);
    expect(summary.punchAfterTee).toBe(1);
    expect(summary.punchAfterSecond).toBe(2);
    expect(summary.teePenaltyStrokes).toBe(2);
    expect(summary.otherPenaltyStrokes).toBe(0);
    expect(summary.penaltyStrokes).toBe(2);

    expect(summary.doubles).toBe(2);
    expect(summary.bogeysOnPar5).toBe(1);
    expect(summary.threePutts).toBe(1);
    expect(summary.twoChipHoles).toBe(2);
  });

  it("leaves a score-only hole (no shots to green) out of every stat, and flags it", () => {
    const round = emptyRound(DATE);
    round.draft[0] = {
      ...emptyHole(),
      score: 6,
      scoreManual: true,
    };
    const summary = summarize(round, course);
    expect(needsAttention(round.draft[0])).toBe(true);
    expect(summary.holesEntered).toBe(0);
    expect(summary.score).toBe(0);
    expect(summary.girHit).toBe(0);
    expect(summary.girPossible).toBe(0);
    expect(summary.doubles).toBe(0);
  });

  it("up-and-downs: missed green + chip or fringe putt is a chance; saved when chips + fringe + putts <= 2", () => {
    const miss = played({ shotsToGreen: 3, chips: 1, putts: 1 });
    expect(girState(4, miss)).toBe("miss");
    const round = emptyRound(DATE);
    round.draft[0] = miss;
    expect(summarize(round, course).upAndDowns).toBe(1);
    expect(summarize(round, course).upAndDownAttempts).toBe(1);

    round.draft[0] = played({ shotsToGreen: 3, chips: 1, putts: 2 });
    expect(summarize(round, course).upAndDowns).toBe(0);
    expect(summarize(round, course).upAndDownAttempts).toBe(1);
    // No chip or fringe putt: not a chance, even at par.
    round.draft[0] = played({ shotsToGreen: 3, putts: 1 });
    expect(summarize(round, course).upAndDowns).toBe(0);
    expect(summarize(round, course).upAndDownAttempts).toBe(0);
    round.draft[0] = played({ shotsToGreen: 2, chips: 2, putts: 1 });
    expect(summarize(round, course).upAndDowns).toBe(0);
    expect(summarize(round, course).upAndDownAttempts).toBe(0);
    expect(summarize(round, course).twoChipHoles).toBe(0);
  });
});

describe("played rule", () => {
  it("needs at least one shot to green; putts, penalties or a tee choice alone do not count", () => {
    expect(isPlayed(emptyHole())).toBe(false);
    const puttsOnly = setCount(emptyHole(), "putts", 2);
    expect(puttsOnly.score).toBe(2);
    expect(isPlayed(puttsOnly)).toBe(false);
    expect(isPlayed(addPenalty(emptyHole()))).toBe(false);
    for (const tee of ["F", "L", "R", "B", "H", "OB", "-"] as const) {
      expect(isPlayed(setTee(emptyHole(), tee))).toBe(false);
    }
    expect(isPlayed(toggleRecovery(emptyHole(), "2nd"))).toBe(false);
    // v4 Rule A: a chip is a shot to the green (shots to green = swings + chips + fringe putts).
    expect(isPlayed(setCount(emptyHole(), "chips", 1))).toBe(true);
    // A v1-v3 hole with chips but 0 shots to green stays not played after migration.
    expect(isPlayed(normalizeHole({ ...emptyHole(), swings: undefined, chips: 1 }))).toBe(false);
    expect(isPlayed(setCount(emptyHole(), "shotsToGreen", 1))).toBe(true);
  });

  it("does not count a score typed in by hand with no shots, but flags it", () => {
    const scoreOnly = stepScore(emptyHole(), 5);
    expect(isPlayed(scoreOnly)).toBe(false);
    expect(needsAttention(scoreOnly)).toBe(true);
    // Typed down to 0 again: nothing left, nothing to flag.
    const back = stepScore(scoreOnly, -5);
    expect(isPlayed(back)).toBe(false);
    expect(needsAttention(back)).toBe(false);
  });

  it("still counts a played hole lowered to score 0, and flags it", () => {
    let hole = setCount(setCount(setTee(emptyHole(), "F"), "shotsToGreen", 2), "putts", 2);
    expect(needsScore(hole)).toBe(false);
    hole = stepScore(hole, -4);
    expect(hole.score).toBe(0);
    expect(isPlayed(hole)).toBe(true);
    expect(needsScore(hole)).toBe(true);
    expect(needsScore(emptyHole())).toBe(false);
  });
});

describe("summary counts played holes only", () => {
  it("ignores half-filled holes in every stat and Tiger 5", () => {
    const round = emptyRound(DATE);
    round.draft[0] = played({ tee: "F", shotsToGreen: 2, putts: 2 });
    round.draft[1] = played({ putts: 3, chips: 2 }); // putts and chips only
    round.draft[2] = played({ tee: "OB", recovery: ["2nd"] }); // tee + punch-out only
    round.draft[3] = played({ penalties: [{ shot: "2nd", kind: "hazard" }], fringePutts: 1 });
    const summary = summarize(round, course);
    expect(summary.holesEntered).toBe(1);
    expect(summary.score).toBe(4);
    expect(summary.out).toBe(4);
    expect(summary.putts).toBe(2);
    expect(summary.threePutts).toBe(0);
    expect(summary.chips).toBe(0);
    expect(summary.fringePutts).toBe(0);
    expect(summary.punchOuts).toBe(0);
    expect(summary.penaltyStrokes).toBe(0);
    expect(summary.teePenaltyStrokes).toBe(0);
    expect(summary.fairwaysPossible).toBe(1);
    expect(summary.girPossible).toBe(1);
    expect(summary.twoChipHoles).toBe(0);
    expect(summary.doubles).toBe(0);
    expect(summary.needsScore).toBe(0);
  });

  it("keeps a score-0 played hole out of score, vs par and Out, and reports it as needing a score", () => {
    const round = emptyRound(DATE);
    round.draft[0] = played({ tee: "F", shotsToGreen: 2, putts: 2 });
    round.draft[1] = stepScore(played({ tee: "F", shotsToGreen: 2, putts: 2 }), -4);
    const summary = summarize(round, course);
    expect(summary.holesEntered).toBe(2);
    expect(summary.holesScored).toBe(1);
    expect(summary.needsScore).toBe(1);
    expect(summary.score).toBe(4);
    expect(summary.parPlayed).toBe(4);
    expect(summary.vsPar).toBe(0);
    expect(summary.out).toBe(4);
    expect(summary.fairwaysHit).toBe(2);
    // The CSV still writes exactly what is stored.
    expect(buildCsv(round, course).split("\n")[2]).toBe("2026-12-12,Pinewoods G&CC Baguio,blue,5557,2,4,0,2,2,0,F,0,0,,0,,");
  });
});

describe("score-0 only round", () => {
  it("has no score total and no vs par (QA: was \"0 (-4)\")", () => {
    const round = emptyRound(DATE);
    round.draft[0] = stepScore(played({ tee: "F", shotsToGreen: 2, putts: 2 }), -4);
    const summary = summarize(round, course);
    expect(summary.holesScored).toBe(0);
    expect(summary.needsScore).toBe(1);
    expect(summary.score).toBe(0);
    expect(summary.vsPar).toBe(0);
  });
});

describe("approach miss cleared when the hole becomes a GIR", () => {
  it("clears a saved miss once shots to green drop back to a GIR, CSV unchanged", () => {
    // Fairway, 3 shots to green on a par 4, approach short, then back to 2 shots.
    let hole = setCount(setTee(emptyHole(), "F"), "shotsToGreen", 3);
    hole = clearApproachIfGir(4, toggleApproach(hole, "short"));
    expect(hole.approachMiss).toBe("short");
    expect(approachMissCsv(4, hole)).toBe("short");
    hole = clearApproachIfGir(4, setCount(hole, "shotsToGreen", 2));
    expect(hole.approachMiss).toBeNull();
    expect(hole).toEqual({ ...setCount(setTee(emptyHole(), "F"), "shotsToGreen", 2) });
    expect(approachMissCsv(4, hole)).toBe("");
  });

  it("leaves the hole untouched when it is not a GIR or has no miss", () => {
    const miss = toggleApproach(setCount(emptyHole(), "shotsToGreen", 3), "left");
    expect(clearApproachIfGir(4, miss)).toBe(miss);
    const gir = setCount(emptyHole(), "shotsToGreen", 2);
    expect(clearApproachIfGir(4, gir)).toBe(gir);
    // Same shots, longer par: still a miss for par 3, a GIR for par 5.
    expect(clearApproachIfGir(3, miss).approachMiss).toBe("left");
    expect(clearApproachIfGir(5, miss).approachMiss).toBeNull();
  });
});

describe("CSV export", () => {
  it("writes the exact 17-column header (contact last) and one row per hole", () => {
    expect(CSV_HEADER.split(",")).toEqual([
      "date",
      "course",
      "tees",
      "yards",
      "hole",
      "par",
      "score",
      "putts",
      "shots_to_green",
      "penalties",
      "tee_shot",
      "chips",
      "fringe_putts",
      "penalty_details",
      "recovery",
      "approach_miss",
      "contact",
    ]);

    const round = emptyRound(DATE);
    let hole = setTee(emptyHole(), "OB");
    hole = setCount(hole, "swings", 2);
    hole = setCount(hole, "putts", 2);
    hole = setCount(hole, "chips", 1);
    hole = setCount(hole, "fringePutts", 1);
    expect(hole.shotsToGreen).toBe(4);
    hole = addPenalty(hole);
    hole = setPenaltyKind(hole, 0, "lost-drop");
    hole = addPenalty(hole);
    hole = setPenaltyShot(hole, 1, "3rd+");
    hole = setPenaltyKind(hole, 1, "unplayable");
    hole = toggleRecovery(hole, "3rd");
    hole = toggleRecovery(hole, "2nd");
    hole = toggleApproach(hole, "left");
    round.draft[0] = hole;

    const csv = buildCsv(round, course);
    expect(csv.endsWith("\n")).toBe(true);
    const lines = csv.slice(0, -1).split("\n");
    expect(lines).toHaveLength(19);
    expect(lines[0]).toBe(CSV_HEADER);
    expect(lines[1]).toBe(
      "2026-12-12,Pinewoods G&CC Baguio,blue,5557,1,4,11,2,4,5,OB,1,1,tee:OB-drop;2nd:lost-drop;3rd+:unplayable,2nd;3rd,left,",
    );
    expect(lines[1].split(",")).toHaveLength(17);
    expect(lines[2]).toBe("2026-12-12,Pinewoods G&CC Baguio,blue,5557,2,4,0,0,0,0,,0,0,,0,,");
    expect(lines[2].split(",")).toHaveLength(17);
    expect(lines[10].startsWith("2026-12-12,Pinewoods G&CC Baguio,blue,5557,10,5,")).toBe(true);

    const gir = toggleApproach(setCount(setTee(emptyHole(), "F"), "shotsToGreen", 2), "right");
    round.draft[1] = gir;
    const girLine = buildCsv(round, course).slice(0, -1).split("\n")[2];
    expect(girLine.endsWith(",0,,")).toBe(true); // approach_miss blank (GIR), contact blank
    expect(penaltyDetails(gir)).toBe("");
    expect(recoveryCsv(gir)).toBe("0");
  });
});

describe("dates and storage", () => {
  it("uses the local calendar date", () => {
    expect(todayLocal(new Date(2026, 11, 12))).toBe("2026-12-12");
    expect(todayLocal(new Date(2026, 0, 5))).toBe("2026-01-05");
  });

  it("round-trips a full draft and ignores junk", () => {
    const store = memory();
    const round = emptyRound(DATE);
    round.current = 7;
    round.draft[7] = stepScore(setTeeObMode(setTee(setCount(emptyHole(), "shotsToGreen", 4), "OB"), "OB-retee"), 1);
    expect(saveState(round, store)).toBe(true);
    expect(store.getItem(STORAGE_KEY)).toContain("\"v\":1");

    const loaded = loadState(store, DATE);
    expect(loaded).toEqual(round);
    expect(showSmartHint(loaded!.draft[7])).toBe(true);

    expect(parseRound("not json", DATE)).toBeNull();
    expect(parseRound(JSON.stringify({ v: 1, draft: [] }), DATE)).toBeNull();
    expect(loadState(memory(), DATE)).toBeNull();

    const odd = parseRound(
      JSON.stringify({
        v: 1,
        courseId: "missing",
        date: "nope",
        current: 40,
        draft: Array.from({ length: 18 }, () => ({ tee: "nope", shotsToGreen: 2 })),
      }),
      DATE,
    );
    expect(odd?.courseId).toBe("pinewoods");
    expect(odd?.date).toBe(DATE);
    expect(odd?.current).toBe(0);
    expect(odd?.draft[0].tee).toBeNull();
    expect(odd?.draft[0].shotsToGreen).toBe(2);
    expect(odd?.draft[0].score).toBe(2);

    clearState(store);
    expect(loadState(store, DATE)).toBeNull();
  });
});

function otherStrokes(hole: HoleDraft): number {
  return totalPenalties(hole) - teePenalty(hole).strokes;
}

describe("needs attention (entries but no shots to green)", () => {
  it("flags the QA repro: 2 shots + 2 putts, then shots lowered back to 0", () => {
    let hole = setCount(setCount(emptyHole(), "shotsToGreen", 2), "putts", 2);
    expect(hole.score).toBe(4);
    expect(needsAttention(hole)).toBe(false);
    hole = setCount(hole, "shotsToGreen", 0);
    expect(hole.score).toBe(2);
    expect(isPlayed(hole)).toBe(false);
    expect(needsAttention(hole)).toBe(true);
    expect(needsScore(hole)).toBe(false);
  });

  it("covers every kind of entry, but not an empty hole or the remembered OB mode", () => {
    expect(needsAttention(emptyHole())).toBe(false);
    expect(needsAttention({ ...emptyHole(), teeObMode: "OB-retee" })).toBe(false);
    expect(needsAttention(setCount(emptyHole(), "putts", 1))).toBe(true);
    // v4: chips / fringe putts are shots to green, so they make the hole played. A v1-v3 hole
    // with chips or fringe putts but 0 shots to green still needs attention after migration.
    const legacy = (partial: object) => normalizeHole({ ...emptyHole(), swings: undefined, ...partial });
    expect(needsAttention(legacy({ chips: 1 }))).toBe(true);
    expect(needsAttention(legacy({ fringePutts: 1 }))).toBe(true);
    expect(needsAttention(addPenalty(emptyHole()))).toBe(true);
    expect(needsAttention(toggleRecovery(emptyHole(), "2nd"))).toBe(true);
    expect(needsAttention(toggleApproach(emptyHole(), "short"))).toBe(true);
    for (const tee of ["F", "L", "R", "B", "H", "OB", "-"] as const) {
      expect(needsAttention(setTee(emptyHole(), tee))).toBe(true);
    }
    // Played holes are never "needs attention" (a score-0 played hole is needsScore instead).
    expect(needsAttention(setCount(setCount(emptyHole(), "shotsToGreen", 1), "putts", 1))).toBe(false);
  });

  it("keeps flagged holes out of the summary totals", () => {
    const round = emptyRound(DATE);
    round.draft[0] = setCount(setCount(setCount(emptyHole(), "shotsToGreen", 2), "putts", 2), "shotsToGreen", 0);
    const summary = summarize(round, course);
    expect(summary.holesEntered).toBe(0);
    expect(summary.holesScored).toBe(0);
    expect(summary.score).toBe(0);
    expect(summary.putts).toBe(0);
  });

  it("Clear this hole gives back an empty hole", () => {
    expect(clearHole()).toEqual(emptyHole());
    expect(needsAttention(clearHole())).toBe(false);
  });

  // Owner decision: a flagged half-filled hole exports a BLANK score; nothing else changes.
  const prefix = (index: number) =>
    `${DATE},${course.csvName},${course.tees},${course.yards},${index + 1},${course.pars[index]}`;
  /** The pre-change row rule: score always String(hole.score). Plus the v6 contact column (blank here). */
  const oldRow = (index: number, hole: HoleDraft) =>
    [
      prefix(index),
      String(hole.score),
      String(hole.putts),
      String(hole.shotsToGreen),
      String(totalPenalties(hole)),
      hole.tee ?? "",
      String(hole.chips),
      String(hole.fringePutts),
      penaltyDetails(hole),
      recoveryCsv(hole),
      approachMissCsv(course.pars[index], hole),
      "",
    ].join(",");

  it("exports a blank score for a putts-only hole (putts 3, no shots to green)", () => {
    const round = emptyRound(DATE);
    round.draft[0] = setCount(emptyHole(), "putts", 3);
    expect(round.draft[0].score).toBe(3);
    expect(needsAttention(round.draft[0])).toBe(true);
    const rows = buildCsv(round, course).split("\n");
    expect(rows[1]).toBe(`${prefix(0)},,3,0,0,,0,0,,0,,`);
    expect(rows[1].split(",")).toHaveLength(17);
    expect(rows[1].split(",")[6]).toBe("");
  });

  it("exports a blank score for a penalty-only hole (tee OB or an added penalty)", () => {
    const round = emptyRound(DATE);
    round.draft[0] = addPenalty(emptyHole());
    round.draft[1] = setTee(emptyHole(), "OB");
    const rows = buildCsv(round, course).split("\n");
    expect(rows[1].split(",")[6]).toBe("");
    expect(rows[2].split(",")[6]).toBe("");
    // Every other column is exactly what the old rule wrote.
    for (const [row, index] of [[rows[1], 0], [rows[2], 1]] as const) {
      const now = row.split(",");
      const before = oldRow(index, round.draft[index]).split(",");
      expect(now).toHaveLength(17);
      expect([...now.slice(0, 6), ...now.slice(7)]).toEqual([...before.slice(0, 6), ...before.slice(7)]);
    }
    expect(rows[1]).toBe(`${prefix(0)},,0,0,1,,0,0,${penaltyDetails(round.draft[0])},0,,`);
    expect(rows[2].split(",")[10]).toBe("OB");
  });

  it("exports a blank score for a score-only hole (score typed, no shots to green) and keeps it flagged", () => {
    const round = emptyRound(DATE);
    round.draft[0] = stepScore(emptyHole(), 5);
    expect(round.draft[0].score).toBe(5);
    expect(round.draft[0].shotsToGreen).toBe(0);
    expect(needsAttention(round.draft[0])).toBe(true);
    const rows = buildCsv(round, course).split("\n");
    expect(rows[1]).toBe(`${prefix(0)},,0,0,0,,0,0,,0,,`);
  });

  it("keeps every other column of a flagged row unchanged", () => {
    // A v1-v3 hole: chips and fringe putts but 0 shots to green.
    let hole = normalizeHole({ ...emptyHole(), swings: undefined, chips: 1, fringePutts: 1 });
    hole = setTee(hole, "L");
    hole = setCount(hole, "putts", 2);
    hole = toggleRecovery(hole, "2nd");
    hole = addPenalty(hole);
    expect(needsAttention(hole)).toBe(true);
    const round = emptyRound(DATE);
    round.draft[4] = hole;
    const now = buildCsv(round, course).split("\n")[5].split(",");
    const before = oldRow(4, hole).split(",");
    expect(now[6]).toBe("");
    expect(before[6]).not.toBe("");
    expect([...now.slice(0, 6), ...now.slice(7)]).toEqual([...before.slice(0, 6), ...before.slice(7)]);
  });

  it("still exports score 0 for a fully empty hole, and the first 16 header columns are unchanged", () => {
    const csv = buildCsv(emptyRound(DATE), course);
    const rows = csv.slice(0, -1).split("\n");
    expect(rows).toHaveLength(19);
    expect(rows[0]).toBe(CSV_HEADER);
    expect(CSV_HEADER).toBe(
      "date,course,tees,yards,hole,par,score,putts,shots_to_green,penalties,tee_shot,chips,fringe_putts,penalty_details,recovery,approach_miss,contact",
    );
    for (let i = 0; i < 18; i += 1) {
      expect(rows[i + 1]).toBe(`${prefix(i)},0,0,0,0,,0,0,,0,,`);
    }
  });

  it("exports a fully played 18-hole round exactly as before (score-0 played hole included)", () => {
    const round = emptyRound(DATE);
    const tees = ["F", "L", "R", "B", "H", "OB", "-"] as const;
    for (let i = 0; i < 18; i += 1) {
      let hole = setTee(emptyHole(), tees[i % tees.length]);
      hole = setCount(hole, "shotsToGreen", 1 + (i % 4));
      hole = setCount(hole, "putts", 1 + (i % 3)); // v4 round 2: a 0-putt hole is flagged, see needsPutts
      if (i % 5 === 0) hole = setCount(hole, "chips", 1);
      if (i % 6 === 0) hole = addPenalty(hole);
      if (i % 7 === 0) hole = toggleRecovery(hole, "2nd");
      if (i % 4 === 3) hole = toggleApproach(hole, "short");
      round.draft[i] = hole;
    }
    round.draft[17] = stepScore(round.draft[17], -round.draft[17].score);
    expect(round.draft[17].score).toBe(0);
    expect(round.draft.every((hole) => isPlayed(hole) && !needsAttention(hole))).toBe(true);
    const expected = `${CSV_HEADER}\n${round.draft.map((hole, i) => oldRow(i, hole)).join("\n")}\n`;
    expect(buildCsv(round, course)).toBe(expected);
  });
});
