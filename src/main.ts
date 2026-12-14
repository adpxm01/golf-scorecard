import "./styles.css";
import { renderApp, type PendingMove, type View } from "./render";
import { clearState, loadState, saveState } from "./storage";
import {
  addPenalty,
  buildCsv,
  clamp,
  clearApproachIfGir,
  clearHole,
  emptyRound,
  removePenalty,
  setCount,
  setPenaltyKind,
  setPenaltyShot,
  setTee,
  setTeeObMode,
  stepCount,
  stepScore,
  todayLocal,
  toggleApproach,
  toggleRecovery,
  useCalculatedScore,
} from "./logic";
import { courseById } from "./courses";
import { girShots, shouldCheckBeforeLeaving } from "./flow";
import type { ApproachMiss, CountField, OtherShot, PenaltyKind, RecoveryShot, RoundState, TeeObMode, TeeShot } from "./types";

const root = document.querySelector<HTMLElement>("#app");
if (!root) throw new Error("Missing #app");
const app: HTMLElement = root;

const COUNT_FIELDS = new Set<CountField>(["shotsToGreen", "chips", "fringePutts", "putts"]);
const TEE_SHOTS = new Set<TeeShot>(["F", "L", "R", "B", "H", "OB", "-"]);
const KINDS = new Set<PenaltyKind>(["hazard", "unplayable", "OB-drop", "OB-retee", "lost-drop", "lost-rehit"]);

let resetArmed = false;
let resetTimer = 0;
let copyTimer = 0;
let copyFlash: "round" | "preview" | null = null;
let shouldPersist = false;
let statusTimer = 0;

/* UI-only state. Kept in memory on purpose: never written to the round JSON or any other storage key. */
let view: View = "holes";
let detailOpen = false;
let helpOpen: string | null = null;
let pendingMove: PendingMove = null;
let exportOpen = false;

const saved = loadState();
let state: RoundState = saved ?? emptyRound(todayLocal());
let status = saved ? "Restored your in-progress round" : "";
if (saved) shouldPersist = true;

function paint(): void {
  const y = window.scrollY;
  const active = document.activeElement;
  const focusId = active instanceof HTMLInputElement || active instanceof HTMLSelectElement ? active.id : "";
  const stripX = document.getElementById("hole-strip")?.scrollLeft ?? 0;
  app.innerHTML = renderApp({ state, status, resetArmed, copyFlash, view, detailOpen, helpOpen, pendingMove, exportOpen });
  if (focusId) document.getElementById(focusId)?.focus({ preventScroll: true });
  keepCurrentHoleInStrip(stripX);
  window.scrollTo(0, y);
}

/* The 18-hole strip scrolls sideways on its own. Keep the golfer's scroll position across
   repaints, and bring the current hole into view when it is off screen. */
function keepCurrentHoleInStrip(previousX: number): void {
  const strip = document.getElementById("hole-strip");
  const cell = document.getElementById(`hole-${state.current}`);
  if (!strip || !cell) return;
  strip.scrollLeft = previousX;
  const left = cell.offsetLeft - strip.offsetLeft;
  const right = left + cell.offsetWidth;
  const pad = 12;
  if (left - pad < strip.scrollLeft || right + pad > strip.scrollLeft + strip.clientWidth) {
    strip.scrollLeft = left - (strip.clientWidth - cell.offsetWidth) / 2;
  }
}

function commit(nextStatus: string): void {
  shouldPersist = true;
  status = saveState(state) ? nextStatus : "Couldn't save on this phone";
  scheduleQuietStatus();
  paint();
}

/* "Saved ✓" fades out in CSS after ~1.5s; drop it afterwards so later repaints don't flash it again.
   Errors are never cleared here: they stay visible until the next successful save. */
function scheduleQuietStatus(): void {
  window.clearTimeout(statusTimer);
  if (status !== "Saved" && status !== "Form cleared") return;
  const shown = status;
  statusTimer = window.setTimeout(() => {
    if (status === shown) status = "";
  }, 1700);
}

function resetHoleUi(): void {
  detailOpen = false;
  helpOpen = null;
  pendingMove = null;
}

function updateCurrent(next: RoundState["draft"][number]): void {
  const draft = state.draft.slice();
  const par = courseById(state.courseId).pars[state.current] ?? 4;
  // A hole that became a GIR drops its (unexported) approach miss, in this one place.
  draft[state.current] = clearApproachIfGir(par, next);
  state = { ...state, draft };
  commit("Saved");
}

function flush(): void {
  if (shouldPersist) saveState(state);
  else clearState();
}

function disarmReset(): void {
  resetArmed = false;
  window.clearTimeout(resetTimer);
  paint();
}

function wipe(): void {
  window.clearTimeout(resetTimer);
  resetArmed = false;
  state = emptyRound(todayLocal());
  shouldPersist = false;
  clearState();
  status = "Form cleared";
  view = "holes";
  resetHoleUi();
  scheduleQuietStatus();
  paint();
  window.scrollTo(0, 0);
}

function goTo(index: number): void {
  const next = clamp(index, 0, 17);
  pendingMove = null;
  if (next === state.current) {
    paint();
    return;
  }
  resetHoleUi();
  state = { ...state, current: next };
  commit("Saved");
  window.scrollTo(0, 0);
}

function showView(next: View): void {
  view = next;
  pendingMove = null;
  paint();
  window.scrollTo(0, 0);
}

function finishMove(move: Exclude<PendingMove, null>): void {
  if (move === "finish" || move === "summary") showView("summary");
  else goTo(move);
}

/**
 * Next, Previous, a strip cell, Finish or Round summary: stop on a hole whose score disagrees
 * with the formula, or that has entries but no shots to green (see shouldCheckBeforeLeaving).
 */
function requestMove(move: Exclude<PendingMove, null>): void {
  if (shouldCheckBeforeLeaving(state, move)) {
    pendingMove = move;
    paint();
    document.querySelector<HTMLElement>(".check-panel .primary")?.focus({ preventScroll: true });
    document.querySelector(".check-panel")?.scrollIntoView({ block: "nearest" });
    return;
  }
  finishMove(move);
}

async function copyRound(which: "round" | "preview"): Promise<void> {
  const csv = buildCsv(state, courseById(state.courseId));
  const ok = await copyText(csv);
  if (!ok) {
    status = "Select the round text and copy it";
    exportOpen = true;
    paint();
    const preview = document.getElementById("csv-preview");
    if (preview instanceof HTMLTextAreaElement) {
      preview.focus();
      preview.select();
    }
    return;
  }
  copyFlash = which;
  paint();
  window.clearTimeout(copyTimer);
  copyTimer = window.setTimeout(() => {
    copyFlash = null;
    paint();
  }, 1600);
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* Fall through to the older copy path for iPhone Safari. */
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "0";
    area.style.left = "0";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.focus();
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

app.addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const control = target.closest<HTMLElement>("[data-action]");
  if (!control) return;
  const action = control.dataset.action;
  const hole = state.draft[state.current];
  const par = courseById(state.courseId).pars[state.current] ?? 4;

  /* The Next-hole check only lasts until the golfer does something else. */
  const move = pendingMove;
  if (action !== "use-calculated-next" && action !== "keep-score" && action !== "clear-hole-next") pendingMove = null;

  if (action === "more-detail") {
    if (control.getAttribute("aria-disabled") === "true") {
      paint();
      return;
    }
    detailOpen = !detailOpen;
    paint();
    return;
  }
  if (action === "help") {
    const key = control.dataset.help ?? null;
    helpOpen = helpOpen === key ? null : key;
    paint();
    return;
  }
  if (action === "gir") {
    updateCurrent(setCount(hole, "shotsToGreen", girShots(par)));
    return;
  }
  if (action === "use-calculated-next") {
    pendingMove = null;
    updateCurrent(useCalculatedScore(hole));
    finishMove(move ?? state.current + 1);
    return;
  }
  if (action === "clear-hole-next") {
    pendingMove = null;
    updateCurrent(clearHole());
    finishMove(move ?? state.current + 1);
    return;
  }
  if (action === "keep-score") {
    pendingMove = null;
    finishMove(move ?? state.current + 1);
    return;
  }
  if (action === "finish") {
    requestMove("finish");
    return;
  }
  if (action === "summary") {
    requestMove("summary");
    return;
  }
  if (action === "back-to-holes") {
    showView("holes");
    return;
  }

  if (action === "hole") {
    const index = Number(control.dataset.index);
    if (Number.isInteger(index)) requestMove(clamp(index, 0, 17));
    return;
  }
  if (action === "prev") {
    if (state.current <= 0) return;
    requestMove(state.current - 1);
    return;
  }
  if (action === "next") {
    if (state.current >= 17) return;
    requestMove(state.current + 1);
    return;
  }
  if (action === "tee" && TEE_SHOTS.has(control.dataset.value as TeeShot)) {
    updateCurrent(setTee(hole, control.dataset.value as TeeShot));
    return;
  }
  if (action === "ob-mode" && (control.dataset.value === "OB-drop" || control.dataset.value === "OB-retee")) {
    updateCurrent(setTeeObMode(hole, control.dataset.value as TeeObMode));
    return;
  }
  if (action === "add-penalty") {
    updateCurrent(addPenalty(hole));
    return;
  }
  if (action === "remove-penalty") {
    updateCurrent(removePenalty(hole, Number(control.dataset.index)));
    return;
  }
  if (action === "penalty-shot" && (control.dataset.value === "2nd" || control.dataset.value === "3rd+")) {
    updateCurrent(setPenaltyShot(hole, Number(control.dataset.index), control.dataset.value as OtherShot));
    return;
  }
  if (action === "penalty-kind" && KINDS.has(control.dataset.value as PenaltyKind)) {
    updateCurrent(setPenaltyKind(hole, Number(control.dataset.index), control.dataset.value as PenaltyKind));
    return;
  }
  if (action === "recovery") {
    const value = control.dataset.value;
    if (value === "None" || value === "2nd" || value === "3rd" || value === "4th+") {
      updateCurrent(toggleRecovery(hole, value as "None" | RecoveryShot));
    }
    return;
  }
  if (action === "approach") {
    const value = control.dataset.value;
    if (value === "short" || value === "long" || value === "left" || value === "right") {
      updateCurrent(toggleApproach(hole, value as ApproachMiss));
    }
    return;
  }
  if (action === "step") {
    const delta = Number(control.dataset.delta);
    const field = control.dataset.field;
    if (!Number.isFinite(delta)) return;
    if (field === "score") updateCurrent(stepScore(hole, delta));
    else if (COUNT_FIELDS.has(field as CountField)) updateCurrent(stepCount(hole, field as CountField, delta));
    return;
  }
  if (action === "use-calculated") {
    updateCurrent(useCalculatedScore(hole));
    return;
  }
  if (action === "reset") {
    if (!resetArmed) {
      resetArmed = true;
      window.clearTimeout(resetTimer);
      resetTimer = window.setTimeout(() => {
        resetArmed = false;
        paint();
      }, 4000);
      paint();
      return;
    }
    wipe();
    return;
  }
  if (action === "cancel-reset") {
    disarmReset();
    return;
  }
  if (action === "copy") {
    const which = control.dataset.which === "preview" ? "preview" : "round";
    void copyRound(which);
  }
});

/* Remember the CSV <details> state across repaints (toggle does not bubble, so capture it). */
app.addEventListener(
  "toggle",
  (event) => {
    const target = event.target;
    if (target instanceof HTMLDetailsElement && target.classList.contains("export")) exportOpen = target.open;
  },
  true,
);

/* The date input sits invisibly over the friendly label. Safari opens its picker on tap;
   desktop browsers need showPicker() so a click anywhere on the box opens the calendar. */
app.addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement) || target.type !== "date") return;
  const picker = (target as HTMLInputElement & { showPicker?: () => void }).showPicker;
  if (typeof picker !== "function") return;
  try {
    picker.call(target);
  } catch {
    /* Not allowed here (e.g. already open). The native control still works. */
  }
});

app.addEventListener("change", (event) => {
  const target = event.target;
  if (target instanceof HTMLSelectElement && target.dataset.field === "course") {
    state = { ...state, courseId: courseById(target.value).id };
    commit("Saved");
    return;
  }
  if (target instanceof HTMLInputElement && target.dataset.field === "date" && target.value) {
    state = { ...state, date: target.value };
    commit("Saved");
  }
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") flush();
});
window.addEventListener("pagehide", flush);

paint();

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}
