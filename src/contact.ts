/**
 * Per-shot contact (v6). One tag per full swing and per chip; fringe putts and putts are never
 * tagged. Stored as an OPTIONAL `contact` field on HoleDraft, so rounds saved before v6 load and
 * save unchanged (no `contact` key is ever added to a hole on load).
 *
 * Tags are positional: swings[0] is the tee shot, swings[1] the 2nd shot, ...; chips[0] is Chip 1.
 * A missing entry means "good". When the full-swing or chip count drops, fitContact() trims that
 * group's array at the END, so a tag can be dropped but never moves to a different shot; if the
 * count later rises again, the new shots start as Good.
 *
 * This module depends on types only (logic.ts imports it for the CSV and the loader).
 */
import type { ContactKind, HoleContact, HoleDraft } from "./types";

export type ContactGroup = "swings" | "chips";

export const CONTACT_OPTIONS: readonly { kind: ContactKind; label: string; help: string }[] = [
  { kind: "good", label: "Good", help: "Solid hit, went about as far as expected." },
  {
    kind: "fat",
    label: "Fat",
    help: "Hit the ground before the ball and came up short. Covers hitting behind the ball, chunks, heavy shots and chili dips.",
  },
  { kind: "thin", label: "Thin", help: "Caught the ball too high. Thin flies low and runs; a topped shot hops a few yards." },
  { kind: "shank", label: "Shank", help: "Off the hosel, low and hard right." },
  { kind: "toeheel", label: "Toe/heel", help: "Off-center on the face, lost distance." },
  { kind: "other", label: "Other", help: "Whiff, pop-up, or anything else." },
];

const KINDS = new Set<ContactKind>(CONTACT_OPTIONS.map((option) => option.kind));
/** Same caps as LIMITS.swings / LIMITS.chips (kept here so this module has no logic.ts import). */
const MAX_TAGS: Record<ContactGroup, number> = { swings: 15, chips: 8 };

export function contactLabel(kind: ContactKind): string {
  return CONTACT_OPTIONS.find((option) => option.kind === kind)?.label ?? "Good";
}

export function isContactKind(value: unknown): value is ContactKind {
  return typeof value === "string" && KINDS.has(value as ContactKind);
}

/**
 * Full swings for contact: max(0, shots_to_green − chips − fringe putts). This is the definition,
 * not the stored `swings`: a migrated v1-v3 hole keeps its stored shots to green, and on a fresh
 * hole (swingsSet false) `swings` is only the greyed par − 2 suggestion while shots to green is 0.
 */
export function contactSwingCount(hole: HoleDraft): number {
  return Math.max(0, hole.shotsToGreen - hole.chips - hole.fringePutts);
}

export function contactCount(hole: HoleDraft, group: ContactGroup): number {
  return group === "swings" ? contactSwingCount(hole) : Math.max(0, hole.chips);
}

export function ordinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  const suffix = n % 10 === 1 ? "st" : n % 10 === 2 ? "nd" : n % 10 === 3 ? "rd" : "th";
  return `${n}${suffix}`;
}

/** "Tee", "2nd", "3rd", "4th"... for full swings (par 3s too); "Chip 1", "Chip 2"... for chips. */
export function shotLabel(group: ContactGroup, index: number): string {
  if (group === "chips") return `Chip ${index + 1}`;
  return index === 0 ? "Tee" : ordinal(index + 1);
}

export interface ContactSlot {
  group: ContactGroup;
  index: number;
  label: string;
  kind: ContactKind;
}

/** Every taggable shot in play order: full swings, then chips. */
export function contactSlots(hole: HoleDraft): ContactSlot[] {
  const slots: ContactSlot[] = [];
  for (const group of ["swings", "chips"] as const) {
    const tags = hole.contact?.[group] ?? [];
    for (let index = 0; index < contactCount(hole, group); index += 1) {
      slots.push({ group, index, label: shotLabel(group, index), kind: tags[index] ?? "good" });
    }
  }
  return slots;
}

function emptyContact(): HoleContact {
  return { swings: [], chips: [], notTracked: false };
}

/** Drop tags past the end of each group (see the module comment). Same object when nothing changes. */
export function fitContact(hole: HoleDraft): HoleDraft {
  const contact = hole.contact;
  if (!contact) return hole;
  const swings = contactCount(hole, "swings");
  const chips = contactCount(hole, "chips");
  if (contact.swings.length <= swings && contact.chips.length <= chips) return hole;
  return {
    ...hole,
    contact: { ...contact, swings: contact.swings.slice(0, swings), chips: contact.chips.slice(0, chips) },
  };
}

/**
 * Mark a hole as contact-tracked (all Good until tagged), so a hole played in v6 exports "ok"
 * with zero taps. Holes from older saves are not touched until they are edited (they keep
 * exporting a blank contact column); see syncContact for what an edit does to them.
 */
export function ensureContact(hole: HoleDraft): HoleDraft {
  return hole.contact ? hole : { ...hole, contact: emptyContact() };
}

/** A tapped Contact row: the contact data to change, with the older-hole flag dropped. */
function tappedContact(hole: HoleDraft): HoleContact {
  const { legacy: _legacy, ...base } = ensureContact(hole).contact as HoleContact;
  return base;
}

/**
 * Run after every hole edit (main.ts updateCurrent), with the hole before the edit (`prev`,
 * `prevPlayed`) and after it (`next`, `played`):
 *   - a hole that was already played with no contact (saved before v6) and is still played gets
 *     contact marked `legacy`: it exports "na", not "ok", until the Contact row is tapped;
 *   - any other played hole is marked tracked (all Good until tagged, exports "ok");
 *   - then tags past a lowered full-swing / chip count are dropped from the end of that group.
 * `prevPlayed` is passed in (isPlayed lives in logic.ts, which imports this module).
 */
export function syncContact(prev: HoleDraft | undefined, prevPlayed: boolean, next: HoleDraft, played: boolean): HoleDraft {
  if (played && !next.contact && prev && prevPlayed && !prev.contact) {
    return fitContact({ ...next, contact: { ...emptyContact(), legacy: true } });
  }
  return fitContact(played ? ensureContact(next) : next);
}

/** Tag one shot. Clears the older-hole flag (Drey logged contact on this hole). */
export function setContact(hole: HoleDraft, group: ContactGroup, index: number, kind: ContactKind): HoleDraft {
  if (!Number.isInteger(index) || index < 0 || index >= contactCount(hole, group)) return hole;
  const base = tappedContact(hole);
  const tags = base[group].slice();
  while (tags.length < index) tags.push("good");
  tags[index] = kind;
  return { ...hole, contact: { ...base, [group]: tags } };
}

/**
 * "Didn't track contact". Tags already set are kept (turning it off again brings them back).
 * Clears the older-hole flag, so on an edited pre-v6 hole turning it off exports "ok".
 */
export function setContactNotTracked(hole: HoleDraft, on: boolean): HoleDraft {
  const base = tappedContact(hole);
  return { ...hole, contact: { ...base, notTracked: on } };
}

/**
 * CSV "contact" column (17th, last). The caller only passes PLAYED holes; unplayed or empty holes
 * export blank. Choice: a played hole whose contact was shown and not marked "Didn't track" counts
 * as tracked-all-good and exports "ok" even if Drey never opened the picker (every shot starts as
 * Good, a clean hole needs 0 taps). Exception: a hole played before v6 and edited in v6 (contact
 * `legacy`) exports "na" until Drey taps its Contact row.
 *   ""   hole has no contact data (saved before v6 and never edited since)
 *   "na" "Didn't track contact" is on, or an edited pre-v6 hole whose contact was never logged
 *   "ok" tracked, every shot Good
 *   else the misses only, full swings (S1 = tee shot) then chips (C1...), joined with ";",
 *        e.g. "S2:fat;C1:thin"
 */
export function contactCsv(hole: HoleDraft): string {
  if (!hole.contact) return "";
  if (hole.contact.legacy === true) return "na";
  if (hole.contact.notTracked) return "na";
  const misses = contactSlots(hole)
    .filter((slot) => slot.kind !== "good")
    .map((slot) => `${slot.group === "swings" ? "S" : "C"}${slot.index + 1}:${slot.kind}`);
  return misses.length ? misses.join(";") : "ok";
}

function parseTags(value: unknown, group: ContactGroup): ContactKind[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_TAGS[group]).map((tag) => (isContactKind(tag) ? tag : "good"));
}

/** Stored contact, or undefined when absent or not an object (older saves). */
export function parseContact(value: unknown): HoleContact | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const contact: HoleContact = {
    swings: parseTags(raw.swings, "swings"),
    chips: parseTags(raw.chips, "chips"),
    notTracked: raw.notTracked === true,
  };
  // Only `true` is kept, so a hole without the flag loads exactly as before.
  if (raw.legacy === true) contact.legacy = true;
  return contact;
}
