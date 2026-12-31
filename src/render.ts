import { CONTACT_OPTIONS, contactLabel, contactSlots, type ContactGroup } from "./contact";
import { COURSES, CUSTOM_CHOICE, missingText, parTotal, teeNameOf, type CourseForm, type SetupErrors } from "./courses";
import {
  attentionMessage,
  flagNote,
  flagText,
  holesToCheck,
  friendlyDate,
  girButtonOn,
  holeTone,
  formatToPar,
  earlyFinishMessage,
  finishButton,
  navLabels,
  nineLabels,
  nineStatus,
  obModeLabel,
  offerCalculated,
  scoreEquation,
  scoreToPar,
  shouldCheckBeforeLeaving,
  type LeaveCheck,
} from "./flow";
import {
  APPROACH_OPTIONS,
  buildCsv,
  countsAsPlayed,
  coursePar,
  girSwings,
  isEmptyHole,
  isPlayed,
  LIMITS,
  mismatchMessage,
  needsAttention,
  needsPutts,
  PENALTY_OPTIONS,
  REHIT_HINT,
  roundHasEntries,
  showApproachMiss,
  showSmartHint,
  shownSwings,
  summarize,
  teePenaltyLabel,
  totalPenalties,
} from "./logic";
import type { ApproachMiss, Course, CustomCourse, HoleDraft, RecoveryShot, RoundState, TeeObMode, TeeShot } from "./types";

const SWINGS_HELP =
  "Count every real full swing, a whiff too: the tee shot, any re-tee or re-hit, and every swing after that. " +
  "Don't count chips, fringe putts, putts or penalty strokes. A drop is not a swing. " +
  "OB re-tee: both tee swings count, +1 penalty. OB drop: only the OB swing counts, +2 penalty. " +
  "Shots to green = full swings + chips + fringe putts.";

const PUNCH_HELP =
  "Tap when trees, bushes, or a high bunker lip block a normal shot toward the green, forcing a punch-out or sideways chip. " +
  "2nd = the shot after the tee shot, 3rd = the shot after that, 4th+ = later. " +
  "Don't count normal rough with a clear shot, planned layups, normal bunker shots, or chips around the green.";

const PENALTY_HELP =
  "2nd = your 2nd shot, 3rd+ = a later shot. Lost ball, re-hit: both swings go in Full swings, +1. " +
  "Lost ball, drop: count the lost swing, +2. Hazard or unplayable: count the swing into trouble, +1. " +
  "Penalty strokes and drops are never swings.";

const CHIPS_HELP =
  "Chips and pitches around the green. Fringe putts are putts from off the green. Both count as shots to green, not as swings.";

/** Display labels only. Stored values stay F / L / R / B / H / OB / -. */
const TEE_BUTTONS: { id: TeeShot; text: string; label: string }[] = [
  { id: "F", text: "Fairway", label: "Fairway" },
  { id: "L", text: "Left", label: "Missed left" },
  { id: "R", text: "Right", label: "Missed right" },
  { id: "B", text: "Bunker", label: "Bunker" },
  { id: "H", text: "Hazard", label: "Hazard" },
  { id: "OB", text: "OB", label: "Out of bounds" },
  { id: "-", text: "Par 3 / none", label: "None / par 3" }, // wraps only before "none"
];

const RECOVERY_BUTTONS: { id: "None" | RecoveryShot; text: string; label: string }[] = [
  { id: "None", text: "None", label: "None" },
  { id: "2nd", text: "2nd", label: "2nd shot (after tee)" },
  { id: "3rd", text: "3rd", label: "3rd shot (after 2nd)" },
  { id: "4th+", text: "4th+", label: "4th+ shot" },
];

export type View = "start" | "holes" | "summary";
/** Where the golfer was going when the leave-hole check stopped them: a hole index, Finish or Round summary. */
export type PendingMove = number | "finish" | "summary" | null;

export type PanelDone = { text: string; height: number } | null;
/** Which confirm step is open: clear this hole, clear the round, or replace the round with a new one. */
export type ConfirmKind = "hole" | "round" | "replace" | "course" | "finish" | null;

/** Start screen, in memory only. */
export interface StartUi {
  date: string;
  /** A built-in id, a custom course id, or CUSTOM_CHOICE. */
  choice: string;
  teeName: string;
  /** The "Type it myself" / Edit form, when open. */
  form: CourseForm | null;
  /** The course the start screen would use (null when the form is not valid yet). */
  course: Course | null;
  errors: SetupErrors;
  formErrors: SetupErrors;
}

export interface RenderOptions {
  state: RoundState | null;
  status: string;
  copyFlash: "round" | "preview" | null;
  view: View;
  helpOpen: string | null;
  pendingMove: PendingMove;
  /** B3: the short note holding a just-closed leave-check panel's spot (height in px), or null. */
  panelDone: PanelDone;
  exportOpen: boolean;
  confirm: ConfirmKind;
  canUndo: boolean;
  canRedo: boolean;
  /** The Recovery row's None / 2nd / 3rd / 4th+ choices are open (memory only). */
  recoveryOpen: boolean;
  /** The jump-to-hole picker is open (memory only). */
  pickerOpen: boolean;
  /** The contact picker's open shot, or null (memory only). */
  contactOpen: { group: ContactGroup; index: number } | null;
  /** Name of the course waiting for "Change course?" (confirm === "course"). */
  pendingCourseName: string;
  start: StartUi;
  customCourses: CustomCourse[];
}

export function renderApp(options: RenderOptions): string {
  const { state, view } = options;
  if (view === "start" || !state) {
    return `${topbar(options, esc("Golf Scorecard"), null)}<div class="wrap">${startScreen(options)}</div>`;
  }
  const par = state.course.pars[state.current] ?? 4;
  // No-break spaces keep "Hole 1" and "Par 4" whole when the title wraps on a 320px phone.
  const title = view === "summary" ? "Round summary" : `Hole\u00a0${state.current + 1} · Par\u00a0${par}`;
  // On the hole screen the title is the jump-to-hole button: "Hole 10 · Par 4 ▾".
  const titleHtml =
    view === "summary"
      ? esc(title)
      : `<button type="button" id="hole-pick" class="title-btn" data-action="picker" aria-expanded="${
          options.pickerOpen ? "true" : "false"
        }" aria-controls="hole-picker" aria-label="${esc(`${title}. Jump to hole`)}">${esc(title)}<span class="caret" aria-hidden="true">▾</span></button>`;
  return `${topbar(options, titleHtml, state)}<div class="wrap">${view === "summary" ? summaryScreen(options, state) : holeScreen(options, state)}</div>`;
}

/** titleHtml is ready markup (escaped by the caller). */
function topbar(options: RenderOptions, titleHtml: string, state: RoundState | null): string {
  const toPar = state ? scoreToPar(state, state.course) : null;
  const nines = state ? nineLabels(state) : [];
  const check = state ? holesToCheck(state) : null;
  const toParHtml = toPar
    ? `<p id="live-strip" class="topar${toPar.thru ? ` topar-${toPar.diff > 0 ? "over" : toPar.diff < 0 ? "under" : "even"}` : ""}">${
        toPar.thru ? `<b>${esc(formatToPar(toPar.diff))}</b> <span class="keep">thru ${toPar.thru}</span>` : `No scores <span class="keep">yet</span>`
      }</p>`
    : "";
  const history = state
    ? `<div class="history" role="group" aria-label="Undo and redo">
        <button type="button" class="tap icon-btn" data-action="undo" aria-label="Undo"${options.canUndo ? "" : " disabled"}>${UNDO_ICON}</button>
        <button type="button" class="tap icon-btn" data-action="redo" aria-label="Redo"${options.canRedo ? "" : " disabled"}>${REDO_ICON}</button>
      </div>`
    : "";
  return `
    <header class="topbar${state ? "" : " topbar-brand"}">
      <div class="topbar-inner">
        <div class="topbar-row">
          <h1 class="topbar-title">${state ? "" : `<span class="brand-mark" aria-hidden="true">${FLAG_ICON}</span>`}${titleHtml}</h1>
          ${toParHtml}
          ${history}
        </div>
        <div class="topbar-row topbar-sub">
          <p class="nines">${nines.map((text) => `<span class="nine">${esc(text)}</span>`).join("")}${
            check && check.total ? `<span class="needs-note">! ${esc(flagText(check))}</span>` : ""
          }</p>
          <p id="save-status" class="status status-${statusKind(options.status)}" role="status" aria-live="polite">${esc(statusText(options.status))}</p>
        </div>
      </div>
    </header>`;
}

/** Flagstick on a green: the club emblem (start screen). */
const FLAG_ICON = `<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M7.5 20.5V3.2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M8 3.5 17.5 7 8 10.5Z" fill="#d9a943"/><ellipse cx="9" cy="20.6" rx="6.5" ry="1.9" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>`;
const FLAG_ICON_LG = FLAG_ICON.replace('width="22" height="22"', 'width="30" height="30"');

const UNDO_ICON = `<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M9 7 4 12l5 5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M4.5 12H15a5 5 0 0 1 0 10h-3" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>`;
const REDO_ICON = `<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m15 7 5 5-5 5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M19.5 12H9a5 5 0 0 0 0 10h3" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>`;

/* ---------- Start screen ---------- */

function startScreen(options: RenderOptions): string {
  const { state, start, customCourses, confirm } = options;
  const inProgress = state !== null && roundHasEntries(state);
  const valid = Object.keys(start.errors).length === 0 && start.course !== null;
  const problem = firstError(start.errors);
  return `
    ${inProgress && state ? resumeCard(state) : ""}
    <section class="card start-card" aria-label="New round">
      ${startHero(start, customCourses, inProgress)}
      <div class="start-body">
      <div class="setup start-setup">
        ${dateField("start-date", "start-date", start.date)}
        <label class="field" for="start-course">Course
          <span class="select-box">
            <span class="select-text" aria-hidden="true">${esc(choiceLabel(start.choice, customCourses))}</span>
            <select id="start-course" data-field="start-course">
              ${courseOptions(start.choice, customCourses)}
              <option value="${CUSTOM_CHOICE}"${start.choice === CUSTOM_CHOICE ? " selected" : ""}>Type it myself…</option>
            </select>
          </span>
        </label>
      </div>
      ${start.form ? courseFormBlock(start.form, start.formErrors) : startCourseInfo(start, customCourses)}
      ${confirm === "replace" && state ? replacePanel(state) : ""}
      <button type="button" class="tap primary create-btn" data-action="create-scorecard"${valid ? "" : " disabled"}>Create Scorecard</button>
      <p id="start-problem" class="start-problem"${valid || !problem ? " hidden" : ""}>${esc(problem)}</p>
      </div>
    </section>`;
}

/** The scorecard "cover": emblem, course name and Tees / Par / Yards pills. Display only. */
function startHero(start: StartUi, customCourses: CustomCourse[], inProgress: boolean): string {
  const course = start.course;
  const name = start.form ? start.form.name.trim() || "Your course" : course ? course.name : choiceLabel(start.choice, customCourses);
  const tee = start.form ? start.form.teeName.trim() : start.teeName.trim();
  const par = start.form ? parTotal(start.form.pars) : course ? coursePar(course) : null;
  const yards = course && course.yards !== null ? `${course.yards.toLocaleString("en-US")} yd` : "";
  const pill = (label: string, value: string, id = "") =>
    `<span class="meta-pill"${id ? ` id="${id}"` : ""}><span class="meta-k">${label}</span> <b>${esc(value)}</b></span>`;
  return `<div class="start-hero">
      <div class="start-hero-top">
        <span class="hero-emblem" aria-hidden="true">${FLAG_ICON_LG}</span>
        <h2 class="hero-eyebrow">${inProgress ? "Or start a new round" : "New round"}</h2>
      </div>
      <p class="hero-course">${esc(name)}</p>
      <p class="start-pills">${pill("Tees", tee || "—", "start-hero-tee")}${par !== null ? pill("Par", String(par)) : ""}${yards ? pill("Yards", yards.replace(" yd", "")) : ""}</p>
    </div>`;
}

function resumeCard(state: RoundState): string {
  const toPar = scoreToPar(state, state.course);
  const played = state.draft.filter(countsAsPlayed).length;
  const where = toPar.thru ? `${formatToPar(toPar.diff)} thru ${toPar.thru}` : `${played} of 18 holes entered`;
  return `<section class="card resume-card" aria-label="Round in progress">
      <h2 class="card-title">Round in progress</h2>
      <p class="resume-line"><b>${esc(state.course.name)}</b></p>
      <p class="resume-line">${esc(friendlyDate(state.date))} · ${esc(teeNameOf(state.course))} tees · ${esc(where)}</p>
      <button type="button" class="tap primary resume-btn" data-action="resume-round">Resume round · Hole ${state.current + 1}</button>
    </section>`;
}

function replacePanel(state: RoundState): string {
  return `<div class="check-panel confirm-panel" role="alert">
      <p class="check-text">Replace your round in progress?</p>
      <p class="check-sub">${esc(state.course.name)}, ${esc(friendlyDate(state.date))}. The new scorecard takes its place and it can't be undone.</p>
      <button type="button" class="tap danger" data-action="confirm-clear" data-kind="replace">Replace it with a new round</button>
      <button type="button" class="tap" data-action="cancel-clear">Cancel</button>
    </div>`;
}

function startCourseInfo(start: StartUi, customCourses: CustomCourse[]): string {
  const course = start.course;
  const custom = customCourses.find((item) => item.id === start.choice);
  const info = course
    ? `Par ${coursePar(course)} · ${course.yards === null ? "yards not set" : `${course.yards.toLocaleString("en-US")} yd`}`
    : "";
  return `<div class="tee-line">
      <label class="field tee-field" for="start-tee">Tees
        <input id="start-tee" class="text-input" data-field="start-tee" type="text" value="${esc(start.teeName)}" autocomplete="off" autocapitalize="words" spellcheck="false" maxlength="30" aria-describedby="start-course-info">
      </label>
      ${custom ? `<button type="button" class="tap edit-btn" data-action="cc-edit">Edit course</button>` : ""}
    </div>
    <p id="start-course-info" class="course-info sr-only">${esc(info)}</p>`;
}

function courseFormBlock(form: CourseForm, errors: SetupErrors): string {
  const total = parTotal(form.pars);
  const valid = Object.keys(errors).length === 0;
  const err = (key: keyof SetupErrors) =>
    errors[key] && key !== "name" && key !== "tee" ? `<span class="field-error">${esc(errors[key] ?? "")}</span>` : "";
  return `<div class="cc-form" role="group" aria-label="${form.id ? "Edit course" : "Type in a course"}">
      <h3 class="label cc-title">${form.id ? "Edit course" : "Your course"}</h3>
      <label class="field" for="cc-name">Course name
        <input id="cc-name" class="text-input" data-field="cc-name" type="text" value="${esc(form.name)}" autocomplete="off" autocapitalize="words" spellcheck="false" maxlength="60" required>
      </label>
      <label class="field" for="cc-tee">Tees
        <input id="cc-tee" class="text-input" data-field="cc-tee" type="text" value="${esc(form.teeName)}" placeholder="e.g. Blue" autocomplete="off" autocapitalize="words" spellcheck="false" maxlength="30" required>
      </label>
      <div class="par-head">
        <span class="label">Pars <span class="opt-inline">tap a hole to change it</span></span>
        <span id="cc-par-total" class="par-total">Par ${total}</span>
      </div>
      <div class="par-grid" role="group" aria-label="Pars, tap a hole to change 4, 5, 3">
        ${form.pars
          .map(
            (par, index) =>
              `<button type="button" class="tap par-cell par-${par}${index === 9 ? " back-nine" : ""}" data-action="cc-par" data-index="${index}" aria-label="Hole ${index + 1}, par ${par}"><span class="hn">${index + 1}</span><b>${par}</b></button>`,
          )
          .join("")}
      </div>
      <div class="opt-fields">
        <label class="field" for="cc-yards">Yards <span class="opt-inline">optional</span>
          <input id="cc-yards" class="text-input" data-field="cc-yards" type="text" inputmode="numeric" value="${esc(form.yards)}" autocomplete="off" maxlength="5">
        </label>
        <label class="field" for="cc-rating">Rating <span class="opt-inline">optional</span>
          <input id="cc-rating" class="text-input" data-field="cc-rating" type="text" inputmode="decimal" value="${esc(form.rating)}" autocomplete="off" maxlength="5">
        </label>
        <label class="field" for="cc-slope">Slope <span class="opt-inline">optional</span>
          <input id="cc-slope" class="text-input" data-field="cc-slope" type="text" inputmode="numeric" value="${esc(form.slope)}" autocomplete="off" maxlength="3">
        </label>
      </div>
      <p id="cc-errors" class="field-errors"${err("yards") || err("rating") || err("slope") ? "" : " hidden"}>${err("yards")}${err("rating")}${err("slope")}</p>
      <p class="help cc-note">Rating and slope stay with the course. They are not in the round CSV.</p>
      <div class="link-row">
        <button type="button" class="tap" data-action="cc-cancel">Cancel</button>
        <button type="button" class="tap" data-action="cc-save"${valid ? "" : " disabled"} aria-describedby="cc-missing">Save course</button>
      </div>
      <p id="cc-missing" class="start-problem cc-missing"${valid ? " hidden" : ""}>${esc(missingText(errors))}</p>
    </div>`;
}

function courseOptions(selected: string, customCourses: CustomCourse[]): string {
  const builtins = COURSES.map(
    (item) => `<option value="${esc(item.id)}"${item.id === selected ? " selected" : ""}>${esc(item.name)}</option>`,
  ).join("");
  if (customCourses.length === 0) return builtins;
  const customs = customCourses
    .map(
      (item) =>
        `<option value="${esc(item.id)}"${item.id === selected ? " selected" : ""}>${esc(item.name)} (${esc(item.teeName)})</option>`,
    )
    .join("");
  return `<optgroup label="Courses">${builtins}</optgroup><optgroup label="My courses">${customs}</optgroup>`;
}

function choiceLabel(choice: string, customCourses: CustomCourse[]): string {
  if (choice === CUSTOM_CHOICE) return "Type it myself…";
  const custom = customCourses.find((item) => item.id === choice);
  if (custom) return `${custom.name} (${custom.teeName})`;
  return (COURSES.find((item) => item.id === choice) ?? COURSES[0]).name;
}

function firstError(errors: SetupErrors): string {
  return errors.date ?? errors.name ?? errors.tee ?? errors.pars ?? errors.yards ?? errors.rating ?? errors.slope ?? "";
}

/* ---------- Hole screen ---------- */

function holeScreen(options: RenderOptions, state: RoundState): string {
  const { helpOpen, pendingMove, confirm } = options;
  const course = state.course;
  const hole = state.draft[state.current];
  const par = course.pars[state.current] ?? 4;
  const mismatch = mismatchMessage(hole) !== null;
  const attention = needsAttention(hole);
  const pending = pendingMove === null ? null : shouldCheckBeforeLeaving(state, pendingMove);
  const girOn = girButtonOn(par, hole);
  const gir = girSwings(par, hole);
  const finish = finishButton(state);
  const swings = shownSwings(par, hole);
  // While the leave-hole check panel is open it carries the warning; hide the inline copy.
  // The panel's closing note keeps them hidden too, so nothing above it moves for that moment.
  const inlineHidden = pending || options.panelDone ? " hidden" : "";

  return `
    <section class="card hole-card" aria-label="Hole ${state.current + 1}">
      <h2 class="sr-only">Hole ${state.current + 1} · Par ${par}</h2>
      ${holePicker(state, options.pickerOpen)}
      <h3 class="label sec-label eyebrow">Tee shot</h3>
      <div class="tee-grid" role="group" aria-label="Tee shot">
        ${TEE_BUTTONS.map((button) =>
          choiceButton({
            action: "tee",
            value: button.id,
            pressed: hole.tee === button.id,
            label: button.label,
            className: `tee-btn${button.id === "-" ? " tee-none" : ""}`,
            body: esc(button.text),
          }),
        ).join("")}
      </div>
      ${hole.tee === "OB" ? obPanel(hole) : ""}
      ${hole.tee === "H" ? `<p id="tee-penalty" class="pen-note">${esc(teePenaltyLabel(hole))}</p>` : ""}

      <div class="row">
        <div class="row-label">
          <h3 class="label">Full swings</h3>
          ${helpButton("swings", helpOpen, "Full swings")}
        </div>
        ${stepper("swings", swings, LIMITS.swings[0], LIMITS.swings[1], "Full swings", hole.swingsSet ? "" : "is-suggested")}
      </div>
      ${helpText("swings", helpOpen, SWINGS_HELP)}

      <div class="pair-row">
        ${
          gir === null
            ? ""
            : `<button type="button" class="tap gir-btn${girOn ? " is-on" : ""}" data-action="gir" aria-pressed="${girOn ? "true" : "false"}" aria-label="Green in regulation: set full swings to ${gir}">Green in reg. <span class="gir-n">${gir}</span></button>`
        }
        <button type="button" class="tap add-pen-btn" data-action="add-penalty">+ Add penalty</button>
      </div>
      ${hole.penalties.length ? penaltyRows(hole, helpOpen) : ""}
      ${recoveryBlock(hole, helpOpen, options.recoveryOpen)}
      ${showApproachMiss(par, hole) ? approachBlock(hole) : ""}

      <div class="sg-pair">
        <div class="row">
          <div class="row-label">
            <h3 class="label">Chips</h3>
            ${helpButton("chips", helpOpen, "Chips and fringe putts")}
          </div>
          ${stepper("chips", hole.chips, LIMITS.chips[0], LIMITS.chips[1], "Chips")}
        </div>
        <div class="row">
          <div class="row-label"><h3 class="label">Fringe putts</h3></div>
          ${stepper("fringePutts", hole.fringePutts, LIMITS.fringePutts[0], LIMITS.fringePutts[1], "Fringe putts")}
        </div>
      </div>
      ${helpText("chips", helpOpen, CHIPS_HELP)}
      <div class="row">
        <div class="row-label"><h3 class="label">Putts</h3></div>
        ${stepper("putts", hole.putts, LIMITS.putts[0], LIMITS.putts[1], "Putts", "stepper-putts")}
      </div>
      ${isPlayed(hole) ? contactBlock(hole, options.contactOpen) : ""}

      <div class="score-block score-band">
        <div class="row">
          <div class="row-label score-label">
            <h3 class="label label-score">Score</h3>
            <p id="score-equation" class="${mismatch ? "equation bad" : "equation"}">${esc(scoreEquation(hole))}</p>
          </div>
          ${stepper("score", hole.score, LIMITS.score[0], LIMITS.score[1], "Score", "stepper-lg")}
        </div>
        ${
          attention
            ? `<p id="attention-note" class="hint attention-note"${inlineHidden}>${
                needsPutts(hole) ? "Doesn't count yet: add putts, or set the score if you holed out." : "This hole doesn't count yet. Add full swings."
              }</p>`
            : ""
        }
        ${mismatch ? `<p id="score-warning" class="warning"${inlineHidden}>! ${esc(mismatchMessage(hole) ?? "")}</p>` : ""}
        ${mismatch && showSmartHint(hole) ? `<p id="score-hint" class="hint">${esc(REHIT_HINT)}</p>` : ""}
        ${mismatch ? `<button type="button" class="tap add-btn" data-action="use-calculated"${inlineHidden}>Use calculated score</button>` : ""}
      </div>

      ${pending ? checkPanel(pending, hole) : options.panelDone ? panelDoneNote(options.panelDone) : ""}
      ${
        finish && confirm === "finish" && earlyFinishMessage(state)
          ? `<div class="check-panel finish-confirm" role="alert">
              <p class="check-text">${esc(earlyFinishMessage(state)!)}</p>
              <button type="button" class="tap primary" data-action="confirm-clear" data-kind="finish">Finish anyway</button>
              <button type="button" class="tap" data-action="cancel-clear">Keep playing</button>
            </div>`
          : finish
            ? `<button type="button" class="tap ${finish === "primary" ? "primary " : "wide "}finish-btn" data-action="finish">Finish round</button>`
            : ""
      }
      ${nav(state, Boolean(pending || options.panelDone) || finish === "primary")}
      ${
        confirm === "hole"
          ? `<div class="check-panel confirm-panel" role="alert">
              <p class="check-text">Clear everything on hole ${state.current + 1}?</p>
              <p class="check-sub">Undo brings it back.</p>
              <button type="button" class="tap danger" data-action="confirm-clear" data-kind="hole">Clear hole ${state.current + 1}</button>
              <button type="button" class="tap" data-action="cancel-clear">Cancel</button>
            </div>`
          : `<button type="button" class="tap text-btn clear-hole-btn" data-action="clear-hole"${isEmptyHole(hole) && !hole.swingsSet ? " disabled" : ""}>Clear hole</button>`
      }
    </section>

    <section class="card strip-card" aria-label="All holes">
      <div class="strip" id="hole-strip" role="group" aria-label="Holes">
        ${state.draft.map((item, index) => holeCell(item, course.pars[index] ?? 4, index, index === state.current)).join("")}
      </div>
    </section>

    <section class="card">
      <h2 class="card-title">Round</h2>
      ${setupFields(state, options.customCourses)}
      ${
        confirm === "course"
          ? `<div class="check-panel confirm-panel" role="alert">
              <p class="check-text">Change course to ${esc(options.pendingCourseName)}?</p>
              <p class="check-sub">Pars change to the new course. Your scores stay. Undo brings the old course back.</p>
              <button type="button" class="tap primary" data-action="confirm-clear" data-kind="course">Change</button>
              <button type="button" class="tap" data-action="cancel-clear">Cancel</button>
            </div>`
          : ""
      }
      <div class="link-row">
        <button type="button" class="tap" data-action="summary">Round summary</button>
        <button type="button" id="copy-round" class="tap" data-action="copy" data-which="round">${options.copyFlash === "round" ? "Copied!" : "Copy round"}</button>
      </div>
      <details class="export"${options.exportOpen ? " open" : ""}>
        <summary>Show CSV</summary>
        ${csvBlock(options, state)}
      </details>
      ${roundActions(confirm)}
    </section>`;
}

function roundActions(confirm: ConfirmKind): string {
  if (confirm === "round") {
    return `<div class="check-panel confirm-panel" role="alert">
        <p class="check-text">Clear all 18 holes?</p>
        <p class="check-sub">Date and course stay. Undo brings the round back.</p>
        <button type="button" class="tap danger" data-action="confirm-clear" data-kind="round">Clear round</button>
        <button type="button" class="tap" data-action="cancel-clear">Cancel</button>
      </div>`;
  }
  return `<div class="link-row round-actions">
      <button type="button" class="tap" data-action="new-round">New round</button>
      <button type="button" class="tap danger-outline" data-action="clear-round">Clear round</button>
    </div>`;
}

function penaltyRows(hole: HoleDraft, helpOpen: string | null): string {
  return `<div class="pen-block">
      <div class="row-label pen-head">
        <h3 class="label">Penalties <span class="opt-inline">+${totalPenalties(hole)} on this hole</span></h3>
        ${helpButton("penalties", helpOpen, "Penalties")}
      </div>
      ${helpText("penalties", helpOpen, PENALTY_HELP)}
      ${hole.penalties
        .map(
          (penalty, index) => `
            <div class="penalty">
              <div class="penalty-top">
                <span>Penalty ${index + 1}</span>
                <div class="penalty-shot-row" role="group" aria-label="Penalty ${index + 1} shot">
                  ${choiceButton({ action: "penalty-shot", value: "2nd", index, pressed: penalty.shot === "2nd", label: "2nd shot", className: "pen-btn", body: "2nd" })}
                  ${choiceButton({ action: "penalty-shot", value: "3rd+", index, pressed: penalty.shot === "3rd+", label: "3rd shot or later", className: "pen-btn", body: "3rd+" })}
                </div>
                <button type="button" class="tap text-btn remove-btn" data-action="remove-penalty" data-index="${index}" aria-label="Remove penalty ${index + 1}">✕</button>
              </div>
              <div class="kind-row" role="group" aria-label="Penalty ${index + 1} type">
                ${PENALTY_OPTIONS.map((option) =>
                  choiceButton({
                    action: "penalty-kind",
                    value: option.kind,
                    index,
                    pressed: penalty.kind === option.kind,
                    label: option.label,
                    className: "pen-btn kind-btn",
                    body: esc(option.label),
                  }),
                ).join("")}
              </div>
            </div>`,
        )
        .join("")}
    </div>`;
}

/**
 * Recovery (punch-out): always one compact row, "Recovery  [None ▾]". Tapping the value opens
 * None / 2nd / 3rd / 4th+ inline; choosing one sets it and closes the row again.
 */
function recoveryBlock(hole: HoleDraft, helpOpen: string | null, open: boolean): string {
  const value = hole.recovery.length ? hole.recovery.join(", ") : "None";
  return `<div class="row rec-row">
        <div class="row-label">
          <h3 class="label">Recovery</h3>
          ${helpButton("punch", helpOpen, "Recovery or punch-out shot")}
        </div>
        <button type="button" class="tap rec-value${hole.recovery.length ? " has-value" : ""}" data-action="recovery-open" aria-expanded="${open ? "true" : "false"}" aria-controls="rec-choices" aria-label="Recovery: ${esc(value)}. ${open ? "Close" : "Change"}">${esc(value)} <span class="rec-caret" aria-hidden="true">${open ? "▴" : "▾"}</span></button>
      </div>
      ${helpText("punch", helpOpen, PUNCH_HELP)}
      ${
        open
          ? `<div id="rec-choices" class="quad rec-choices" role="group" aria-label="Recovery shot">
        ${RECOVERY_BUTTONS.map((button) =>
          choiceButton({
            action: "recovery",
            value: button.id,
            pressed: button.id === "None" ? hole.recovery.length === 0 : hole.recovery.includes(button.id),
            label: button.label,
            body: esc(button.text),
          }),
        ).join("")}
      </div>`
          : ""
      }`;
}

/**
 * Contact: one always-visible row once the hole has shots (shots to green >= 1). A chip per full
 * swing (Tee, 2nd, 3rd...) then per chip (Chip 1...), all Good by default, so a clean hole needs no
 * taps. Tapping a chip opens the six choices under the row; picking one closes it.
 */
function contactBlock(hole: HoleDraft, open: RenderOptions["contactOpen"]): string {
  const slots = contactSlots(hole);
  if (slots.length === 0) return "";
  // An edited pre-v6 hole (legacy) shows the tappable chips, not the Didn't-track UI.
  const legacy = hole.contact?.legacy === true;
  const skipped = !legacy && hole.contact?.notTracked === true;
  const openSlot = open ? slots.find((slot) => slot.group === open.group && slot.index === open.index) : undefined;
  const chips = slots
    .map((slot) => {
      const isOpen = slot === openSlot;
      const miss = slot.kind !== "good";
      return `<button type="button" class="tap contact-chip${miss ? " is-miss" : ""}${isOpen ? " is-open" : ""}" data-action="contact-chip" data-group="${slot.group}" data-index="${slot.index}" aria-expanded="${isOpen ? "true" : "false"}" aria-controls="contact-pop" aria-label="${esc(`${slot.label === "Tee" ? "Tee shot" : slot.group === "swings" ? `${slot.label} shot` : slot.label} contact: ${contactLabel(slot.kind)}`)}"><span class="cc-shot">${esc(slot.label)}</span>${miss ? `<span class="cc-kind">${esc(contactLabel(slot.kind))}</span>` : ""}</button>`;
    })
    .join("");
  return `<div class="contact-block">
      <div class="row-label contact-head">
        <h3 class="label" id="contact-title">Contact ${skipped ? "" : `<span class="opt-inline">tap a miss</span>`}</h3>
        <button type="button" class="tap contact-skip${skipped ? " is-on" : ""}" data-action="contact-skip" aria-pressed="${skipped ? "true" : "false"}" aria-label="Didn't track contact on this hole">Didn't track</button>
      </div>
      ${
        skipped
          ? `<p class="help contact-note">Contact not tracked on this hole.</p>`
          : `<div class="contact-chips" role="group" aria-labelledby="contact-title">${chips}</div>
      ${hole.contact && !legacy ? "" : `<p class="help contact-note">Not logged on this older hole yet. Tap a shot to log it.</p>`}
      ${openSlot ? contactPicker(openSlot.label, openSlot.kind) : ""}`
      }
    </div>`;
}

function contactPicker(shot: string, current: string): string {
  return `<div id="contact-pop" class="contact-pop" role="group" aria-label="${esc(`Contact for ${shot}`)}">
      <div class="contact-pop-head">
        <span class="contact-pop-title">${esc(shot)}</span>
        <button type="button" class="tap text-btn contact-close" data-action="contact-close" aria-label="Close contact choices">✕</button>
      </div>
      <div class="contact-options">
        ${CONTACT_OPTIONS.map(
          (option) =>
            `<button type="button" class="tap contact-opt${option.kind === current ? " is-on" : ""}${option.kind === "good" ? "" : " is-miss-opt"}" data-action="contact-pick" data-value="${option.kind}" aria-label="${esc(`${option.label}. ${option.help}`)}" aria-pressed="${option.kind === current ? "true" : "false"}"><b>${esc(option.label)}</b><small>${esc(option.help)}</small></button>`,
        ).join("")}
      </div>
    </div>`;
}

function approachBlock(hole: HoleDraft): string {
  return `<div class="opt-block">
      <h3 class="label">Missed the green <span class="opt-inline">optional, tap again to clear</span></h3>
      <div class="quad" role="group" aria-label="Approach miss">
        ${APPROACH_OPTIONS.map((miss) =>
          choiceButton({
            action: "approach",
            value: miss,
            pressed: hole.approachMiss === miss,
            label: titleWord(miss),
            body: titleWord(miss),
          }),
        ).join("")}
      </div>
    </div>`;
}

function checkPanel(check: LeaveCheck, hole: HoleDraft): string {
  if (check.kind === "attention") {
    return `<div class="check-panel" role="alert">
        <p class="check-text">${esc(attentionMessage(check.hole, hole))}</p>
        <p class="check-sub">${needsPutts(hole) ? "It won't count until then." : "It won't count until it has full swings."}</p>
        ${needsPutts(hole) ? `<button type="button" class="tap primary" data-action="panel-holed-out">I holed out: score ${check.calculated}</button>` : ""}
        ${offerCalculated(check) ? `<button type="button" class="tap" data-action="panel-use-calculated">Use calculated score (${check.calculated})</button>` : ""}
        <button type="button" class="tap${needsPutts(hole) ? "" : " primary"}" data-action="panel-keep">Keep it</button>
        <button type="button" class="tap danger-outline quiet" data-action="panel-clear-hole">Clear this hole</button>
      </div>`;
  }
  return `<div class="check-panel" role="alert">
      <p class="check-text">${
        check.score === 0
          ? `No score yet, but shots add up to ${check.calculated}`
          : `Score ${check.score} but shots add up to ${check.calculated}`
      }</p>
      <button type="button" class="tap primary" data-action="panel-use-calculated">Use calculated score (${check.calculated})</button>
      <button type="button" class="tap" data-action="panel-keep">Keep ${check.score}</button>
    </div>`;
}

/**
 * B3: after a panel button, this note sits in the panel's exact spot and size for a moment.
 * Not a button and no data-action: a stray 2nd/3rd tap of a double tap lands here and does nothing.
 */
function panelDoneNote(done: Exclude<PanelDone, null>): string {
  const height = Math.max(0, Math.round(done.height));
  return `<div id="panel-done" class="panel-done" role="status" tabindex="-1" style="height:${height}px"><p class="panel-done-text">✓ ${esc(done.text)}</p></div>`;
}

/* ---------- Summary ---------- */

function summaryScreen(options: RenderOptions, state: RoundState): string {
  const { copyFlash } = options;
  const course = state.course;
  const summary = summarize(state, course);
  const check = holesToCheck(state);
  return `
    <button type="button" class="tap back-btn" data-action="back-to-holes">‹ Back to holes</button>
    ${summaryCard(state, course, summary, check.total ? flagNote(check) : "")}
    <section class="card">
      <h2 class="card-title">Copy round</h2>
      <p class="help">Stays on this phone. 17 columns, ready to paste to Tiger.</p>
      <button type="button" id="copy-round" class="tap primary" data-action="copy" data-which="round">${copyFlash === "round" ? "Copied!" : "Copy round"}</button>
      ${csvBlock(options, state)}
    </section>
    <button type="button" class="tap back-btn back-bottom" data-action="back-to-holes">‹ Back to holes</button>
    ${roundActions(options.confirm)}`;
}

function csvBlock(options: RenderOptions, state: RoundState): string {
  const csv = buildCsv(state, state.course);
  return `<label class="field csv-field" for="csv-preview">Round CSV
      <textarea id="csv-preview" readonly spellcheck="false" autocapitalize="off">${esc(csv)}</textarea>
    </label>
    <button type="button" id="copy-preview" class="tap wide" data-action="copy" data-which="preview">${options.copyFlash === "preview" ? "Copied!" : "Copy"}</button>`;
}

function dateField(id: string, field: string, value: string): string {
  return `<label class="field" for="${id}">Date
        <span class="date-box">
          <span class="date-text" aria-hidden="true">${esc(value ? friendlyDate(value) : "Pick a date")}</span>
          <input id="${id}" data-field="${field}" type="date" value="${esc(value)}" required aria-label="Round date, ${esc(friendlyDate(value))}">
        </span>
      </label>`;
}

function setupFields(state: RoundState, customCourses: CustomCourse[]): string {
  const course = state.course;
  const known = COURSES.some((item) => item.id === state.courseId) || customCourses.some((item) => item.id === state.courseId);
  const label = `${course.name} (${teeNameOf(course)})`;
  return `<div class="setup">
      ${dateField("round-date", "date", state.date)}
      <label class="field" for="course">Course
        <span class="select-box">
        <span class="select-text" aria-hidden="true">${esc(label)}</span>
        <select id="course" data-field="course">
          ${known ? "" : `<option value="${esc(state.courseId)}" selected>${esc(label)}</option>`}
          ${courseOptions(state.courseId, customCourses)}
        </select>
        </span>
      </label>
    </div>`;
}

function obPanel(hole: HoleDraft): string {
  const modes: TeeObMode[] = ["OB-drop", "OB-retee"];
  return `<div class="ob-panel">
      <div class="ob-choices" role="group" aria-label="Out of bounds penalty">
        ${modes
          .map((mode) => {
            const text = obModeLabel(hole, mode);
            return choiceButton({
              action: "ob-mode",
              value: mode,
              pressed: hole.teeObMode === mode,
              label: text,
              className: "ob-btn",
              body: esc(text),
            });
          })
          .join("")}
      </div>
      <p id="ob-penalty" class="ob-note">${
        hole.teeObMode === "OB-retee"
          ? "Re-tee: count both tee swings in Full swings."
          : "Drop: count only the OB swing. The drop is not a swing."
      }</p>
    </div>`;
}

function summaryCard(state: RoundState, course: Course, summary: ReturnType<typeof summarize>, flag: string): string {
  const yards = course.yards === null ? "" : ` · ${course.yards.toLocaleString("en-US")}\u00a0yd`;
  const scored = summary.holesScored > 0;
  const toParClass = summary.vsPar > 0 ? "over" : summary.vsPar < 0 ? "under" : "even";
  const nines = [
    ["Out", nineStatus(state.draft.slice(0, 9))],
    ["In", nineStatus(state.draft.slice(9, 18))],
  ] as const;
  const split = nines
    .map(([name, nine]) => {
      const value = nine.played ? String(nine.total) : "—";
      const sub = nine.complete ? "9 holes" : `${nine.played} of 9`;
      return `<div class="split"><span class="split-k">${name}</span><b class="split-num">${value}</b><small>${sub}</small></div>`;
    })
    .join("");
  return `
    <section class="card summary">
      <div class="sum-hero">
        <h2 class="hero-eyebrow">Round</h2>
        <p class="course-line"><b>${esc(course.name)}</b><br>${esc(friendlyDate(state.date))} · ${esc(teeNameOf(course))}\u00a0tees · Par\u00a0${coursePar(course)}${esc(yards)}</p>
        <div class="hero-main">
          <p class="hero-score"><span class="hero-label">Score</span> <span class="hero-num">${scored ? summary.score : "—"}</span></p>
          ${scored ? `<p class="hero-topar topar-${toParClass}" aria-label="${esc(formatToPar(summary.vsPar))} to par">${esc(formatToPar(summary.vsPar))}</p>` : ""}
        </div>
        <div class="hero-splits">${split}<div class="split"><span class="split-k">Holes</span><b class="split-num">${summary.holesEntered}</b><small>of 18</small></div></div>
      </div>
      ${flag ? `<p class="warning needs-warning" role="status">! ${esc(flag)}</p>` : ""}
      <h3 class="eyebrow sum-eyebrow">Ball striking</h3>
      <div class="stat-grid">
        ${meterStat("Fairways", summary.fairwaysHit, summary.fairwaysPossible)}
        ${meterStat("Greens in regulation", summary.girHit, summary.girPossible)}
        ${meterStat("Up-and-downs", summary.upAndDowns, summary.upAndDownAttempts)}
      </div>
      <h3 class="eyebrow sum-eyebrow">Short game &amp; trouble</h3>
      <div class="stat-grid">
        ${stat("Putts", String(summary.putts))}
        ${stat("3-putts", String(summary.threePutts))}
        ${stat("Short game", String(summary.chips + summary.fringePutts), `${summary.chips} ${summary.chips === 1 ? "chip" : "chips"} · ${summary.fringePutts} ${summary.fringePutts === 1 ? "fringe putt" : "fringe putts"}`, true)}
        ${stat("Two-chip holes", String(summary.twoChipHoles))}
        ${stat("Punch-outs", String(summary.punchOuts), `After tee shot ${summary.punchAfterTee} · After 2nd shot or later ${summary.punchAfterSecond}`, true)}
        ${stat("Penalty strokes", String(summary.penaltyStrokes), `${summary.teePenaltyStrokes} tee · ${summary.otherPenaltyStrokes} other`, true)}
      </div>
      <p class="help ud-note">Up-and-downs: missed green, then chip or fringe putt, then at most 2 more strokes (chips + fringe putts + putts &le; 2).</p>
      <div class="tiger">
        <h3>Tiger 5</h3>
        <p class="help">4 of 5 tracked. Bogeys from inside 150 yd are not logged yet.</p>
        <ul class="tiger-list">
          ${tigerRow("Doubles or worse", summary.doubles)}
          ${tigerRow("Bogeys or worse on par 5s", summary.bogeysOnPar5)}
          ${tigerRow("3-putts", summary.threePutts)}
          ${tigerRow("Two-chip holes", summary.twoChipHoles)}
        </ul>
      </div>
    </section>`;
}

function stat(label: string, value: string, detail = "", wide = false): string {
  return `<div class="stat${wide ? " stat-wide" : ""}"><span>${esc(label)}</span><b>${esc(value)}</b>${detail ? `<small>${esc(detail)}</small>` : ""}</div>`;
}

/** Stat tile with the exact X / Y and a plain bar (no bar when there were no chances). */
function meterStat(label: string, hit: number, possible: number): string {
  const pct = possible > 0 ? Math.round((hit / possible) * 100) : 0;
  return `<div class="stat stat-wide stat-meter">
      <div class="stat-head"><span>${esc(label)}</span><b class="stat-frac">${hit} / ${possible}${possible > 0 ? ` <small class="stat-pct">${pct}%</small>` : ""}</b></div>
      <div class="meter" role="img" aria-label="${esc(label)}: ${hit} of ${possible}${possible > 0 ? `, ${pct}%` : ""}"><span class="meter-fill" style="width:${pct}%"></span></div>
    </div>`;
}

/** Tiger 5 count: green for 0, amber for 1-2, red for 3+. */
function tigerRow(label: string, value: number): string {
  const level = value === 0 ? "zero" : value <= 2 ? "some" : "many";
  return `<li><span>${esc(label)}</span><b class="count-pill count-${level}">${value}</b></li>`;
}

/** Classic scorecard marks: circles under par, squares over. */
function scoreMark(diff: number): { cls: string; word: string } {
  if (diff <= -2) return { cls: "mark-eagle", word: diff === -2 ? "eagle" : "albatross or better" };
  if (diff === -1) return { cls: "mark-birdie", word: "birdie" };
  if (diff === 0) return { cls: "mark-par", word: "par" };
  if (diff === 1) return { cls: "mark-bogey", word: "bogey" };
  return { cls: "mark-double", word: diff === 2 ? "double bogey" : "double bogey or worse" };
}

const TONE_WORDS: Record<string, string> = {
  good: "par or better",
  bogey: "bogey",
  double: "double bogey or worse",
  needs: "needs a score",
};

/** Strip box. needsScore: red "needs" tone + "!". needsAttention: neutral colour + "!". */
function holeCell(hole: HoleDraft, par: number, index: number, current: boolean, inPicker = false): string {
  const tone = holeTone(hole, par);
  const played = countsAsPlayed(hole);
  const check = needsAttention(hole);
  const status =
    tone === "needs"
      ? TONE_WORDS.needs
      : check
        ? `needs checking, ${needsPutts(hole) ? "no putts" : "no shots to green"}`
        : played
          ? `score ${hole.score}, ${TONE_WORDS[tone]}`
          : "not played yet";
  const mark = played && tone !== "needs" && !check ? scoreMark(hole.score - par) : null;
  const label = `Hole ${index + 1}, par ${par}, ${mark ? `score ${hole.score}, ${mark.word}` : status}`;
  const tick =
    tone === "needs" || check
      ? `<span class="tick tick-needs" aria-hidden="true">!</span>`
      : played
        ? `<span class="tick" aria-hidden="true">✓</span>`
        : "";
  const value = tone === "needs" || check ? "–" : played ? String(hole.score) : "";
  const where = inPicker
    ? `id="pick-${index}" class="hole pick-cell tone-${tone}`
    : `id="hole-${index}" class="hole tone-${tone}`;
  return `<button type="button" ${where}${mark ? ` ${mark.cls}` : ""}${check ? " needs-check" : ""}${!inPicker && index === 9 ? " back-nine" : ""}${current ? " is-current" : ""}" data-action="${inPicker ? "pick-hole" : "hole"}" data-index="${index}" aria-current="${current ? "true" : "false"}" aria-label="${esc(label)}"><span class="hn">${index + 1}</span><span class="hs">${value}</span>${tick}</button>`;
}

/**
 * The jump-to-hole picker: Out (1-9) and In (10-18), 3 x 3 each, side by side on a 390px phone and
 * stacked on narrower ones. Same colours and marks as the strip. Always in the page (hidden when
 * closed) so the title button's aria-controls points at it.
 */
function holePicker(state: RoundState, open: boolean): string {
  const nine = (label: string, from: number): string => {
    const cells = state.draft
      .slice(from, from + 9)
      .map((hole, offset) =>
        holeCell(hole, state.course.pars[from + offset] ?? 4, from + offset, from + offset === state.current, true),
      )
      .join("");
    return `<div class="picker-nine" role="group" aria-label="${label}, holes ${from + 1} to ${from + 9}">
        <p class="picker-label" aria-hidden="true">${label}</p>
        <div class="picker-grid">${cells}</div>
      </div>`;
  };
  return `<div id="hole-picker" class="picker" role="group" aria-label="Jump to hole"${open ? "" : " hidden"}>
      <div class="picker-head">
        <p class="picker-title">Jump to hole</p>
        <button type="button" class="tap picker-close" data-action="picker-close">Close</button>
      </div>
      <div class="picker-nines">${nine("Out", 0)}${nine("In", 9)}</div>
    </div>`;
}

/** waiting: the check panel or Finish round is the main button, so Next is not styled as primary. */
function nav(state: RoundState, waiting = false): string {
  const { prev, next } = navLabels(state);
  return `<div class="nav">
    <button type="button" class="tap nav-btn" data-action="prev" aria-label="${esc(prev.aria)}"${prev.to === null ? " disabled" : ""}>${esc(prev.text)}</button>
    <button type="button" class="tap nav-btn${waiting ? "" : " nav-next"}" data-action="next" aria-label="${esc(next.aria)}"${next.to === null ? " disabled" : ""}>${esc(next.text)}</button>
  </div>`;
}

function helpButton(key: string, open: string | null, topic: string): string {
  return `<button type="button" class="help-btn" data-action="help" data-help="${esc(key)}" aria-expanded="${open === key ? "true" : "false"}" aria-controls="help-${esc(key)}" aria-label="Help: ${esc(topic)}">?</button>`;
}

function helpText(key: string, open: string | null, text: string): string {
  return `<p id="help-${esc(key)}" class="help help-pop"${open === key ? "" : " hidden"}>${esc(text)}</p>`;
}

function stepper(field: string, value: number, min: number, max: number, label: string, extra = ""): string {
  const valueId = field === "score" ? ` id="score-value"` : field === "swings" ? ` id="swings-value"` : "";
  const suggested = extra.includes("is-suggested");
  return `<div class="stepper${extra ? ` ${extra}` : ""}">
    <button type="button" class="tap step-btn" data-action="step" data-field="${field}" data-delta="-1" aria-label="${esc(label)}, subtract"${value <= min ? " disabled" : ""}>−</button>
    <span class="step-value"${valueId}${suggested ? ` aria-label="${value}, suggested (par minus 2)"` : ""}>${value}</span>
    <button type="button" class="tap step-btn" data-action="step" data-field="${field}" data-delta="1" aria-label="${esc(label)}, add"${value >= max ? " disabled" : ""}>+</button>
  </div>`;
}

function choiceButton(options: {
  action: string;
  value: string;
  pressed: boolean;
  label: string;
  body: string;
  className?: string;
  index?: number;
}): string {
  const index = options.index === undefined ? "" : ` data-index="${options.index}"`;
  const className = `tap${options.className ? ` ${options.className}` : ""}${options.pressed ? " is-on" : ""}`;
  return `<button type="button" class="${className}" data-action="${esc(options.action)}" data-value="${esc(options.value)}"${index} aria-pressed="${options.pressed ? "true" : "false"}" aria-label="${esc(options.label)}">${options.body}</button>`;
}

function titleWord(miss: ApproachMiss): string {
  return miss.charAt(0).toUpperCase() + miss.slice(1);
}

function statusText(status: string): string {
  if (status === "Saved") return "Saved ✓";
  return status;
}

function statusKind(status: string): string {
  if (!status) return "empty";
  if (status.startsWith("Restored")) return "restored";
  if (status === "Form cleared" || status.startsWith("Undone") || status.startsWith("Redone")) return "cleared";
  if (status === "Saved") return "saved";
  if (status.startsWith("Could") || status.startsWith("Select")) return "error";
  return "saved";
}

export function esc(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    if (char === "&") return "&amp;";
    if (char === "<") return "&lt;";
    if (char === ">") return "&gt;";
    if (char === '"') return "&quot;";
    return "&#39;";
  });
}
