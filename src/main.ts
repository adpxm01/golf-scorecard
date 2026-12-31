// Self-hosted fonts (Latin only), bundled into dist/assets so they work offline on the course.
import "@fontsource/plus-jakarta-sans/latin-600.css";
import "@fontsource/plus-jakarta-sans/latin-700.css";
import "@fontsource/plus-jakarta-sans/latin-800.css";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-500.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/inter/latin-700.css";
import "./styles.css";
import { renderApp, type ConfirmKind, type PanelDone, type PendingMove, type StartUi, type View } from "./render";
import { isContactKind, setContact, setContactNotTracked, syncContact, type ContactGroup } from "./contact";
import { loadCustomCourses, loadState, saveCustomCourses, saveState, upsertCustomCourse } from "./storage";
import {
  addPenalty,
  buildCsv,
  clamp,
  clearApproachIfGir,
  clearHole,
  emptyRound,
  holedOut,
  isPlayed,
  removePenalty,
  roundHasEntries,
  setPenaltyKind,
  setPenaltyShot,
  setTeeObMode,
  stepCount,
  stepScore,
  stepSwings,
  tapGir,
  tapTee,
  todayManila,
  toggleApproach,
  toggleRecovery,
  useCalculatedScore,
} from "./logic";
import {
  COURSES,
  CUSTOM_CHOICE,
  courseById,
  courseFormFrom,
  courseFromBuiltin,
  courseFromCustom,
  customFromForm,
  cyclePar,
  emptyCourseForm,
  isBuiltinId,
  teeNameOf,
  validateCourseForm,
  missingText,
  validateStart,
  type CourseForm,
} from "./courses";
import {
  earlyFinishMessage,
  keepHole,
  leaveCheck,
  nextHole,
  openOnRound,
  PANEL_DONE_MS,
  panelChoice,
  panelDoneText,
  prevHole,
  type KeptHoles,
  type PanelChoice,
} from "./flow";
import { canRedo, canUndo, createHistory, record, redo, replacePresent, undo, type History } from "./history";
import type {
  ApproachMiss,
  Course,
  CustomCourse,
  HoleDraft,
  OtherShot,
  PenaltyKind,
  RecoveryShot,
  RoundState,
  TeeObMode,
  TeeShot,
} from "./types";

const root = document.querySelector<HTMLElement>("#app");
if (!root) throw new Error("Missing #app");
const app: HTMLElement = root;

const STEP_FIELDS = new Set(["chips", "fringePutts", "putts"] as const);
const TEE_SHOTS = new Set<TeeShot>(["F", "L", "R", "B", "H", "OB", "-"]);
const KINDS = new Set<PenaltyKind>(["hazard", "unplayable", "OB-drop", "OB-retee", "lost-drop", "lost-rehit"]);

let copyTimer = 0;
let copyFlash: "round" | "preview" | null = null;
let statusTimer = 0;

/* UI-only state. Kept in memory on purpose: never written to storage. */
let helpOpen: string | null = null;
let pendingMove: PendingMove = null;
let exportOpen = false;
let confirm: ConfirmKind = null;
let recoveryOpen = false;
/** The jump-to-hole picker under the hole title (memory only). */
let pickerOpen = false;
/** The contact picker: which shot's chip is open (memory only). */
let contactOpen: { group: ContactGroup; index: number } | null = null;
/** B3: holes kept as they are with "Keep it" / "Keep N" (index -> snapshot). Memory only. */
let keptHoles: KeptHoles = {};
/** B3: the note briefly holding a just-closed leave-check panel's spot. */
let panelDone: PanelDone = null;
let panelDoneTimer = 0;
let panelShield: HTMLElement | null = null;
/** The course picked in the hole screen's Course select, waiting for "Change course?". */
let pendingCourse: Course | null = null;

let customCourses: CustomCourse[] = loadCustomCourses();
const saved = loadState();
/* The round and its undo/redo history (memory only, capped at 100 steps). */
let history: History<RoundState> | null = saved ? createHistory(saved) : null;
let view: View = openOnRound(saved, todayManila()) ? "holes" : "start";
let status = saved && view === "holes" ? "Restored your in-progress round" : "";
let start: StartUi = freshStart();
/** The course picked before "Type it myself", for Cancel. */
let lastChoice = COURSES[0].id;

function round(): RoundState | null {
  return history ? history.present : null;
}

/* ---------- Start screen state ---------- */

function freshStart(): StartUi {
  const builtin = COURSES[0];
  return computeStart({
    date: todayManila(),
    choice: builtin.id,
    teeName: teeNameOf(builtin),
    form: null,
    course: null,
    errors: {},
    formErrors: {},
  });
}

/** Work out the course the start screen would use, and what (if anything) stops Create Scorecard. */
function computeStart(next: StartUi): StartUi {
  if (next.form) {
    const formErrors = validateCourseForm(next.form);
    const custom = customFromForm(next.form, "preview");
    const course = custom ? courseFromCustom(custom) : null;
    const errors = { ...formErrors, ...validateStart(next.date, course, next.form.teeName) };
    if (!course && !errors.name) errors.name = "Type the course name";
    return { ...next, course, errors, formErrors };
  }
  const custom = customCourses.find((item) => item.id === next.choice);
  const base: Course = custom ? courseFromCustom(custom) : courseById(next.choice);
  const course = courseFromBuiltin(base, next.teeName);
  return { ...next, course, errors: validateStart(next.date, course, next.teeName), formErrors: {} };
}

function setStart(patch: Partial<StartUi>): void {
  start = computeStart({ ...start, ...patch });
}

function defaultTee(choice: string): string {
  const custom = customCourses.find((item) => item.id === choice);
  return custom ? custom.teeName : teeNameOf(courseById(choice));
}

/** While typing in a text box: update the button states and messages without repainting the form. */
function refreshStartControls(): void {
  const create = app.querySelector<HTMLButtonElement>('[data-action="create-scorecard"]');
  const valid = Object.keys(start.errors).length === 0 && start.course !== null;
  if (create) create.disabled = !valid;
  const problem = document.getElementById("start-problem");
  if (problem) {
    const text =
      start.errors.date ?? start.errors.name ?? start.errors.tee ?? start.errors.pars ?? start.errors.yards ?? start.errors.rating ?? start.errors.slope ?? "";
    problem.textContent = text;
    problem.hidden = valid || !text;
  }
  const save = app.querySelector<HTMLButtonElement>('[data-action="cc-save"]');
  if (save) save.disabled = Object.keys(start.formErrors).length > 0;
  const missing = document.getElementById("cc-missing");
  if (missing) {
    missing.textContent = missingText(start.formErrors);
    missing.hidden = Object.keys(start.formErrors).length === 0;
  }
  const errors = document.getElementById("cc-errors");
  if (errors) {
    const list = [start.formErrors.yards, start.formErrors.rating, start.formErrors.slope].filter(Boolean) as string[];
    errors.innerHTML = "";
    for (const text of list) {
      const span = document.createElement("span");
      span.className = "field-error";
      span.textContent = text;
      errors.appendChild(span);
    }
    errors.hidden = list.length === 0;
  }
  const heroTee = document.getElementById("start-hero-tee")?.querySelector("b");
  if (heroTee) heroTee.textContent = start.teeName.trim() || "—";
  const info = document.getElementById("start-course-info");
  if (info && start.course) {
    const c = start.course;
    info.textContent = `Par ${c.pars.reduce((s, p) => s + p, 0)} · ${c.yards === null ? "yards not set" : `${c.yards.toLocaleString("en-US")} yd`}`;
  }
}

function newCourseId(): string {
  let id = `c-${Date.now().toString(36)}`;
  while (customCourses.some((item) => item.id === id) || isBuiltinId(id)) id += "x";
  return id;
}

/** Save the open course form as a custom course. Returns it, or null if the form is not valid. */
function saveCourseForm(form: CourseForm): CustomCourse | null {
  const custom = customFromForm(form, newCourseId());
  if (!custom) return null;
  customCourses = upsertCustomCourse(customCourses, custom);
  if (!saveCustomCourses(customCourses)) status = "Couldn't save on this phone";
  return custom;
}

/* ---------- Painting ---------- */

function paint(): void {
  const y = window.scrollY;
  const active = document.activeElement;
  const focusId = active instanceof HTMLInputElement || active instanceof HTMLSelectElement ? active.id : "";
  const stripX = document.getElementById("hole-strip")?.scrollLeft ?? 0;
  app.innerHTML = renderApp({
    state: round(),
    status,
    copyFlash,
    view,
    helpOpen,
    pendingMove,
    panelDone,
    exportOpen,
    confirm,
    canUndo: history ? canUndo(history) : false,
    canRedo: history ? canRedo(history) : false,
    recoveryOpen,
    pickerOpen,
    contactOpen,
    pendingCourseName: pendingCourse ? `${pendingCourse.name} (${teeNameOf(pendingCourse)})` : "",
    start,
    customCourses,
  });
  if (focusId) document.getElementById(focusId)?.focus({ preventScroll: true });
  keepCurrentHoleInStrip(stripX);
  window.scrollTo(0, y);
}

/* The 18-hole strip scrolls sideways on its own. Keep the golfer's scroll position across
   repaints, and bring the current hole into view when it is off screen. */
function keepCurrentHoleInStrip(previousX: number): void {
  const state = round();
  const strip = document.getElementById("hole-strip");
  const cell = state ? document.getElementById(`hole-${state.current}`) : null;
  if (!strip || !cell) return;
  strip.scrollLeft = previousX;
  const left = cell.offsetLeft - strip.offsetLeft;
  const right = left + cell.offsetWidth;
  const pad = 12;
  if (left - pad < strip.scrollLeft || right + pad > strip.scrollLeft + strip.clientWidth) {
    strip.scrollLeft = left - (strip.clientWidth - cell.offsetWidth) / 2;
  }
}

/* "Saved ✓" fades out in CSS after ~1.5s; drop it afterwards so later repaints don't flash it again.
   Errors are never cleared here: they stay visible until the next successful save. */
function scheduleQuietStatus(): void {
  window.clearTimeout(statusTimer);
  if (status.startsWith("Could") || status.startsWith("Select")) return;
  const shown = status;
  statusTimer = window.setTimeout(() => {
    if (status !== shown) return;
    status = "";
    // Also blank the element now, so a later repaint can't flash "Undone" etc. again.
    const element = document.getElementById("save-status");
    if (element) {
      element.textContent = "";
      element.className = "status status-empty";
    }
  }, 1700);
}

/** A quiet status (Saved, Undone, Redone...) belongs to the screen it was shown on. Errors stay. */
function dropQuietStatus(): void {
  if (status.startsWith("Could") || status.startsWith("Select")) return;
  window.clearTimeout(statusTimer);
  status = "";
}

/** Save the present round straight away (every change auto-saves). */
function persist(nextStatus: string): void {
  const state = round();
  if (!state) return;
  status = saveState(state) ? nextStatus : "Couldn't save on this phone";
  scheduleQuietStatus();
}

/** An edit to the round: one undo step, saved immediately. */
function commit(next: RoundState, nextStatus = "Saved"): void {
  if (!history) return;
  history = record(history, next);
  persist(nextStatus);
  paint();
}

function updateCurrent(next: HoleDraft): void {
  const state = round();
  if (!state) return;
  const draft = state.draft.slice();
  const par = state.course.pars[state.current] ?? 4;
  // A hole that became a GIR drops its (unexported) approach miss, in this one place.
  const fixed = clearApproachIfGir(par, next);
  // Contact, also in this one place: any edit that leaves the hole played marks it tracked (all
  // Good until tagged), except a hole already played before v6 with no contact, which is marked
  // legacy (exports "na" until tagged); a lower full-swing / chip count drops tags from the end.
  const prev = state.draft[state.current];
  draft[state.current] = syncContact(prev, prev ? isPlayed(prev) : false, fixed, isPlayed(fixed));
  commit({ ...state, draft });
}

function flush(): void {
  const state = round();
  if (state) saveState(state);
}

function resetHoleUi(): void {
  endPanelDone();
  helpOpen = null;
  pendingMove = null;
  confirm = null;
  recoveryOpen = false;
  contactOpen = null;
  pickerOpen = false;
}

function goTo(index: number): void {
  const state = round();
  if (!state || !history) return;
  const next = clamp(index, 0, 17);
  pendingMove = null;
  view = "holes";
  if (next === state.current) {
    paint();
    return;
  }
  resetHoleUi();
  // Moving between holes is not an undo step.
  history = replacePresent(history, { ...state, current: next });
  persist("Saved");
  paint();
  window.scrollTo(0, 0);
}

function showView(next: View): void {
  if (next !== view) dropQuietStatus();
  view = next;
  pendingMove = null;
  pickerOpen = false;
  if (confirm === "finish") confirm = null;
  paint();
  window.scrollTo(0, 0);
}

function finishMove(move: Exclude<PendingMove, null>): void {
  if (move === "finish" || move === "summary") showView("summary");
  else goTo(move);
}

/**
 * B3: a leave-check panel button fixes the CURRENT hole and closes the panel; the golfer stays on
 * the hole and moves on with Next (or Previous, a strip box, Round summary) themselves.
 * The panel's spot is held for PANEL_DONE_MS by a note that is not tappable, so the 2nd/3rd tap
 * of an accidental double/triple tap lands on that note and nothing else.
 */
function panelPick(choice: PanelChoice, control: HTMLElement, state: RoundState, hole: HoleDraft): void {
  const panel = control.closest<HTMLElement>(".check-panel");
  const rect = panel?.getBoundingClientRect() ?? null;
  const hadFocus = document.activeElement === control;
  pendingMove = null;
  helpOpen = null;
  recoveryOpen = false;
  contactOpen = null;
  window.clearTimeout(panelDoneTimer);
  removePanelShield();
  panelDone = rect ? { text: panelDoneText(choice), height: rect.height } : null;
  if (choice === "holed-out") updateCurrent(holedOut(hole));
  else if (choice === "use-calculated") updateCurrent(useCalculatedScore(hole));
  else if (choice === "clear-hole") updateCurrent(clearHole());
  else {
    keptHoles = keepHole(keptHoles, state.current, hole);
    paint();
  }
  if (!rect || !panelDone) return;
  const note = document.getElementById("panel-done");
  if (note) {
    // Same screen spot as the panel: if anything above it changed height, scroll by the difference.
    const shift = note.getBoundingClientRect().top - rect.top;
    if (Math.abs(shift) >= 1) window.scrollBy(0, shift);
    if (hadFocus) note.focus({ preventScroll: true });
  }
  // Belt and braces: a transparent catcher over the panel's old screen spot, outside #app.
  const shield = document.createElement("div");
  shield.className = "panel-shield";
  shield.setAttribute("aria-hidden", "true");
  shield.style.top = `${rect.top}px`;
  shield.style.left = `${rect.left}px`;
  shield.style.width = `${rect.width}px`;
  shield.style.height = `${rect.height}px`;
  document.body.appendChild(shield);
  panelShield = shield;
  panelDoneTimer = window.setTimeout(settlePanelDone, PANEL_DONE_MS);
}

/** The closing note's time is up: give the layout back, keep focus near Next. */
function settlePanelDone(): void {
  if (!panelDone) return;
  const noteFocused = document.activeElement?.id === "panel-done";
  endPanelDone();
  paint();
  const next = document.querySelector<HTMLElement>('[data-action="next"]:not([disabled]), [data-action="finish"]');
  if (noteFocused) next?.focus({ preventScroll: true });
  if (next) {
    const box = next.getBoundingClientRect();
    if (box.top >= window.innerHeight || box.bottom <= 0) next.scrollIntoView({ block: "nearest" });
  }
}

function endPanelDone(): void {
  window.clearTimeout(panelDoneTimer);
  panelDone = null;
  removePanelShield();
}

function removePanelShield(): void {
  panelShield?.remove();
  panelShield = null;
}

/**
 * Next, Previous, a strip cell, Finish or Round summary: stop on a hole whose score disagrees
 * with the formula, or that has entries but no shots to green (see shouldCheckBeforeLeaving).
 */
function requestMove(move: Exclude<PendingMove, null>): void {
  const state = round();
  if (state && leaveCheck(state, move, keptHoles)) {
    pendingMove = move;
    paint();
    document.querySelector<HTMLElement>(".check-panel .primary")?.focus({ preventScroll: true });
    document.querySelector(".check-panel")?.scrollIntoView({ block: "nearest" });
    return;
  }
  finishMove(move);
}

function createRound(): void {
  let course = start.course;
  if (start.form) {
    const custom = saveCourseForm(start.form);
    if (!custom) return;
    course = courseFromCustom(custom);
    lastChoice = custom.id;
  }
  if (!course || Object.keys(start.errors).length > 0) return;
  const next = emptyRound(start.date, course);
  history = createHistory(next); // Undo does not reach across rounds.
  keptHoles = {};
  resetHoleUi();
  exportOpen = false;
  view = "holes";
  start = freshStart();
  persist("New round started");
  paint();
  window.scrollTo(0, 0);
}

async function copyRound(which: "round" | "preview"): Promise<void> {
  const state = round();
  if (!state) return;
  const csv = buildCsv(state, state.course);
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

/* ---------- Start screen clicks ---------- */

function startAction(action: string, control: HTMLElement): boolean {
  if (action === "resume-round") {
    if (round()) showView("holes");
    return true;
  }
  if (action === "create-scorecard") {
    const state = round();
    if (Object.keys(start.errors).length > 0 || !start.course) {
      paint();
      return true;
    }
    if (state && roundHasEntries(state)) {
      confirm = "replace";
      paint();
      document.querySelector(".confirm-panel")?.scrollIntoView({ block: "nearest" });
      return true;
    }
    createRound();
    return true;
  }
  if (action === "cc-par" && start.form) {
    const index = Number(control.dataset.index);
    if (!Number.isInteger(index) || index < 0 || index > 17) return true;
    const pars = start.form.pars.slice();
    pars[index] = cyclePar(pars[index]);
    setStart({ form: { ...start.form, pars } });
    paint();
    return true;
  }
  if (action === "cc-save" && start.form) {
    const custom = saveCourseForm(start.form);
    if (!custom) {
      paint();
      return true;
    }
    lastChoice = custom.id;
    setStart({ form: null, choice: custom.id, teeName: custom.teeName });
    if (!status.startsWith("Could")) status = "Course saved";
    scheduleQuietStatus();
    paint();
    return true;
  }
  if (action === "cc-cancel") {
    const choice = start.choice === CUSTOM_CHOICE ? lastChoice : start.choice;
    setStart({ form: null, choice, teeName: defaultTee(choice) });
    paint();
    return true;
  }
  if (action === "cc-edit") {
    const custom = customCourses.find((item) => item.id === start.choice);
    if (custom) {
      setStart({ form: courseFormFrom(custom) });
      paint();
      document.getElementById("cc-name")?.focus({ preventScroll: true });
    }
    return true;
  }
  return false;
}

function outsideHolePicker(event: Event): boolean {
  if (!pickerOpen) return false;
  const target = event.target;
  if (!(target instanceof Element)) return true;
  return !target.closest("#hole-picker") && !target.closest("#hole-pick");
}

/* The first outside tap only closes the hole picker. Wait for click so the same tap can't land
   on a different control after the layout changes. Don't cancel pointerdown: scrolling still works. */
for (const type of ["pointerdown", "pointerup", "mousedown", "mouseup", "touchstart", "touchend"]) {
  document.addEventListener(
    type,
    (event) => {
      if (!outsideHolePicker(event)) return;
      event.stopPropagation();
      // Keep focus and native date/course pickers from taking the dismissing tap.
      if (type === "mousedown") {
        event.preventDefault();
      } else if (type === "pointerup" || type === "mouseup") {
        const target = event.target;
        if (
          event.cancelable &&
          target instanceof Element &&
          (target.matches("select, input, textarea") || target.closest("label"))
        ) {
          event.preventDefault();
        }
      }
    },
    { capture: true, passive: false },
  );
}

document.addEventListener(
  "click",
  (event) => {
    if (!outsideHolePicker(event)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    pickerOpen = false;
    contactOpen = null;
    paint();
    focusHolePick();
  },
  true,
);

app.addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const control = target.closest<HTMLElement>("[data-action]");
  const action = control?.dataset.action ?? "";
  // The contact picker closes on any tap outside it (a tap on another control still does its job).
  if (contactOpen && !action.startsWith("contact-") && !target.closest(".contact-pop")) {
    contactOpen = null;
    if (!control) paint();
  }
  if (!control) return;

  /* The leave-hole check and the confirm steps only last until the golfer does something else. */
  const choice = panelChoice(action);
  if (!choice) pendingMove = null;
  // Any deliberate tap on a control ends the closing note straight away.
  if (panelDone) endPanelDone();
  const openConfirm = confirm;
  if (action !== "confirm-clear" && action !== "cancel-clear") confirm = null;

  if (action === "help") {
    const key = control.dataset.help ?? null;
    helpOpen = helpOpen === key ? null : key;
    paint();
    return;
  }
  if (action === "cancel-clear") {
    const was = confirm;
    confirm = null;
    paint();
    if (was === "finish") {
      document.querySelector<HTMLElement>('[data-action="finish"]')?.focus({ preventScroll: true });
    }
    return;
  }
  if (action === "confirm-clear") {
    confirm = null;
    const kind = control.dataset.kind;
    if (kind === "replace" && openConfirm === "replace") {
      createRound();
      return;
    }
    const state = round();
    if (!state) return;
    if (kind === "course" && openConfirm === "course" && pendingCourse) {
      const course = pendingCourse;
      pendingCourse = null;
      commit({ ...state, courseId: course.id, course });
      return;
    }
    if (kind === "finish" && openConfirm === "finish") {
      // Keep the existing leave-hole check.
      requestMove("finish");
      return;
    }
    if (kind === "hole" && openConfirm === "hole") {
      helpOpen = null;
      updateCurrent(clearHole());
      return;
    }
    if (kind === "round" && openConfirm === "round") {
      const cleared: RoundState = { ...emptyRound(state.date, state.course), courseId: state.courseId };
      resetHoleUi();
      keptHoles = {};
      commit(cleared, "Round cleared");
      if (view === "holes") window.scrollTo(0, 0);
      return;
    }
    paint();
    return;
  }
  if (startAction(action, control)) return;
  if (action === "new-round") {
    resetHoleUi();
    start = freshStart();
    showView("start");
    return;
  }

  const state = round();
  if (!state || !history) return;
  const hole = state.draft[state.current];
  const par = state.course.pars[state.current] ?? 4;

  if (action === "undo" || action === "redo") {
    const next = action === "undo" ? undo(history) : redo(history);
    if (next === history) return;
    history = next;
    resetHoleUi();
    persist(action === "undo" ? "Undone" : "Redone");
    paint();
    return;
  }
  if (action === "clear-hole") {
    confirm = "hole";
    paint();
    document.querySelector(".confirm-panel")?.scrollIntoView({ block: "nearest" });
    return;
  }
  if (action === "clear-round") {
    confirm = "round";
    paint();
    document.querySelector(".confirm-panel")?.scrollIntoView({ block: "nearest" });
    return;
  }
  if (action === "gir") {
    updateCurrent(tapGir(par, hole));
    return;
  }
  if (choice) {
    if (pendingMove === null) return; // the panel is already gone
    panelPick(choice, control, state, hole);
    return;
  }
  if (action === "finish") {
    if (earlyFinishMessage(state)) {
      confirm = "finish";
      paint();
      document.querySelector<HTMLElement>('.finish-confirm [data-action="cancel-clear"]')?.focus({ preventScroll: true });
      document.querySelector(".finish-confirm")?.scrollIntoView({ block: "nearest" });
      return;
    }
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
  if (action === "picker") {
    pickerOpen = !pickerOpen;
    paint();
    // The picker sits at the top of the hole card, just under the sticky title.
    if (pickerOpen) window.scrollTo(0, 0);
    if (pickerOpen) focusPickerCell(state.current);
    else focusHolePick();
    return;
  }
  if (action === "picker-close") {
    pickerOpen = false;
    paint();
    focusHolePick();
    return;
  }
  if (action === "pick-hole") {
    const index = Number(control.dataset.index);
    pickerOpen = false;
    if (!Number.isInteger(index) || index === state.current) {
      paint();
      focusHolePick();
      return;
    }
    requestMove(clamp(index, 0, 17));
    // Moved: focus the new hole's title. Stopped by the leave check: the panel already has focus.
    if (pendingMove === null) focusHolePick();
    return;
  }
  if (action === "prev" || action === "next") {
    // Round the corner (18 -> 1, 1 -> 18) only where flow.ts says it makes sense.
    const to = action === "prev" ? prevHole(state) : nextHole(state);
    if (to !== null) requestMove(to);
    return;
  }
  if (action === "tee" && TEE_SHOTS.has(control.dataset.value as TeeShot)) {
    updateCurrent(tapTee(par, hole, control.dataset.value as TeeShot));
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
  if (action === "recovery-open") {
    recoveryOpen = !recoveryOpen;
    paint();
    return;
  }
  if (action === "recovery") {
    const value = control.dataset.value;
    if (value === "None" || value === "2nd" || value === "3rd" || value === "4th+") {
      recoveryOpen = false;
      updateCurrent(toggleRecovery(hole, value as "None" | RecoveryShot));
    }
    return;
  }
  if (action === "contact-chip") {
    const group = control.dataset.group === "chips" ? "chips" : "swings";
    const index = Number(control.dataset.index);
    if (!Number.isInteger(index)) return;
    const same = contactOpen !== null && contactOpen.group === group && contactOpen.index === index;
    contactOpen = same ? null : { group, index };
    paint();
    if (!same) {
      document.querySelector<HTMLElement>('.contact-pop [aria-pressed="true"]')?.focus({ preventScroll: true });
      document.querySelector(".contact-pop")?.scrollIntoView({ block: "nearest" });
    }
    return;
  }
  if (action === "contact-close") {
    const open = contactOpen;
    contactOpen = null;
    paint();
    if (open) refocusContactChip(open);
    return;
  }
  if (action === "contact-pick") {
    const open = contactOpen;
    const value = control.dataset.value;
    contactOpen = null;
    if (open && isContactKind(value)) {
      updateCurrent(setContact(hole, open.group, open.index, value));
      refocusContactChip(open);
    } else paint();
    return;
  }
  if (action === "contact-skip") {
    contactOpen = null;
    updateCurrent(setContactNotTracked(hole, !hole.contact?.notTracked));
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
    else if (field === "swings") updateCurrent(stepSwings(par, hole, delta));
    else if (STEP_FIELDS.has(field as "chips")) updateCurrent(stepCount(hole, field as "chips", delta));
    return;
  }
  if (action === "use-calculated") {
    updateCurrent(useCalculatedScore(hole));
    return;
  }
  if (action === "copy") {
    const which = control.dataset.which === "preview" ? "preview" : "round";
    void copyRound(which);
  }
});

/** After the picker closes, keep keyboard / VoiceOver focus on the shot that was being tagged. */
function refocusContactChip(open: { group: ContactGroup; index: number }): void {
  document
    .querySelector<HTMLElement>(`[data-action="contact-chip"][data-group="${open.group}"][data-index="${open.index}"]`)
    ?.focus({ preventScroll: true });
}

function focusHolePick(): void {
  document.getElementById("hole-pick")?.focus({ preventScroll: true });
}

function focusPickerCell(index: number): void {
  document.getElementById(`pick-${index}`)?.focus({ preventScroll: true });
}

/* The jump-to-hole picker: Escape closes it; arrow keys move around the 1-18 grid (Tab works too). */
document.addEventListener("keydown", (event) => {
  if (!pickerOpen) return;
  if (event.key === "Escape") {
    event.preventDefault();
    pickerOpen = false;
    paint();
    focusHolePick();
    return;
  }
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !active.classList.contains("pick-cell")) return;
  const index = Number(active.dataset.index);
  const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 };
  if (!Number.isInteger(index) || !(event.key in step)) return;
  event.preventDefault();
  focusPickerCell(clamp(index + step[event.key], 0, 17));
});

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || !contactOpen) return;
  const open = contactOpen;
  contactOpen = null;
  paint();
  refocusContactChip(open);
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

const FORM_FIELDS: Record<string, keyof CourseForm> = {
  "cc-name": "name",
  "cc-tee": "teeName",
  "cc-yards": "yards",
  "cc-rating": "rating",
  "cc-slope": "slope",
};

/* Typing in the start screen: keep the form in memory, update buttons without a repaint. */
app.addEventListener("input", (event) => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  const field = target.dataset.field ?? "";
  if (field === "start-tee") {
    setStart({ teeName: target.value });
    refreshStartControls();
    return;
  }
  const key = FORM_FIELDS[field];
  if (key && start.form) {
    setStart({ form: { ...start.form, [key]: target.value } });
    refreshStartControls();
  }
});

app.addEventListener("change", (event) => {
  const target = event.target;
  if (target instanceof HTMLSelectElement && target.dataset.field === "start-course") {
    const choice = target.value;
    if (choice === CUSTOM_CHOICE) {
      if (start.choice !== CUSTOM_CHOICE && !start.form) lastChoice = start.choice;
      setStart({ choice, form: emptyCourseForm() });
      paint();
      document.getElementById("cc-name")?.focus({ preventScroll: true });
      return;
    }
    lastChoice = choice;
    setStart({ choice, form: null, teeName: defaultTee(choice) });
    paint();
    return;
  }
  if (target instanceof HTMLInputElement && target.dataset.field === "start-date") {
    setStart({ date: target.value });
    paint();
    return;
  }
  const state = round();
  if (!state) return;
  if (target instanceof HTMLSelectElement && target.dataset.field === "course") {
    const custom = customCourses.find((item) => item.id === target.value);
    if (!custom && !isBuiltinId(target.value)) return;
    const course = custom ? courseFromCustom(custom) : courseById(target.value);
    if (roundHasEntries(state)) {
      // Ask first. The repaint puts the select back on the round's course until Change is tapped.
      pendingCourse = course;
      confirm = "course";
      paint();
      document.querySelector(".confirm-panel")?.scrollIntoView({ block: "nearest" });
      return;
    }
    commit({ ...state, courseId: course.id, course });
    return;
  }
  if (target instanceof HTMLInputElement && target.dataset.field === "date" && target.value) {
    commit({ ...state, date: target.value });
  }
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") flush();
});
window.addEventListener("pagehide", flush);

if (status) scheduleQuietStatus();
paint();

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}
