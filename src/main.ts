import "./styles.css";
import { renderApp } from "./render";
import { clearState, loadState, saveState } from "./storage";
import {
  addPenalty,
  buildCsv,
  clamp,
  emptyRound,
  removePenalty,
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

const saved = loadState();
let state: RoundState = saved ?? emptyRound(todayLocal());
let status = saved ? "Restored your in-progress round" : "";
if (saved) shouldPersist = true;

function paint(): void {
  const y = window.scrollY;
  const active = document.activeElement;
  const focusId = active instanceof HTMLInputElement || active instanceof HTMLSelectElement ? active.id : "";
  app.innerHTML = renderApp({ state, status, resetArmed, copyFlash });
  if (focusId) document.getElementById(focusId)?.focus({ preventScroll: true });
  window.scrollTo(0, y);
}

function commit(nextStatus: string): void {
  shouldPersist = true;
  status = saveState(state) ? nextStatus : "Couldn't save on this phone";
  paint();
}

function updateCurrent(next: RoundState["draft"][number]): void {
  const draft = state.draft.slice();
  draft[state.current] = next;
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
  paint();
}

function goTo(index: number): void {
  const next = clamp(index, 0, 17);
  if (next === state.current) return;
  state = { ...state, current: next };
  commit("Saved");
}

async function copyRound(which: "round" | "preview"): Promise<void> {
  const csv = buildCsv(state, courseById(state.courseId));
  const ok = await copyText(csv);
  if (!ok) {
    status = "Select the round text and copy it";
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

  if (action === "hole") {
    goTo(Number(control.dataset.index));
    return;
  }
  if (action === "prev") {
    goTo(state.current - 1);
    return;
  }
  if (action === "next") {
    goTo(state.current + 1);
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
