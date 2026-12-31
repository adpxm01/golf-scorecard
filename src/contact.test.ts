import { describe, expect, it } from "vitest";
import {
  CONTACT_OPTIONS,
  contactCsv,
  contactSlots,
  contactSwingCount,
  fitContact,
  ordinal,
  parseContact,
  setContact,
  setContactNotTracked,
  shotLabel,
  syncContact,
} from "./contact";
import { LEGACY_SAVED_ROUND } from "./fixtures/legacy-round";
import { holeSnapshot } from "./flow";
import { CSV_HEADER, buildCsv, emptyHole, emptyRound, isPlayed, setCount, stepCount, tapTee } from "./logic";
import { STORAGE_KEY, loadState, parseRound, saveState, type StorageLike } from "./storage";
import type { HoleDraft, RoundState } from "./types";

const DATE = "2026-12-31";

function memory(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

/**
 * What the app does after every hole edit (main.ts updateCurrent): `prev` is the hole before the
 * edit. Without it, the edit starts from an empty (unplayed) hole, i.e. a fresh v6 hole.
 */
const edit = (hole: HoleDraft, prev: HoleDraft = emptyHole()) => syncContact(prev, isPlayed(prev), hole, isPlayed(hole));

/** A par-4 played and saved before v6: Fairway (2 swings), 1 chip, 2 putts, no `contact`. */
function oldHole(): HoleDraft {
  const hole = setCount(setCount(tapTee(4, emptyHole(), "F"), "chips", 1), "putts", 2);
  expect(hole.contact).toBeUndefined();
  return hole;
}

/** A par-4 played in v6: Fairway (2 swings), `chips` chips, 2 putts. */
function played(chips = 0): HoleDraft {
  let hole = edit(tapTee(4, emptyHole(), "F"));
  if (chips) hole = edit(setCount(hole, "chips", chips));
  return edit(setCount(hole, "putts", 2));
}

function contactCol(state: RoundState, index: number): string {
  const fields = buildCsv(state, state.course).split("\n")[index + 1].split(",");
  expect(fields).toHaveLength(17);
  return fields[16];
}

describe("contact options", () => {
  it("has the six options in order, Good first", () => {
    expect(CONTACT_OPTIONS.map((option) => option.kind)).toEqual(["good", "fat", "thin", "shank", "toeheel", "other"]);
    expect(CONTACT_OPTIONS.map((option) => option.label)).toEqual(["Good", "Fat", "Thin", "Shank", "Toe/heel", "Other"]);
  });
});

describe("full-swing count", () => {
  it("is max(0, shots to green − chips − fringe putts)", () => {
    let hole = setCount(emptyHole(), "swings", 3);
    hole = setCount(hole, "chips", 2);
    hole = setCount(hole, "fringePutts", 1);
    expect(hole.shotsToGreen).toBe(6);
    expect(contactSwingCount(hole)).toBe(3);
  });

  it("is 0 on a fresh hole, where swings is only the greyed par − 2 suggestion", () => {
    const fresh = emptyHole();
    expect(fresh.swingsSet).toBe(false);
    expect(contactSwingCount(fresh)).toBe(0);
    expect(contactSlots(fresh)).toEqual([]);
    // Chips first on a fresh hole: chips only, no phantom full swings.
    const chipsOnly = setCount(fresh, "chips", 1);
    expect(contactSlots(chipsOnly).map((slot) => slot.label)).toEqual(["Chip 1"]);
  });

  it("uses the stored shots to green of a migrated hole, clamped at 0", () => {
    const state = parseRound(LEGACY_SAVED_ROUND, DATE)!;
    // Hole 3: shots to green 4, 1 chip, 1 fringe putt -> 2 full swings.
    expect(contactSwingCount(state.draft[2])).toBe(2);
    // Hole 4: old shots to green 1 is below chips 2 + fringe putts 1 -> 0, never negative.
    expect(contactSwingCount(state.draft[3])).toBe(0);
  });

  it("counts a re-tee swing but not penalty strokes", () => {
    let hole = tapTee(4, emptyHole(), "OB"); // 2 swings, +2 drop
    hole = stepCount(hole, "swings", 1); // re-tee style: 3 swings
    expect(contactSwingCount(hole)).toBe(3);
  });
});

describe("shot labels", () => {
  it("Tee, 2nd, 3rd, 4th... then Chip 1, Chip 2", () => {
    let hole = setCount(emptyHole(), "swings", 5);
    hole = setCount(hole, "chips", 2);
    hole = setCount(hole, "fringePutts", 1);
    expect(contactSlots(hole).map((slot) => slot.label)).toEqual(["Tee", "2nd", "3rd", "4th", "5th", "Chip 1", "Chip 2"]);
  });

  it("the first full swing on a par 3 is still Tee", () => {
    const par3 = tapTee(3, emptyHole(), "-");
    expect(par3.swings).toBe(1);
    expect(contactSlots(par3).map((slot) => slot.label)).toEqual(["Tee"]);
    expect(shotLabel("swings", 0)).toBe("Tee");
  });

  it("uses proper ordinals", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 15, 21, 22, 23, 101, 111].map(ordinal)).toEqual([
      "1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "15th", "21st", "22nd", "23rd", "101st", "111th",
    ]);
  });
});

describe("chips added or removed keep their tags", () => {
  it("adds new shots at the end of a group as Good", () => {
    let hole = setContact(played(1), "swings", 1, "fat");
    hole = setContact(hole, "chips", 0, "thin");
    hole = edit(stepCount(hole, "swings", 1)); // 3 full swings
    hole = edit(stepCount(hole, "chips", 1)); // 2 chips
    expect(contactSlots(hole).map((slot) => `${slot.label}:${slot.kind}`)).toEqual([
      "Tee:good", "2nd:fat", "3rd:good", "Chip 1:thin", "Chip 2:good",
    ]);
  });

  it("removes shots from the end of their own group only", () => {
    let hole = played(2);
    hole = setContact(hole, "swings", 0, "shank");
    hole = setContact(hole, "swings", 1, "fat");
    hole = setContact(hole, "chips", 1, "other");
    // One chip fewer: Chip 2 goes, the full swings keep their tags.
    hole = edit(stepCount(hole, "chips", -1));
    expect(contactCsv(hole)).toBe("S1:shank;S2:fat");
    // One full swing fewer: the 2nd shot goes, never shifted onto a chip.
    hole = edit(stepCount(hole, "swings", -1));
    expect(contactSlots(hole).map((slot) => `${slot.label}:${slot.kind}`)).toEqual(["Tee:shank", "Chip 1:good"]);
  });

  it("a count that drops and rises again brings back Good, never a shifted or stale tag", () => {
    let hole = setContact(played(), "swings", 1, "fat");
    hole = edit(stepCount(hole, "swings", -1));
    expect(hole.contact?.swings).toEqual(["good"]);
    hole = edit(stepCount(hole, "swings", 1));
    expect(contactSlots(hole).map((slot) => slot.kind)).toEqual(["good", "good"]);
    expect(contactCsv(hole)).toBe("ok");
  });

  it("fitContact leaves a hole without contact, or already in range, untouched", () => {
    const old = tapTee(4, emptyHole(), "F");
    expect(fitContact(old)).toBe(old);
    const tagged = setContact(played(), "swings", 0, "thin");
    expect(fitContact(tagged)).toBe(tagged);
  });

  it("ignores a tag for a shot that does not exist", () => {
    const hole = played();
    expect(setContact(hole, "swings", 2, "fat")).toBe(hole);
    expect(setContact(hole, "chips", 0, "fat")).toBe(hole);
  });
});

describe("contact CSV column", () => {
  it("adds 'contact' as the 17th and last header column", () => {
    const fields = CSV_HEADER.split(",");
    expect(fields).toHaveLength(17);
    expect(fields[16]).toBe("contact");
  });

  it("blank for empty / unplayed holes", () => {
    const round = emptyRound(DATE);
    round.draft[1] = edit(setCount(emptyHole(), "putts", 2)); // entries, but not played
    expect(contactCol(round, 0)).toBe("");
    expect(contactCol(round, 1)).toBe("");
  });

  it("blank for a played hole with no contact data (older save)", () => {
    const round = emptyRound(DATE);
    round.draft[0] = setCount(tapTee(4, emptyHole(), "F"), "putts", 2);
    expect(round.draft[0].contact).toBeUndefined();
    expect(contactCol(round, 0)).toBe("");
  });

  it("'ok' for a played hole with no taps (every shot starts as Good)", () => {
    const round = emptyRound(DATE);
    round.draft[0] = played(1);
    expect(contactCol(round, 0)).toBe("ok");
  });

  it("'na' when Didn't track contact is on, and back to the tags when it is turned off", () => {
    const round = emptyRound(DATE);
    const tagged = setContact(played(), "swings", 1, "fat");
    round.draft[0] = setContactNotTracked(tagged, true);
    expect(contactCol(round, 0)).toBe("na");
    round.draft[0] = setContactNotTracked(round.draft[0], false);
    expect(contactCol(round, 0)).toBe("S2:fat");
    // Turning it on for a never-touched played hole counts as not tracked too.
    expect(contactCsv(setContactNotTracked(setCount(tapTee(4, emptyHole(), "F"), "putts", 2), true))).toBe("na");
  });

  it("lists only the misses, full swings then chips, joined with ';'", () => {
    let hole = played(2);
    hole = setContact(hole, "chips", 0, "thin");
    hole = setContact(hole, "swings", 1, "fat");
    hole = setContact(hole, "chips", 1, "toeheel");
    const round = emptyRound(DATE);
    round.draft[0] = hole;
    expect(contactCol(round, 0)).toBe("S2:fat;C1:thin;C2:toeheel");
    // Setting a shot back to Good removes it from the list.
    round.draft[0] = setContact(setContact(setContact(hole, "chips", 0, "good"), "chips", 1, "good"), "swings", 1, "good");
    expect(contactCol(round, 0)).toBe("ok");
  });

  it("never changes the first 16 columns", () => {
    const plain = setCount(tapTee(4, emptyHole(), "F"), "putts", 2);
    const tagged = setContact(edit(plain), "swings", 0, "shank");
    expect(tagged.score).toBe(plain.score);
    const a = emptyRound(DATE);
    const b = emptyRound(DATE);
    a.draft[0] = plain;
    b.draft[0] = tagged;
    const rowA = buildCsv(a, a.course).split("\n")[1].split(",");
    const rowB = buildCsv(b, b.course).split("\n")[1].split(",");
    expect(rowB.slice(0, 16)).toEqual(rowA.slice(0, 16));
    expect([rowA[16], rowB[16]]).toEqual(["", "S1:shank"]);
  });
});

describe("edited pre-v6 holes", () => {
  it("an old hole never edited exports blank", () => {
    const round = emptyRound(DATE);
    round.draft[0] = oldHole();
    expect(contactCol(round, 0)).toBe("");
  });

  it("an old played hole edited exports 'na' until the Contact row is tapped", () => {
    const prev = oldHole();
    const edited = edit(setCount(prev, "putts", 1), prev);
    expect(edited.contact).toEqual({ swings: [], chips: [], notTracked: false, legacy: true });
    expect(contactCsv(edited)).toBe("na");
    // A second edit keeps it 'na' (it now has contact, but still legacy).
    const again = edit(setCount(edited, "putts", 2), edited);
    expect(contactCsv(again)).toBe("na");
    // Picking a tag logs contact: misses, or "ok" when the tag is Good.
    expect(contactCsv(setContact(again, "swings", 1, "fat"))).toBe("S2:fat");
    expect(contactCsv(setContact(again, "chips", 0, "good"))).toBe("ok");
    expect(setContact(again, "swings", 0, "fat").contact?.legacy).toBeUndefined();
    // Toggling Didn't track: on -> "na", off -> "ok".
    const on = setContactNotTracked(again, true);
    expect(contactCsv(on)).toBe("na");
    expect(on.contact?.legacy).toBeUndefined();
    expect(contactCsv(setContactNotTracked(on, false))).toBe("ok");
    // Edits after the tap stay logged.
    expect(contactCsv(edit(setContact(again, "chips", 0, "thin"), again))).toBe("C1:thin");
  });

  it("a fresh hole edited in v6 exports 'ok'", () => {
    const hole = played(1);
    expect(contactCsv(edit(setCount(hole, "putts", 1), hole))).toBe("ok");
  });

  it("the legacy flag survives save and reload, and never changes the first 16 columns", () => {
    const prev = oldHole();
    const round = emptyRound(DATE);
    round.draft[0] = edit(setCount(prev, "putts", 2), prev);
    const store = memory();
    expect(saveState(round, store)).toBe(true);
    const again = loadState(store, DATE)!;
    expect(again).toEqual(round);
    expect(contactCol(again, 0)).toBe("na");
    const plain = emptyRound(DATE);
    plain.draft[0] = prev;
    expect(buildCsv(round, round.course).split("\n")[1].split(",").slice(0, 16)).toEqual(
      buildCsv(plain, plain.course).split("\n")[1].split(",").slice(0, 16),
    );
    expect(parseContact({ swings: [], chips: [], notTracked: false, legacy: "yes" })).toEqual({ swings: [], chips: [], notTracked: false });
  });
});

describe("edits mark a played hole as tracked", () => {
  it("a played hole gets contact, an empty or cleared hole does not", () => {
    expect(edit(tapTee(4, emptyHole(), "F")).contact).toEqual({ swings: [], chips: [], notTracked: false });
    expect(edit(emptyHole()).contact).toBeUndefined();
    expect(edit(setCount(emptyHole(), "putts", 1)).contact).toBeUndefined();
  });

  it("contact never moves the score, penalties or shots to green", () => {
    const hole = played(1);
    const tagged = setContactNotTracked(setContact(hole, "chips", 0, "fat"), true);
    const { contact: _a, ...before } = hole;
    const { contact: _b, ...after } = tagged;
    expect(after).toEqual(before);
  });

  it("a contact tag does not bring back a kept hole's leave check", () => {
    const hole = played();
    expect(holeSnapshot(setContact(hole, "swings", 0, "fat"))).toBe(holeSnapshot(hole));
  });
});

describe("saved rounds", () => {
  it("an old saved round (no contact) loads unchanged and exports a blank contact column", () => {
    const state = parseRound(LEGACY_SAVED_ROUND, DATE)!;
    expect(state.draft.every((hole) => !("contact" in hole))).toBe(true);
    const csv = buildCsv(state, state.course).slice(0, -1).split("\n");
    expect(csv.slice(1).every((line) => line.split(",").length === 17 && line.endsWith(","))).toBe(true);
    // Saving it again adds no contact key anywhere.
    const store = memory();
    saveState(state, store);
    expect(store.getItem(STORAGE_KEY)).not.toContain("contact");
    expect(loadState(store, DATE)).toEqual(state);
  });

  it("a round with contact saves and reloads the same", () => {
    const round = emptyRound(DATE);
    round.draft[0] = setContact(setContact(played(1), "swings", 1, "fat"), "chips", 0, "other");
    round.draft[1] = setContactNotTracked(played(), true);
    round.draft[2] = played();
    const store = memory();
    expect(saveState(round, store)).toBe(true);
    const again = loadState(store, DATE)!;
    expect(again).toEqual(round);
    expect(buildCsv(again, again.course)).toBe(buildCsv(round, round.course));
    expect([0, 1, 2, 3].map((i) => contactCol(again, i))).toEqual(["S2:fat;C1:other", "na", "ok", ""]);
  });

  it("cleans up junk contact data on load", () => {
    expect(parseContact(undefined)).toBeUndefined();
    expect(parseContact(null)).toBeUndefined();
    expect(parseContact("fat")).toBeUndefined();
    expect(parseContact([])).toBeUndefined();
    expect(parseContact({ swings: ["fat", "bogus", 3], chips: "thin", notTracked: "yes" })).toEqual({
      swings: ["fat", "good", "good"],
      chips: [],
      notTracked: false,
    });
    // Tags past the hole's shot counts are dropped on load.
    const round = emptyRound(DATE);
    round.draft[0] = { ...played(), contact: { swings: ["good", "fat", "thin", "shank"], chips: ["fat"], notTracked: false } };
    const raw = JSON.stringify({ v: 1, courseId: round.courseId, date: DATE, current: 0, draft: round.draft, course: round.course });
    const loaded = parseRound(raw, DATE)!;
    expect(loaded.draft[0].contact).toEqual({ swings: ["good", "fat"], chips: [], notTracked: false });
  });
});
