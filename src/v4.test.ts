import { describe, expect, it } from "vitest";
import {
  COURSES,
  courseFormFrom,
  courseFromBuiltin,
  courseFromCustom,
  csvSafe,
  customFromForm,
  cyclePar,
  emptyCourseForm,
  missingText,
  parTotal,
  teesCsv,
  validateCourseForm,
  validateStart,
} from "./courses";
import { LEGACY_CSV as LEGACY_CSV_16, LEGACY_SAVED_ROUND } from "./fixtures/legacy-round";

/**
 * The live version's CSV for the legacy round, with the v6 "contact" column appended: the first
 * 16 columns byte-for-byte as before, contact blank on every row (the round has no contact data).
 */
const LEGACY_CSV = LEGACY_CSV_16.slice(0, -1)
  .split("\n")
  .map((line, i) => (i === 0 ? `${line},contact` : `${line},`))
  .join("\n")
  .concat("\n");
import { canRedo, canUndo, createHistory, record, redo, replacePresent, undo } from "./history";
import {
  addPenalty,
  buildCsv,
  clearHole,
  emptyHole,
  emptyRound,
  formulaScore,
  countsAsPlayed,
  girState,
  girSwings,
  holedOut,
  isPlayed,
  mismatchMessage,
  needsAttention,
  needsPutts,
  normalizeHole,
  roundHasEntries,
  setCount,
  setPenaltyKind,
  setTeeObMode,
  shownSwings,
  startSwings,
  stepCount,
  stepScore,
  stepSwings,
  summarize,
  tapGir,
  tapTee,
  todayManila,
  totalPenalties,
  useCalculatedScore,
} from "./logic";
import {
  COURSES_KEY,
  loadCustomCourses,
  loadState,
  parseRound,
  saveCustomCourses,
  saveState,
  STORAGE_KEY,
  upsertCustomCourse,
  type StorageLike,
} from "./storage";
import type { HoleDraft, RoundState } from "./types";
import { girButtonOn, holesToCheck, nineLabels, scoreToPar, shouldCheckBeforeLeaving, attentionMessage, holeTone } from "./flow";

const pinewoods = COURSES[0];
const DATE = "2026-12-15";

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

function row(state: RoundState, index: number): string[] {
  return buildCsv(state, state.course).split("\n")[index + 1].split(",");
}

describe("migration of a round saved by the live version (071dd7c)", () => {
  it("loads and resumes with a byte-identical CSV", () => {
    const state = parseRound(LEGACY_SAVED_ROUND, DATE)!;
    expect(state).not.toBeNull();
    expect(state.courseId).toBe("pinewoods");
    expect(state.course.csvName).toBe("Pinewoods G&CC Baguio");
    expect(state.current).toBe(8);
    expect(buildCsv(state, state.course)).toBe(LEGACY_CSV);
  });

  it("derives swings = max(0, shots to green − chips − fringe putts)", () => {
    const state = parseRound(LEGACY_SAVED_ROUND, DATE)!;
    expect(state.draft[0]).toMatchObject({ shotsToGreen: 4, swings: 4, swingsSet: true });
    expect(state.draft[2]).toMatchObject({ shotsToGreen: 4, chips: 1, fringePutts: 1, swings: 2 });
    // Hole 4: old shots to green 1 is below chips 2 + fringe putts 1. Swings 0, shots to green kept.
    expect(state.draft[3]).toMatchObject({ shotsToGreen: 1, chips: 2, fringePutts: 1, swings: 0 });
    // Untouched holes stay fresh.
    expect(state.draft[12]).toEqual(emptyHole());
  });

  it("keeps the old shots to green until swings, chips or fringe putts are edited", () => {
    const state = parseRound(LEGACY_SAVED_ROUND, DATE)!;
    const odd = state.draft[3];
    expect(setCount(odd, "putts", 3).shotsToGreen).toBe(1);
    expect(tapTee(4, odd, "F").shotsToGreen).toBe(1); // swingsSet already: no par − 2 bump
    expect(stepCount(odd, "chips", 1).shotsToGreen).toBe(0 + 3 + 1);
  });

  it("saves and reloads a migrated round with the same CSV, and the save only adds fields", () => {
    const store = memory();
    const state = parseRound(LEGACY_SAVED_ROUND, DATE)!;
    expect(saveState(state, store)).toBe(true);
    const saved = JSON.parse(store.getItem(STORAGE_KEY)!);
    const old = JSON.parse(LEGACY_SAVED_ROUND);
    expect(saved.v).toBe(1);
    for (const key of Object.keys(old)) expect(saved).toHaveProperty(key);
    for (const key of Object.keys(old.draft[0])) expect(saved.draft[0]).toHaveProperty(key);
    const again = loadState(store, DATE)!;
    expect(buildCsv(again, again.course)).toBe(LEGACY_CSV);
    expect(again).toEqual(state);
  });

  it("never throws on malformed data", () => {
    const junk = [
      "",
      "null",
      "[]",
      "{",
      JSON.stringify({ v: 2, draft: [] }),
      JSON.stringify({ v: 1, draft: "x" }),
      JSON.stringify({ v: 1, draft: Array(18).fill(null) }),
      JSON.stringify({ v: 1, draft: Array(18).fill({ swings: "x", shotsToGreen: NaN, chips: -4, penalties: "x" }) }),
      JSON.stringify({ v: 1, draft: Array(18).fill({}), course: { name: 5, pars: [1] } }),
      JSON.stringify({ v: 1, draft: Array(18).fill({}), course: { name: "X", tees: "", pars: Array(18).fill(4) } }),
    ];
    for (const raw of junk) {
      expect(() => parseRound(raw, DATE)).not.toThrow();
      const state = parseRound(raw, DATE);
      if (state) {
        expect(state.course).toEqual(pinewoods);
        expect(state.draft.every((hole) => typeof hole.swings === "number")).toBe(true);
      }
    }
    const bad = { getItem: () => { throw new Error("blocked"); }, setItem: () => {}, removeItem: () => {} };
    expect(loadState(bad, DATE)).toBeNull();
    expect(loadCustomCourses(bad)).toEqual([]);
  });

  it("loads a v4 round with its course snapshot even if that course no longer exists", () => {
    const custom = courseFromCustom({
      id: "c-1",
      name: "Camp John Hay, Baguio",
      teeName: "White",
      yards: null,
      rating: 69.1,
      slope: 121,
      pars: Array(18).fill(4),
    });
    const round = emptyRound(DATE, custom);
    round.draft[0] = tapTee(4, emptyHole(), "F");
    const store = memory();
    saveState(round, store);
    const loaded = loadState(store, DATE)!;
    expect(loaded.courseId).toBe("c-1");
    expect(loaded.course).toEqual(custom);
    expect(buildCsv(loaded, loaded.course)).toBe(buildCsv(round, custom));
  });
});

describe("Rule A: full swings -> shots to green", () => {
  it("shots to green = swings + chips + fringe putts, penalties not included", () => {
    let hole = setCount(emptyHole(), "swings", 3);
    hole = setCount(hole, "chips", 1);
    hole = setCount(hole, "fringePutts", 1);
    hole = addPenalty(hole);
    expect(hole.shotsToGreen).toBe(5);
    expect(totalPenalties(hole)).toBe(1);
    expect(isPlayed(hole)).toBe(true);
  });

  it("a fresh hole stores swings 0 and shows par − 2 as a suggestion", () => {
    const hole = emptyHole();
    expect(hole.swings).toBe(0);
    expect(hole.swingsSet).toBe(false);
    expect(shownSwings(4, hole)).toBe(2);
    expect(shownSwings(5, hole)).toBe(3);
    expect(shownSwings(3, hole)).toBe(1);
    // An empty hole exports exactly as before.
    const round = emptyRound(DATE);
    expect(row(round, 0).join(",")).toBe(`${DATE},Pinewoods G&CC Baguio,blue,5557,1,4,0,0,0,0,,0,0,,0,,`);
  });

  it("the first tee shot tap starts swings at par − 2", () => {
    const hole = tapTee(4, emptyHole(), "F");
    expect(hole).toMatchObject({ tee: "F", swings: 2, swingsSet: true, shotsToGreen: 2, score: 2 });
    expect(tapTee(5, emptyHole(), "-").swings).toBe(3);
    expect(tapTee(3, emptyHole(), "-").swings).toBe(1);
    // A second tee tap does not touch swings.
    const changed = tapTee(4, setCount(hole, "swings", 4), "L");
    expect(changed.swings).toBe(4);
  });

  it("the first swings +/− starts at par − 2, then applies the step", () => {
    expect(stepSwings(4, emptyHole(), 1).swings).toBe(3);
    expect(stepSwings(4, emptyHole(), -1).swings).toBe(1);
    expect(stepSwings(5, emptyHole(), 1).swings).toBe(4);
    const once = stepSwings(4, emptyHole(), 1);
    expect(stepSwings(4, once, 1).swings).toBe(4);
    // Down to 0 by hand stays 0; a later tee tap does not bump it again.
    const zero = stepSwings(3, emptyHole(), -1);
    expect(zero.swings).toBe(0);
    expect(tapTee(3, zero, "F").swings).toBe(0);
  });

  it("GIR sets swings so shots to green = par − 2", () => {
    expect(tapGir(4, emptyHole())).toMatchObject({ swings: 2, shotsToGreen: 2 });
    expect(tapGir(5, emptyHole())).toMatchObject({ swings: 3, shotsToGreen: 3 });
    const chipped = setCount(setCount(emptyHole(), "chips", 1), "putts", 1);
    expect(tapGir(5, chipped)).toMatchObject({ swings: 2, shotsToGreen: 3 });
    expect(girState(5, tapGir(5, chipped))).toBe("hit");
    // Never below one swing.
    expect(tapGir(3, setCount(emptyHole(), "chips", 2)).swings).toBe(1);
  });

  it("L3: on a penalty hole GIR sets swings so swings + chips + fringe putts + penalties = par − 2", () => {
    // Par 5, Fairway, hazard +1 on the 2nd: target 5 − 2 − 1 = 2 swings, and it counts as a GIR.
    const hazard5 = addPenalty(tapTee(5, emptyHole(), "F"));
    expect(totalPenalties(hazard5)).toBe(1);
    expect(girSwings(5, hazard5)).toBe(2);
    const tapped = tapGir(5, hazard5);
    expect(tapped).toMatchObject({ swings: 2, shotsToGreen: 2 });
    expect(girState(5, tapped)).toBe("hit");
    expect(girButtonOn(5, tapped)).toBe(true);
    // 3 swings with the hazard is not a GIR and the button is not lit.
    const three = setCount(hazard5, "swings", 3);
    expect(girState(5, three)).toBe("miss");
    expect(girButtonOn(5, three)).toBe(false);
    // Chips count in shots to green: par 5, hazard +1, 1 chip -> 1 swing.
    expect(girSwings(5, setCount(hazard5, "chips", 1))).toBe(1);
    // Par 4, OB drop +2: 4 − 2 − 2 = 0 -> no GIR possible, button hidden, tap changes nothing.
    const obDrop = tapTee(4, emptyHole(), "OB");
    expect(totalPenalties(obDrop)).toBe(2);
    expect(girSwings(4, obDrop)).toBeNull();
    expect(tapGir(4, obDrop)).toBe(obDrop);
    // Par 4, tee hazard +1 -> 1 swing, a GIR.
    const tee4 = tapTee(4, emptyHole(), "H");
    expect(girSwings(4, tee4)).toBe(1);
    expect(girState(4, tapGir(4, tee4))).toBe("hit");
    // Par 3 with any penalty: no GIR possible.
    expect(girSwings(3, tapTee(3, emptyHole(), "H"))).toBeNull();
    // OB re-tee +1 on a par 4: 1 swing.
    expect(girSwings(4, setTeeObMode(obDrop, "OB-retee"))).toBe(1);
    // No penalty: unchanged (par − 2 − chips − fringe putts, never below 1).
    expect(girSwings(4, emptyHole())).toBe(2);
    expect(girSwings(3, setCount(emptyHole(), "chips", 2))).toBe(1);
  });

  it("clearing the hole goes back to the fresh state", () => {
    const hole = clearHole();
    expect(hole).toEqual(emptyHole());
    expect(hole.swingsSet).toBe(false);
    expect(tapTee(4, hole, "F").swings).toBe(2);
  });

  it("never bumps swings or shots to green on OB re-tee or any penalty", () => {
    let hole = tapTee(4, emptyHole(), "OB");
    expect(hole.swings).toBe(2);
    hole = setTeeObMode(hole, "OB-retee");
    expect(hole.swings).toBe(2);
    expect(hole.shotsToGreen).toBe(2);
    hole = addPenalty(hole);
    for (const kind of ["hazard", "unplayable", "OB-drop", "OB-retee", "lost-drop", "lost-rehit"] as const) {
      hole = setPenaltyKind(hole, 0, kind);
      expect(hole.swings).toBe(2);
      expect(hole.shotsToGreen).toBe(2);
    }
  });
});

describe("Tiger's par-4 examples", () => {
  it("OB re-tee: OB swing, re-tee, approach = 3 swings, +1, 2 putts -> 6", () => {
    let hole = tapTee(4, emptyHole(), "OB");
    hole = setTeeObMode(hole, "OB-retee");
    hole = stepSwings(4, hole, 1); // Drey taps the re-tee swing himself
    hole = setCount(hole, "putts", 2);
    expect(hole).toMatchObject({ swings: 3, shotsToGreen: 3, score: 6, scoreManual: false });
    const round = emptyRound(DATE);
    round.draft[0] = hole;
    expect(row(round, 0).join(",")).toBe(`${DATE},Pinewoods G&CC Baguio,blue,5557,1,4,6,2,3,1,OB,0,0,tee:OB-retee,0,,`);
  });

  it("OB drop: OB swing, approach from the drop = 2 swings, +2, 2 putts -> 6", () => {
    let hole = tapTee(4, emptyHole(), "OB"); // drop is the default
    hole = setCount(hole, "putts", 2);
    expect(hole).toMatchObject({ teeObMode: "OB-drop", swings: 2, shotsToGreen: 2, score: 6 });
    const round = emptyRound(DATE);
    round.draft[0] = hole;
    expect(row(round, 0).join(",")).toBe(`${DATE},Pinewoods G&CC Baguio,blue,5557,1,4,6,2,2,2,OB,0,0,tee:OB-drop,0,,`);
  });
});

describe("Rule B: score", () => {
  it("is calculated automatically, can be overridden, and flags the difference", () => {
    let hole = tapTee(4, emptyHole(), "F");
    hole = setCount(hole, "putts", 2);
    expect(hole.score).toBe(4);
    expect(mismatchMessage(hole)).toBeNull();
    hole = stepScore(hole, 1);
    expect(hole.score).toBe(5);
    expect(hole.scoreManual).toBe(true);
    expect(mismatchMessage(hole)).toContain("4");
    // CSV exports the shown score.
    const round = emptyRound(DATE);
    round.draft[0] = hole;
    expect(row(round, 0)[6]).toBe("5");
    hole = useCalculatedScore(hole);
    expect(hole.score).toBe(formulaScore(hole));
    expect(mismatchMessage(hole)).toBeNull();
  });

  it("keeps the B2 rule: a needs-checking hole exports a blank score", () => {
    const round = emptyRound(DATE);
    round.draft[0] = setCount(emptyHole(), "putts", 2);
    expect(needsAttention(round.draft[0])).toBe(true);
    expect(row(round, 0)[6]).toBe("");
  });
});

describe("Rule C: up-and-downs X/Y", () => {
  const hole = (swings: number, chips: number, putts: number, extra: Partial<HoleDraft> = {}): HoleDraft => {
    let h = setCount(setCount(setCount(emptyHole(), "swings", swings), "chips", chips), "putts", putts);
    if (extra.penalties) h = { ...h, penalties: extra.penalties };
    return normalizeHole(h);
  };

  it("chance = green missed + chips/fringe putts >= 1; save = chips + fringe putts + putts <= 2", () => {
    const round = emptyRound(DATE); // pars 4 4 4 4 4 3 5 ...
    round.draft[0] = hole(2, 1, 1); // miss (3 to green), 1 chip + 1 putt -> saved (score 4)
    round.draft[1] = hole(2, 1, 2); // miss, 1 chip + 2 putts -> chance only
    round.draft[2] = hole(2, 0, 2); // GIR hit -> not a chance
    round.draft[3] = hole(3, 0, 1); // miss, no chip or fringe putt -> not a chance
    round.draft[4] = stepScore(hole(3, 1, 1), -5); // played, score 0 (flagged) -> not counted
    round.draft[5] = hole(1, 0, 2, { penalties: [{ shot: "2nd", kind: "hazard" }] }); // miss via penalty, no chip
    round.draft[6] = setCount(emptyHole(), "putts", 2); // not played
    const summary = summarize(round, pinewoods);
    expect(summary.upAndDownAttempts).toBe(2);
    expect(summary.upAndDowns).toBe(1);
  });

  it("Tiger's example: par 4, 3 swings, 1 chip, 1 putt = 5 is a save", () => {
    const round = emptyRound(DATE);
    round.draft[0] = hole(3, 1, 1);
    expect(round.draft[0].score).toBe(5);
    const summary = summarize(round, pinewoods);
    expect([summary.upAndDowns, summary.upAndDownAttempts]).toEqual([1, 1]);
  });

  it("a score above par can still be a save; a fringe putt is a chance too", () => {
    const round = emptyRound(DATE);
    round.draft[0] = hole(4, 1, 1, { penalties: [{ shot: "2nd", kind: "hazard" }] }); // 4+1+1+1 = 7 on a par 4
    round.draft[1] = normalizeHole(setCount(setCount(setCount(emptyHole(), "swings", 3), "fringePutts", 1), "putts", 1));
    const summary = summarize(round, pinewoods);
    expect(round.draft[0].score).toBe(7);
    expect([summary.upAndDowns, summary.upAndDownAttempts]).toEqual([2, 2]);
  });

  it("a chance that is not saved: 2 chips + 1 putt", () => {
    const round = emptyRound(DATE);
    round.draft[0] = hole(2, 2, 1);
    const summary = summarize(round, pinewoods);
    expect([summary.upAndDowns, summary.upAndDownAttempts]).toEqual([0, 1]);
  });

  it("a miss with no chip or fringe putt is not a chance", () => {
    const round = emptyRound(DATE);
    round.draft[0] = hole(4, 0, 2);
    expect([summarize(round, pinewoods).upAndDowns, summarize(round, pinewoods).upAndDownAttempts]).toEqual([0, 0]);
  });

  it("a flagged hole (no putts yet) is not a chance", () => {
    const round = emptyRound(DATE);
    round.draft[0] = hole(2, 1, 0); // missed green, 1 chip, no putts, score not set -> needs checking
    expect(needsAttention(round.draft[0])).toBe(true);
    expect(summarize(round, pinewoods).upAndDownAttempts).toBe(0);
  });

  it("is 0/0 for an empty round", () => {
    const summary = summarize(emptyRound(DATE), pinewoods);
    expect([summary.upAndDowns, summary.upAndDownAttempts]).toEqual([0, 0]);
  });
});

describe("undo / redo / clear history", () => {
  it("records edits, undoes and redoes them, and drops redo after a new edit", () => {
    let h = createHistory(1);
    expect(canUndo(h)).toBe(false);
    h = record(h, 2);
    h = record(h, 3);
    expect(h.present).toBe(3);
    h = undo(h);
    expect(h.present).toBe(2);
    expect(canRedo(h)).toBe(true);
    h = redo(h);
    expect(h.present).toBe(3);
    h = undo(undo(h));
    expect(h.present).toBe(1);
    expect(undo(h)).toBe(h);
    h = record(h, 9);
    expect(canRedo(h)).toBe(false);
    expect(redo(h)).toBe(h);
  });

  it("caps the history at 100 steps", () => {
    let h = createHistory(0);
    for (let i = 1; i <= 150; i += 1) h = record(h, i);
    expect(h.past).toHaveLength(100);
    let steps = 0;
    while (canUndo(h)) {
      h = undo(h);
      steps += 1;
    }
    expect(steps).toBe(100);
    expect(h.present).toBe(50);
  });

  it("moving between holes is not a step", () => {
    let h = createHistory({ n: 1, at: 0 });
    h = record(h, { n: 2, at: 0 });
    h = replacePresent(h, { ...h.present, at: 5 });
    expect(h.past).toHaveLength(1);
    h = undo(h);
    expect(h.present).toEqual({ n: 1, at: 0 });
  });

  it("undo restores a cleared hole and a cleared round", () => {
    const round = emptyRound(DATE);
    round.draft[0] = setCount(tapTee(4, emptyHole(), "F"), "putts", 2);
    round.draft[1] = tapTee(4, emptyHole(), "L");
    let h = createHistory(round);
    const clearedHole = { ...round, draft: round.draft.map((hole, i) => (i === 0 ? clearHole() : hole)) };
    h = record(h, clearedHole);
    expect(h.present.draft[0]).toEqual(emptyHole());
    h = undo(h);
    expect(buildCsv(h.present, h.present.course)).toBe(buildCsv(round, round.course));
    const clearedRound = { ...emptyRound(round.date, round.course), courseId: round.courseId };
    h = record(h, clearedRound);
    expect(roundHasEntries(h.present)).toBe(false);
    h = undo(h);
    expect(h.present).toBe(round);
    expect(roundHasEntries(h.present)).toBe(true);
  });
});

describe("start screen validation", () => {
  it("needs a real date, a course, 18 pars and a tee name", () => {
    expect(validateStart(DATE, pinewoods, "Blue")).toEqual({});
    expect(validateStart("", pinewoods, "Blue").date).toBeTruthy();
    expect(validateStart("2026-02-30", pinewoods, "Blue").date).toBeTruthy();
    expect(validateStart(DATE, null, "Blue").name).toBeTruthy();
    expect(validateStart(DATE, pinewoods, "  ").tee).toBeTruthy();
    expect(validateStart(DATE, pinewoods, ",").tee).toBeTruthy();
    expect(validateStart(DATE, { ...pinewoods, pars: pinewoods.pars.slice(0, 17) }, "Blue").pars).toBeTruthy();
  });

  it("checks the typed-in course form", () => {
    const form = emptyCourseForm();
    expect(form.pars).toEqual(Array(18).fill(4));
    expect(parTotal(form.pars)).toBe(72);
    let errors = validateCourseForm(form);
    expect(errors.name).toBeTruthy();
    expect(errors.tee).toBeTruthy();
    expect(errors.pars).toBeUndefined();
    errors = validateCourseForm({ ...form, name: "Baguio CC", teeName: "White" });
    expect(errors).toEqual({});
    expect(validateCourseForm({ ...form, name: "A", teeName: "B", yards: "abc" }).yards).toBeTruthy();
    expect(validateCourseForm({ ...form, name: "A", teeName: "B", yards: "6100.5" }).yards).toBeTruthy();
    expect(validateCourseForm({ ...form, name: "A", teeName: "B", rating: "70.4", slope: "131" })).toEqual({});
    expect(validateCourseForm({ ...form, name: "A", teeName: "B", slope: "300" }).slope).toBeTruthy();
    expect(validateCourseForm({ ...form, name: "A", teeName: "B", pars: Array(17).fill(4) }).pars).toBeTruthy();
  });

  it("par cells cycle 4 -> 5 -> 3 -> 4", () => {
    expect(cyclePar(4)).toBe(5);
    expect(cyclePar(5)).toBe(3);
    expect(cyclePar(3)).toBe(4);
  });
});

describe("custom courses", () => {
  const form = {
    ...emptyCourseForm(),
    name: "  Baguio Country Club,  Baguio ",
    teeName: " White, Men ",
    yards: "6012",
    rating: "70.2",
    slope: "128",
  };
  form.pars = form.pars.map((par, i) => (i === 3 ? 3 : i === 7 ? 5 : par));

  it("saves, loads and edits a course", () => {
    const store = memory();
    const course = customFromForm(form, "c-100")!;
    expect(course).toEqual({
      id: "c-100",
      name: "Baguio Country Club, Baguio",
      teeName: "White, Men",
      yards: 6012,
      rating: 70.2,
      slope: 128,
      pars: form.pars,
    });
    expect(saveCustomCourses(upsertCustomCourse([], course), store)).toBe(true);
    expect(store.getItem(COURSES_KEY)).toBeTruthy();
    const loaded = loadCustomCourses(store);
    expect(loaded).toEqual([course]);

    const edit = { ...courseFormFrom(loaded[0]), slope: "", yards: "" };
    expect(edit.id).toBe("c-100");
    const edited = customFromForm(edit, "ignored")!;
    expect(edited.id).toBe("c-100");
    const list = upsertCustomCourse(loaded, edited);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ slope: null, yards: null, rating: 70.2 });
    expect(customFromForm({ ...form, name: "" }, "x")).toBeNull();
  });

  it("skips junk in saved courses", () => {
    const store = memory();
    store.setItem(COURSES_KEY, JSON.stringify({ v: 1, courses: [null, { id: "x" }, { id: "y", name: "Y", teeName: "T", pars: Array(18).fill(4) }] }));
    expect(loadCustomCourses(store).map((c) => c.id)).toEqual(["y"]);
    store.setItem(COURSES_KEY, "nope");
    expect(loadCustomCourses(store)).toEqual([]);
  });

  it("a round keeps its own course snapshot when the saved course is edited later", () => {
    const course = customFromForm(form, "c-100")!;
    const round = emptyRound(DATE, courseFromCustom(course));
    const before = buildCsv(round, round.course);
    course.pars[0] = 5;
    course.name = "Renamed";
    expect(buildCsv(round, round.course)).toBe(before);
    expect(round.course.pars[0]).toBe(4);
  });
});

describe("CSV course / tees / yards values", () => {
  it("built-in Pinewoods with the default Blue tees is unchanged", () => {
    const course = courseFromBuiltin(pinewoods, "Blue");
    expect(course).toEqual(pinewoods);
    expect(row(emptyRound(DATE, course), 0).slice(0, 4)).toEqual([DATE, "Pinewoods G&CC Baguio", "blue", "5557"]);
    expect(courseFromBuiltin(pinewoods, " BLUE ").yards).toBe(5557);
  });

  it("built-in with another tee name: tees from the name, yards left blank", () => {
    const course = courseFromBuiltin(pinewoods, "White");
    expect(row(emptyRound(DATE, course), 0).slice(0, 4)).toEqual([DATE, "Pinewoods G&CC Baguio", "white", ""]);
  });

  it("custom course: commas removed, tee lowercased, yards or blank; rating/slope never exported", () => {
    const course = courseFromCustom({
      id: "c-1",
      name: "Baguio Country Club, Baguio",
      teeName: " White, Men ",
      yards: 6012,
      rating: 70.2,
      slope: 128,
      pars: Array(18).fill(4),
    });
    const csv = buildCsv(emptyRound(DATE, course), course);
    expect(csv.split("\n")[1]).toBe(`${DATE},Baguio Country Club Baguio,white men,6012,1,4,0,0,0,0,,0,0,,0,,`);
    expect(csv).not.toContain("70.2");
    expect(csv).not.toContain("128");
    const noYards = courseFromCustom({ ...course, teeName: "Red", yards: null, rating: null, slope: null } as never);
    expect(row(emptyRound(DATE, noYards), 0).slice(1, 4)).toEqual(["Baguio Country Club Baguio", "red", ""]);
    expect(row(emptyRound(DATE, noYards), 0)).toHaveLength(17);
    expect(csvSafe("a,b,,c")).toBe("abc");
    expect(teesCsv("  Blue ")).toBe("blue");
  });
});

describe("Manila default date", () => {
  it("uses UTC+8 whatever the device zone", () => {
    expect(todayManila(new Date("2026-12-14T15:59:59Z"))).toBe("2026-12-14");
    expect(todayManila(new Date("2026-12-14T16:00:00Z"))).toBe("2026-12-15");
    expect(todayManila(new Date("2026-12-31T16:30:00Z"))).toBe("2027-01-01");
    expect(todayManila(new Date("2024-02-28T20:00:00Z"))).toBe("2024-02-29");
  });
});

describe("start swings helper", () => {
  it("is a no-op once swings are set", () => {
    const hole = setCount(emptyHole(), "swings", 5);
    expect(startSwings(4, hole)).toBe(hole);
  });
});

describe("B1: a played hole with no putts needs checking", () => {
  const rowOf = (round: RoundState, i: number) => buildCsv(round, round.course).split("\n")[i + 1].split(",");

  it("tee tap only: 2 swings, 0 putts is flagged, not an eagle", () => {
    const hole = tapTee(4, emptyHole(), "F");
    expect(hole.score).toBe(2);
    expect(isPlayed(hole)).toBe(true);
    expect(needsPutts(hole)).toBe(true);
    expect(needsAttention(hole)).toBe(true);
    expect(countsAsPlayed(hole)).toBe(false);
    const round = emptyRound(DATE);
    round.draft[0] = hole;
    expect(scoreToPar(round, pinewoods).thru).toBe(0);
    expect(holesToCheck(round)).toEqual({ needsScore: 0, needsAttention: 1, total: 1 });
    expect(holeTone(hole, 4)).toBe("empty");
    expect(shouldCheckBeforeLeaving(round, 1)?.kind).toBe("attention");
    expect(attentionMessage(1, hole)).toBe(
      "Hole 1 has 2 shots but no putts yet. Add putts, or type the score yourself if you holed out.",
    );
  });

  it("GIR only and swings only are flagged too", () => {
    expect(needsAttention(tapGir(4, emptyHole()))).toBe(true);
    expect(needsAttention(stepSwings(4, emptyHole(), 1))).toBe(true);
    expect(needsAttention(setCount(emptyHole(), "swings", 1))).toBe(true);
  });

  it("adding putts clears the flag", () => {
    const hole = stepCount(tapTee(4, emptyHole(), "F"), "putts", 2);
    expect(needsAttention(hole)).toBe(false);
    expect(hole.score).toBe(4);
    expect(hole.scoreManual).toBe(false);
  });

  it("setting the score by hand (or I holed out) clears it, and later edits follow the formula", () => {
    let hole = stepScore(stepScore(tapTee(4, emptyHole(), "F"), 1), -1); // + then -: back to 2, typed
    expect(hole.score).toBe(2);
    expect(hole.scoreManual).toBe(true);
    expect(needsAttention(hole)).toBe(false);
    expect(mismatchMessage(hole)).toBeNull();
    expect(stepScore(tapTee(4, emptyHole(), "F"), 1).scoreManual).toBe(true); // 3: a mismatch, not this flag
    expect(needsPutts(stepScore(tapTee(4, emptyHole(), "F"), 1))).toBe(false);

    let chipIn = holedOut(stepCount(tapTee(4, emptyHole(), "L"), "chips", 1));
    expect(chipIn.score).toBe(3);
    expect(needsAttention(chipIn)).toBe(false);
    // A confirmed hole-out follows the formula on later edits...
    chipIn = stepSwings(4, chipIn, 1);
    expect(chipIn.score).toBe(4);
    expect(needsAttention(chipIn)).toBe(false);
    // ...and adding putts turns it into a normal hole.
    hole = stepCount(hole, "putts", 1);
    expect(hole.score).toBe(3);
    expect(hole.scoreManual).toBe(false);
    expect(mismatchMessage(hole)).toBeNull();
    // A confirmed hole-out survives a reload.
    expect(normalizeHole(JSON.parse(JSON.stringify(chipIn)))).toEqual(chipIn);
    // Holed out does nothing on a hole with putts.
    expect(holedOut(hole)).toBe(hole);
  });

  it("a kept flagged hole exports a blank score; other columns as entered", () => {
    const round = emptyRound(DATE);
    round.draft[0] = tapTee(4, emptyHole(), "F");
    const row = rowOf(round, 0);
    expect(row).toHaveLength(17);
    expect(row[6]).toBe("");
    expect(row.slice(7, 12)).toEqual(["0", "2", "0", "F", "0"]);
    round.draft[0] = holedOut(round.draft[0]);
    expect(rowOf(round, 0)[6]).toBe("2");
  });

  it("Tiger's hole-out rule: a chip-in exports putts 0, flag off, and is an up-and-down chance and save", () => {
    const round = emptyRound(DATE);
    // Par 4, Fairway, 2 swings (tee + approach), 1 chip, 0 putts: flagged until confirmed.
    const before = stepCount(tapTee(4, emptyHole(), "F"), "chips", 1);
    expect(before.swings).toBe(2);
    expect(needsAttention(before)).toBe(true);
    round.draft[0] = holedOut(before);
    const hole = round.draft[0];
    expect(hole.putts).toBe(0);
    expect(hole.score).toBe(3);
    expect(needsAttention(hole)).toBe(false);
    expect(needsPutts(hole)).toBe(false);
    expect(countsAsPlayed(hole)).toBe(true);
    expect(buildCsv(round, round.course).split("\n")[1]).toBe(
      "2026-12-15,Pinewoods G&CC Baguio,blue,5557,1,4,3,0,3,0,F,1,0,,0,,",
    );
    const summary = summarize(round, round.course);
    expect(summary.score).toBe(3);
    expect(summary.upAndDownAttempts).toBe(1);
    expect(summary.upAndDowns).toBe(1);
    expect(summary.girHit).toBe(0);
    expect(summary.girPossible).toBe(1);
  });

  it("Tiger's hole-out rule: a hole-in-one exports putts 0, flag off, and counts as a GIR", () => {
    const round = emptyRound(DATE);
    const before = tapTee(3, emptyHole(), "-");
    expect(before.swings).toBe(1);
    expect(needsAttention(before)).toBe(true);
    round.draft[5] = holedOut(before);
    const hole = round.draft[5];
    expect(hole).toMatchObject({ putts: 0, score: 1, shotsToGreen: 1 });
    expect(needsAttention(hole)).toBe(false);
    expect(buildCsv(round, round.course).split("\n")[6]).toBe(
      "2026-12-15,Pinewoods G&CC Baguio,blue,5557,6,3,1,0,1,0,-,0,0,,0,,",
    );
    const summary = summarize(round, round.course);
    expect(summary.score).toBe(1);
    expect(summary.girHit).toBe(1);
    expect(summary.girPossible).toBe(1);
    expect(summary.upAndDownAttempts).toBe(0);
  });

  it("0 putts with nothing confirmed stays flagged: blank score, out of totals", () => {
    const round = emptyRound(DATE);
    round.draft[0] = stepCount(tapTee(4, emptyHole(), "F"), "chips", 1);
    expect(needsPutts(round.draft[0])).toBe(true);
    expect(buildCsv(round, round.course).split("\n")[1]).toBe(
      "2026-12-15,Pinewoods G&CC Baguio,blue,5557,1,4,,0,3,0,F,1,0,,0,,",
    );
    const summary = summarize(round, round.course);
    expect(summary.holesEntered).toBe(0);
    expect(summary.upAndDownAttempts).toBe(0);
  });

  it("totals, Out/In and summary leave it out", () => {
    const round = emptyRound(DATE);
    for (let i = 0; i < 9; i += 1) round.draft[i] = stepCount(tapTee(pinewoods.pars[i], emptyHole(), "F"), "putts", 2);
    expect(nineLabels(round)).toEqual(["Out 35"]);
    round.draft[8] = tapTee(3, emptyHole(), "F");
    expect(nineLabels(round)).toEqual(["Front 9: 8 of 9 done"]);
    const summary = summarize(round, pinewoods);
    expect(summary.holesEntered).toBe(8);
    expect(summary.score).toBe(35 - 3);
    expect(summary.fairwaysPossible).toBe(7);
    expect(summary.girPossible).toBe(8);
    expect(scoreToPar(round, pinewoods).thru).toBe(8);
  });

  it("fully played rounds are unchanged (practice-round shape: every hole has putts)", () => {
    const round = emptyRound(DATE);
    for (let i = 0; i < 18; i += 1) round.draft[i] = stepCount(tapGir(pinewoods.pars[i], emptyHole()), "putts", 2);
    expect(round.draft.every((h) => countsAsPlayed(h) && !needsAttention(h))).toBe(true);
    expect(summarize(round, pinewoods).score).toBe(72);
    expect(rowOf(round, 0)[6]).toBe("4");
  });

  it("a v1-v3 played 0-putt hole keeps its score (CSV unchanged after the update)", () => {
    const legacy = normalizeHole({ ...emptyHole(), swings: undefined, swingsSet: undefined, shotsToGreen: 3, score: 3 });
    expect(legacy.score).toBe(3);
    expect(needsAttention(legacy)).toBe(false);
    const round = emptyRound(DATE);
    round.draft[0] = legacy;
    expect(rowOf(round, 0)[6]).toBe("3");
  });
});

describe("custom course form messages (L4, I3)", () => {
  it("out-of-range yards / rating / slope name the real range", () => {
    const form = { ...emptyCourseForm(), name: "X", teeName: "Blue" };
    expect(validateCourseForm({ ...form, yards: "0" }).yards).toBe("Yards: type a whole number from 1 to 9,999, or leave it blank");
    expect(validateCourseForm({ ...form, yards: "99999" }).yards).toContain("from 1 to 9,999");
    expect(validateCourseForm({ ...form, yards: "9999" }).yards).toBeUndefined();
    expect(validateCourseForm({ ...form, rating: "95" }).rating).toContain("from 40 to 90");
    expect(validateCourseForm({ ...form, slope: "20" }).slope).toContain("from 55 to 155");
  });

  it("says what is still needed before Save course", () => {
    expect(missingText(validateCourseForm(emptyCourseForm()))).toBe("Still needed: course name, tee name.");
    expect(missingText(validateCourseForm({ ...emptyCourseForm(), name: "X" }))).toBe("Still needed: tee name.");
    expect(missingText(validateCourseForm({ ...emptyCourseForm(), name: "X", teeName: "B", yards: "0" }))).toBe(
      "Fix yards (see above).",
    );
    expect(missingText(validateCourseForm({ ...emptyCourseForm(), name: "X", teeName: "B" }))).toBe("");
  });
});
