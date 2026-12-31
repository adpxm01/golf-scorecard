import { describe, expect, it } from "vitest";
import { COURSES } from "./courses";
import { earlyFinishMessage, finishButton, holesLeft, navLabels, nextHole, nineLabels, prevHole, scoreToPar } from "./flow";
import { emptyHole, emptyRound, setCount } from "./logic";
import { renderApp, type RenderOptions } from "./render";
import type { HoleDraft, RoundState } from "./types";

function scored(shotsToGreen = 2, putts = 2): HoleDraft {
  return setCount(setCount(emptyHole(), "shotsToGreen", shotsToGreen), "putts", putts);
}

/** A round on `current` with the listed holes (1-based) played. */
function roundWith(current: number, played: number[]): RoundState {
  const round = emptyRound("2026-12-31");
  for (const n of played) round.draft[n - 1] = scored();
  return { ...round, current: current - 1 };
}

const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i);

describe("Next / Previous with any starting hole", () => {
  it("steps one hole at a time on holes 1-17, as before", () => {
    expect(nextHole(roundWith(1, []))).toBe(1);
    expect(nextHole(roundWith(10, [10]))).toBe(10);
    expect(nextHole(roundWith(17, range(1, 17)))).toBe(17);
    expect(prevHole(roundWith(10, [10]))).toBe(8);
  });

  it("hole 18 goes on to hole 1 while other holes are still empty (hole-10 start)", () => {
    const round = roundWith(18, range(10, 18));
    expect(holesLeft(round)).toBe(9);
    expect(nextHole(round)).toBe(0);
    expect(navLabels(round).next).toEqual({ to: 0, text: "Next: Hole 1 ›", aria: "Next hole: hole 1" });
  });

  it("hole 18 with every other hole entered stops: Finish round is the way on", () => {
    expect(nextHole(roundWith(18, range(1, 18)))).toBeNull();
    // Still on hole 18, not entered yet, hole-1 start: same as before (no wrap, Finish shown).
    const lastToPlay = roundWith(18, range(1, 17));
    expect(holesLeft(lastToPlay)).toBe(0);
    expect(nextHole(lastToPlay)).toBeNull();
    expect(finishButton(lastToPlay)).toBe("primary");
    expect(navLabels(lastToPlay).next).toEqual({ to: null, text: "Next hole ›", aria: "Next hole" });
  });

  it("the hole being entered never counts as left (no wrap just because hole 18 is still empty)", () => {
    expect(nextHole(roundWith(18, range(1, 17)))).toBeNull();
    expect(holesLeft(roundWith(5, []))).toBe(17);
  });

  it("a hole with entries but needing checking counts as entered", () => {
    const round = roundWith(18, range(1, 17));
    round.draft[3] = { ...emptyHole(), tee: "F" }; // entries, no shots to green
    expect(holesLeft(round)).toBe(0);
  });

  it("Previous on hole 1 goes back to 18 only once hole 18 has entries", () => {
    expect(prevHole(roundWith(1, []))).toBeNull();
    expect(navLabels(roundWith(1, [1])).prev).toEqual({ to: null, text: "‹ Previous", aria: "Previous hole" });
    const backNineFirst = roundWith(1, range(10, 18));
    expect(prevHole(backNineFirst)).toBe(17);
    expect(navLabels(backNineFirst).prev).toEqual({ to: 17, text: "‹ Hole 18", aria: "Previous hole: hole 18" });
  });

  it("skipping holes can't loop: a full lap of Next ends on hole 18 or keeps moving one hole per tap", () => {
    // Nothing scored at all: Next from 18 goes to 1, then 2, ... one step each, never stuck.
    let round = roundWith(1, []);
    const seen: number[] = [];
    for (let tap = 0; tap < 40; tap += 1) {
      const to = nextHole(round);
      if (to === null) break;
      seen.push(to);
      round = { ...round, current: to };
    }
    expect(seen.slice(0, 18)).toEqual([...range(1, 17), 0]);
    // Once all holes are in, Next on 18 stops (no endless lap).
    round = roundWith(1, range(1, 18));
    let steps = 0;
    while (nextHole(round) !== null && steps < 100) {
      round = { ...round, current: nextHole(round) as number };
      steps += 1;
    }
    expect(steps).toBe(17);
    expect(round.current).toBe(17);
  });
});

describe("Finish round with any starting hole", () => {
  it("hole-10 start: Finish appears on hole 9 once it is entered (the last hole left)", () => {
    const before = roundWith(9, [...range(10, 18), ...range(1, 8)]);
    expect(finishButton(before)).toBeNull();
    const after = roundWith(9, range(1, 18));
    expect(finishButton(after)).toBe("primary");
    expect(nextHole(after)).toBe(9); // Next still just goes to hole 10 for a look back
  });

  it("hole-4 start: Finish appears on hole 3 once it is entered", () => {
    expect(finishButton(roundWith(3, [...range(4, 18), 1, 2]))).toBeNull();
    expect(finishButton(roundWith(3, range(1, 18)))).toBe("primary");
  });

  it("hole 18 with holes still empty keeps a plain Finish round (short or back-nine rounds)", () => {
    expect(finishButton(roundWith(18, range(10, 18)))).toBe("secondary");
    expect(finishButton(roundWith(18, []))).toBe("secondary");
  });

  it("holes 1-17 with holes still empty show no Finish round", () => {
    expect(finishButton(roundWith(12, range(10, 12)))).toBeNull();
    expect(finishButton(roundWith(1, []))).toBeNull();
  });
});

describe("finishing an unfinished round", () => {
  it("counts every hole with nothing entered, including the current hole", () => {
    expect(earlyFinishMessage(roundWith(18, range(10, 18)))).toBe("9 holes left. Finish anyway?");
    expect(earlyFinishMessage(roundWith(18, []))).toBe("18 holes left. Finish anyway?");
    expect(earlyFinishMessage(roundWith(18, range(1, 17)))).toBe("1 hole left. Finish anyway?");
    expect(earlyFinishMessage(roundWith(18, range(2, 18)))).toBe("1 hole left. Finish anyway?");
  });

  it("uses the same entered rule as Finish", () => {
    const round = roundWith(18, range(1, 18));
    round.draft[3] = { ...emptyHole(), tee: "F" }; // entries, needs checking
    expect(finishButton(round)).toBe("primary");
    expect(earlyFinishMessage(round)).toBeNull();
    expect(earlyFinishMessage(roundWith(9, range(1, 18)))).toBeNull();
  });

  it("shows Finish anyway and Keep playing in place of Finish round", () => {
    const html = renderApp(options(roundWith(18, range(10, 18)), { confirm: "finish" }));
    expect(html).toContain("9 holes left. Finish anyway?");
    expect(html).toMatch(/data-action="confirm-clear" data-kind="finish">Finish anyway<\/button>/);
    expect(html).toMatch(/data-action="cancel-clear">Keep playing<\/button>/);
    expect(html).not.toContain(">Finish round</button>");
  });

  it("a complete round never shows the early-finish confirmation", () => {
    for (const confirm of [null, "finish"] as const) {
      const html = renderApp(options(roundWith(9, range(1, 18)), { confirm }));
      expect(html).not.toContain("Finish anyway?");
      expect(html).toContain(">Finish round</button>");
    }
  });
});

describe("hole-10 start: top bar labels stay honest", () => {
  it("thru counts holes played; the nines report their own progress", () => {
    const round = roundWith(3, [...range(10, 18), 1, 2]);
    expect(scoreToPar(round, round.course).thru).toBe(11);
    expect(nineLabels(round)).toEqual(["Front 9: 2 of 9 done", expect.stringMatching(/^In \d+$/)]);
  });
});

function options(state: RoundState, extra: Partial<RenderOptions> = {}): RenderOptions {
  return {
    state,
    status: "",
    copyFlash: null,
    view: "holes",
    helpOpen: null,
    pendingMove: null,
    panelDone: null,
    exportOpen: false,
    confirm: null,
    canUndo: false,
    canRedo: false,
    recoveryOpen: false,
    pickerOpen: false,
    contactOpen: null,
    pendingCourseName: "",
    start: {} as RenderOptions["start"],
    customCourses: [],
    ...extra,
  };
}

describe("jump-to-hole picker markup", () => {
  it("the title is a button that controls the (hidden) picker", () => {
    const html = renderApp(options(roundWith(10, [])));
    expect(html).toMatch(/<button[^>]*id="hole-pick"[^>]*aria-expanded="false"[^>]*aria-controls="hole-picker"/);
    expect(html).toContain("Hole 10 · Par ");
    expect(html).toMatch(/<div id="hole-picker"[^>]*hidden>/);
  });

  it("open: 18 holes in Out and In, the current one marked, scored ones toned", () => {
    const html = renderApp(options(roundWith(10, [10, 11]), { pickerOpen: true }));
    expect(html).toMatch(/id="hole-pick"[^>]*aria-expanded="true"/);
    expect(html).not.toMatch(/<div id="hole-picker"[^>]*hidden>/);
    expect(html.match(/data-action="pick-hole"/g)).toHaveLength(18);
    expect(html).toMatch(/id="pick-9" class="hole pick-cell tone-[a-z]+[^"]* is-current"[^>]*aria-current="true"/);
    expect(html).toMatch(/id="pick-10" class="hole pick-cell tone-(good|bogey|double)/);
    expect(html).toMatch(/id="pick-0" class="hole pick-cell tone-empty/);
    expect(html).toContain('aria-label="Out, holes 1 to 9"');
    expect(html).toContain('aria-label="In, holes 10 to 18"');
  });

  it("the strip is still there, unchanged", () => {
    const html = renderApp(options(roundWith(1, [])));
    expect(html.match(/data-action="hole" /g)).toHaveLength(18);
  });

  it("hole 18 of a hole-10 start: Next names hole 1 and Finish is not the main button", () => {
    const html = renderApp(options(roundWith(18, range(10, 18))));
    expect(html).toContain(">Next: Hole 1 ›</button>");
    expect(html).toMatch(/class="tap nav-btn nav-next" data-action="next"/);
    expect(html).toMatch(/class="tap wide finish-btn" data-action="finish"/);
  });
});
