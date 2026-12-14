import { courseById, COURSES } from "./courses";
import {
  attentionMessage,
  detailForcedOpen,
  flagNote,
  flagText,
  holesToCheck,
  friendlyDate,
  girButtonOn,
  girShots,
  holeTone,
  formatToPar,
  nineLabels,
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
  coursePar,
  isPlayed,
  mismatchMessage,
  needsAttention,
  PENALTY_OPTIONS,
  REHIT_HINT,
  showApproachMiss,
  showSmartHint,
  summarize,
  teePenaltyLabel,
  totalPenalties,
} from "./logic";
import type { ApproachMiss, HoleDraft, RecoveryShot, RoundState, TeeObMode, TeeShot } from "./types";

const SHOTS_HELP =
  "Physical swings before first green putt, including chips, fringe putts, and OB/re-tee swings; excluding penalty strokes.";

const PUNCH_HELP =
  "Tap when trees, bushes, or a high bunker lip block a normal shot toward the green, forcing a punch-out or sideways chip. Don't count normal rough with a clear shot, planned layups, normal bunker shots, or chips around the green.";

const PENALTY_HELP = "2nd shot and 3rd shot or later. The extra swing on a re-hit belongs in Shots to green.";

/** Display labels only. Stored values stay F / L / R / B / H / OB / -. */
const TEE_BUTTONS: { id: TeeShot; text: string; label: string }[] = [
  { id: "F", text: "Fairway", label: "Fairway" },
  { id: "L", text: "Left", label: "Missed left" },
  { id: "R", text: "Right", label: "Missed right" },
  { id: "B", text: "Bunker", label: "Bunker" },
  { id: "H", text: "Hazard", label: "Hazard" },
  { id: "OB", text: "OB", label: "Out of bounds" },
  { id: "-", text: "Par\u00a03\u00a0/ none", label: "None / par 3" }, // wraps only before "none"
];

const RECOVERY_BUTTONS: { id: "None" | RecoveryShot; label: string }[] = [
  { id: "None", label: "None" },
  { id: "2nd", label: "2nd shot (after tee)" },
  { id: "3rd", label: "3rd shot (after 2nd)" },
  { id: "4th+", label: "4th+ shot" },
];

export type View = "holes" | "summary";
/** Where the golfer was going when the leave-hole check stopped them: a hole index, Finish or Round summary. */
export type PendingMove = number | "finish" | "summary" | null;

export interface RenderOptions {
  state: RoundState;
  status: string;
  resetArmed: boolean;
  copyFlash: "round" | "preview" | null;
  view: View;
  detailOpen: boolean;
  helpOpen: string | null;
  pendingMove: PendingMove;
  exportOpen: boolean;
}

export function renderApp(options: RenderOptions): string {
  const { state, view } = options;
  const course = courseById(state.courseId);
  const par = course.pars[state.current] ?? 4;
  const toPar = scoreToPar(state, course);
  const title = view === "summary" ? "Round summary" : `Hole ${state.current + 1} · Par ${par}`;
  const nines = nineLabels(state);
  const check = holesToCheck(state);

  return `
    <header class="topbar">
      <div class="topbar-inner">
        <div class="topbar-row">
          <h1 class="topbar-title">${esc(title)}</h1>
          <p id="live-strip" class="topar${toPar.thru ? ` topar-${toPar.diff > 0 ? "over" : toPar.diff < 0 ? "under" : "even"}` : ""}">${
            toPar.thru ? `<b>${esc(toPar.label.split(" ")[0])}</b> thru ${toPar.thru}` : "No scores yet"
          }</p>
        </div>
        <div class="topbar-row topbar-sub">
          <p class="nines">${nines.map((text) => `<span class="nine">${esc(text)}</span>`).join("")}${
            check.total ? `<span class="needs-note">! ${esc(flagText(check))}</span>` : ""
          }</p>
          <p id="save-status" class="status status-${statusKind(options.status)}" role="status" aria-live="polite">${esc(statusText(options.status))}</p>
        </div>
      </div>
    </header>
    <div class="wrap">
      ${view === "summary" ? summaryScreen(options) : holeScreen(options)}
    </div>`;
}

function holeScreen(options: RenderOptions): string {
  const { state, helpOpen, pendingMove } = options;
  const course = courseById(state.courseId);
  const hole = state.draft[state.current];
  const par = course.pars[state.current] ?? 4;
  const penalties = totalPenalties(hole);
  const mismatch = mismatchMessage(hole) !== null;
  const attention = needsAttention(hole);
  const forced = detailForcedOpen(par, hole);
  const detailOpen = forced || options.detailOpen;
  const gir = girShots(par);
  const pending = pendingMove === null ? null : shouldCheckBeforeLeaving(state, pendingMove);
  const girOn = girButtonOn(par, hole);
  const last = state.current === 17;
  // While the Next-hole check panel is open it carries the warning; hide the inline copy.
  const inlineHidden = pending ? " hidden" : "";

  return `
    <section class="card hole-card" aria-label="Hole ${state.current + 1}">
      <h2 class="sr-only">Hole ${state.current + 1} · Par ${par}</h2>
      <h3 class="label">Tee shot</h3>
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

      <div class="row">
        <div class="row-label">
          <h3 class="label">Shots to green</h3>
          ${helpButton("shots", helpOpen, "Shots to green")}
        </div>
        ${stepper("shotsToGreen", hole.shotsToGreen, 0, 15, "Shots to green")}
      </div>
      ${helpText("shots", helpOpen, SHOTS_HELP)}
      <button type="button" class="tap gir-btn${girOn ? " is-on" : ""}" data-action="gir" aria-pressed="${girOn ? "true" : "false"}" aria-label="Green in regulation: set shots to green to ${gir}">Green in regulation <span class="gir-n">${gir}</span></button>

      <div class="row">
        <div class="row-label"><h3 class="label">Putts</h3></div>
        ${stepper("putts", hole.putts, 0, 8, "Putts", "stepper-putts")}
      </div>

      <div class="score-block">
        <div class="row">
          <div class="row-label"><h3 class="label label-score">Score</h3></div>
          ${stepper("score", hole.score, 0, 80, "Score", "stepper-lg")}
        </div>
        <p id="score-equation" class="${mismatch ? "equation bad" : "equation"}">${esc(scoreEquation(hole))}</p>
        ${attention ? `<p id="attention-note" class="hint attention-note"${inlineHidden}>This hole doesn't count yet. Add shots to green.</p>` : ""}
        ${mismatch ? `<p id="score-warning" class="warning"${inlineHidden}>${esc(mismatchMessage(hole) ?? "")}</p>` : ""}
        ${mismatch && showSmartHint(hole) ? `<p id="score-hint" class="hint">${esc(REHIT_HINT)}</p>` : ""}
        ${mismatch ? `<button type="button" class="tap add-btn" data-action="use-calculated"${inlineHidden}>Use calculated score</button>` : ""}
      </div>

      <button type="button" class="tap more-btn${detailOpen ? " is-open" : ""}" data-action="more-detail" aria-expanded="${detailOpen ? "true" : "false"}" aria-controls="more-detail"${forced ? ` aria-disabled="true"` : ""}>
        <span>More detail</span>
        <span class="more-note">${forced ? "In use on this hole" : detailOpen ? "Hide" : "Penalties, chips, recovery"}</span>
        <span class="chev" aria-hidden="true"></span>
      </button>
      <div id="more-detail" class="detail"${detailOpen ? "" : " hidden"}>
        ${detailSection(hole, par, penalties, helpOpen)}
      </div>

      ${pending ? checkPanel(pending, hole) : ""}
      ${last ? `<button type="button" class="tap primary finish-btn" data-action="finish">Finish round</button>` : ""}
      ${nav(state.current, Boolean(pending))}
    </section>

    <section class="card strip-card" aria-label="All holes">
      <div class="strip" id="hole-strip" role="group" aria-label="Holes">
        ${state.draft.map((item, index) => holeCell(item, course.pars[index] ?? 4, index, index === state.current)).join("")}
      </div>
    </section>

    <section class="card">
      <h2 class="card-title">Round</h2>
      ${setupFields(state)}
      <div class="link-row">
        <button type="button" class="tap" data-action="summary">Round summary</button>
        <button type="button" id="copy-round" class="tap" data-action="copy" data-which="round">${options.copyFlash === "round" ? "Copied!" : "Copy round"}</button>
      </div>
      <details class="export"${options.exportOpen ? " open" : ""}>
        <summary>Show CSV</summary>
        ${csvBlock(options)}
      </details>
    </section>`;
}

function checkPanel(check: LeaveCheck, hole: HoleDraft): string {
  if (check.kind === "attention") {
    return `<div class="check-panel" role="alert">
        <p class="check-text">${esc(attentionMessage(check.hole, hole))}</p>
        <p class="check-sub">It won't count until it has shots to green.</p>
        <button type="button" class="tap primary" data-action="clear-hole-next">Clear this hole</button>
        ${offerCalculated(check) ? `<button type="button" class="tap" data-action="use-calculated-next">Use calculated score (${check.calculated})</button>` : ""}
        <button type="button" class="tap" data-action="keep-score">Keep it</button>
      </div>`;
  }
  return `<div class="check-panel" role="alert">
      <p class="check-text">${
        check.score === 0
          ? `No score yet, but shots add up to ${check.calculated}`
          : `Score ${check.score} but shots add up to ${check.calculated}`
      }</p>
      <button type="button" class="tap primary" data-action="use-calculated-next">Use calculated score (${check.calculated})</button>
      <button type="button" class="tap" data-action="keep-score">Keep ${check.score}</button>
    </div>`;
}

function summaryScreen(options: RenderOptions): string {
  const { state, resetArmed, copyFlash } = options;
  const course = courseById(state.courseId);
  const summary = summarize(state, course);
  const scoreText = summary.holesScored ? `${summary.score} (${formatToPar(summary.vsPar)})` : "—";
  const nineText = nineLabels(state).join(" · ");
  const check = holesToCheck(state);
  return `
    <button type="button" class="tap back-btn" data-action="back-to-holes">‹ Back to holes</button>
    ${summaryCard(course, summary, scoreText, nineText, state.date, check.total ? flagNote(check) : "")}
    <section class="card">
      <h2 class="card-title">Copy round</h2>
      <p class="help">Stays on this phone. 16 columns, ready to paste to Tiger.</p>
      <button type="button" id="copy-round" class="tap primary" data-action="copy" data-which="round">${copyFlash === "round" ? "Copied!" : "Copy round"}</button>
      ${csvBlock(options)}
    </section>
    <button type="button" class="tap back-btn back-bottom" data-action="back-to-holes">‹ Back to holes</button>
    <div class="reset-row${resetArmed ? " is-armed" : ""}">
      <button type="button" id="reset-btn" class="tap reset-btn${resetArmed ? " is-armed" : ""}" data-action="reset">${resetArmed ? "Tap again to reset" : "Reset round"}</button>
      ${resetArmed ? `<button type="button" id="cancel-reset" class="tap" data-action="cancel-reset">Cancel</button>` : ""}
    </div>`;
}

function csvBlock(options: RenderOptions): string {
  const csv = buildCsv(options.state, courseById(options.state.courseId));
  return `<label class="field csv-field" for="csv-preview">Round CSV
      <textarea id="csv-preview" readonly spellcheck="false" autocapitalize="off">${esc(csv)}</textarea>
    </label>
    <button type="button" id="copy-preview" class="tap wide" data-action="copy" data-which="preview">${options.copyFlash === "preview" ? "Copied!" : "Copy"}</button>`;
}

function setupFields(state: RoundState): string {
  const course = courseById(state.courseId);
  return `<div class="setup">
      <label class="field" for="round-date">Date
        <span class="date-box">
          <span class="date-text" aria-hidden="true">${esc(friendlyDate(state.date))}</span>
          <input id="round-date" data-field="date" type="date" value="${esc(state.date)}" required aria-label="Round date, ${esc(friendlyDate(state.date))}">
        </span>
      </label>
      <label class="field" for="course">Course
        <span class="select-box">
        <span class="select-text" aria-hidden="true">${esc(course.name)}</span>
        <select id="course" data-field="course">
          ${COURSES.map(
            (item) =>
              `<option value="${esc(item.id)}"${item.id === course.id ? " selected" : ""}>${esc(item.name)}</option>`,
          ).join("")}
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
      <p id="ob-penalty" class="ob-note">Penalty: <b>${esc(obModeLabel(hole, hole.teeObMode))}</b></p>
    </div>`;
}

function detailSection(hole: HoleDraft, par: number, penalties: number, helpOpen: string | null): string {
  const showApproach = showApproachMiss(par, hole);
  return `
    <div class="detail-block">
      <div class="row-label">
        <h3 class="label">Penalties</h3>
        ${helpButton("penalties", helpOpen, "Penalties")}
      </div>
      ${helpText("penalties", helpOpen, PENALTY_HELP)}
      <p id="tee-penalty" class="readonly tee-penalty">${esc(teePenaltyLabel(hole))}</p>
      ${hole.penalties
        .map(
          (penalty, index) => `
            <div class="penalty">
              <div class="penalty-top">
                <span>Penalty ${index + 1}</span>
                <button type="button" class="tap text-btn" data-action="remove-penalty" data-index="${index}" aria-label="Remove penalty ${index + 1}">Remove</button>
              </div>
              <div class="penalty-shot-row" role="group" aria-label="Penalty ${index + 1} shot">
                ${choiceButton({ action: "penalty-shot", value: "2nd", index, pressed: penalty.shot === "2nd", label: "2nd shot", className: "pen-btn", body: "2nd" })}
                ${choiceButton({ action: "penalty-shot", value: "3rd+", index, pressed: penalty.shot === "3rd+", label: "3rd shot or later", className: "pen-btn", body: "3rd+" })}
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
      <button type="button" class="tap add-btn" data-action="add-penalty">+ Add penalty</button>
      <p class="total-line">Total penalties: <strong>${penalties}</strong></p>
    </div>

    <div class="detail-block">
      <div class="row-label">
        <h3 class="label">Punch-out / recovery</h3>
        ${helpButton("punch", helpOpen, "Punch-out or recovery shot")}
      </div>
      ${helpText("punch", helpOpen, PUNCH_HELP)}
      <div class="stack" role="group" aria-label="Punch-out or recovery shot">
        ${RECOVERY_BUTTONS.map((button) =>
          choiceButton({
            action: "recovery",
            value: button.id,
            pressed: button.id === "None" ? hole.recovery.length === 0 : hole.recovery.includes(button.id),
            label: button.label,
            className: "stack-btn",
            body: esc(button.label),
          }),
        ).join("")}
      </div>
    </div>

    ${
      showApproach
        ? `<div class="detail-block">
            <h3 class="label">Approach miss <span class="opt">optional, tap again to clear</span></h3>
            <div class="choices quad" role="group" aria-label="Approach miss">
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
          </div>`
        : ""
    }

    <div class="detail-block">
      <div class="row">
        <div class="row-label"><h3 class="label">Chips <span class="opt">and pitches</span></h3></div>
        ${stepper("chips", hole.chips, 0, 8, "Chips")}
      </div>
      <div class="row">
        <div class="row-label"><h3 class="label">Fringe putts <span class="opt">off the green</span></h3></div>
        ${stepper("fringePutts", hole.fringePutts, 0, 6, "Fringe putts")}
      </div>
    </div>`;
}

function summaryCard(
  course: ReturnType<typeof courseById>,
  summary: ReturnType<typeof summarize>,
  scoreText: string,
  nineText: string,
  date: string,
  flag: string,
): string {
  const holesText = `${summary.holesEntered} of 18 holes`;
  return `
    <section class="card summary">
      <h2 class="card-title">Round</h2>
      <p class="course-line">${esc(friendlyDate(date))} · ${esc(course.name)} · Par ${coursePar(course)} · ${course.yards.toLocaleString("en-US")} yd</p>
      <p class="hero-label">Score</p>
      <p class="hero-score">${esc(scoreText)}</p>
      <p class="hero-sub">${esc(nineText ? `${nineText} · ${holesText}` : holesText)}</p>
      ${flag ? `<p class="warning needs-warning" role="status">! ${esc(flag)}</p>` : ""}
      <div class="stat-grid">
        ${stat("Fairways", `${summary.fairwaysHit} / ${summary.fairwaysPossible}`)}
        ${stat("Greens in regulation", `${summary.girHit} / ${summary.girPossible}`)}
        ${stat("Putts", String(summary.putts))}
        ${stat("3-putts", String(summary.threePutts))}
        ${stat("Short game", String(summary.chips + summary.fringePutts), `${summary.chips} chips · ${summary.fringePutts} fringe putts`, true)}
        ${stat("Two-chip holes", String(summary.twoChipHoles))}
        ${stat("Up-and-downs", String(summary.upAndDowns))}
        ${stat("Punch-outs", String(summary.punchOuts), `After tee shot ${summary.punchAfterTee} · After 2nd shot or later ${summary.punchAfterSecond}`, true)}
        ${stat("Penalty strokes", String(summary.penaltyStrokes), `${summary.teePenaltyStrokes} tee · ${summary.otherPenaltyStrokes} other`, true)}
      </div>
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

function tigerRow(label: string, value: number): string {
  return `<li><span>${esc(label)}</span><b>${value}</b></li>`;
}

const TONE_WORDS: Record<string, string> = {
  good: "par or better",
  bogey: "bogey",
  double: "double bogey or worse",
  needs: "needs a score",
};

/** Strip box. needsScore: red "needs" tone + "!". needsAttention: neutral colour + "!". */

function holeCell(hole: HoleDraft, par: number, index: number, current: boolean): string {
  const tone = holeTone(hole, par);
  const played = isPlayed(hole);
  const check = needsAttention(hole);
  const status =
    tone === "needs"
      ? TONE_WORDS.needs
      : check
        ? "needs checking, no shots to green"
        : played
          ? `score ${hole.score}, ${TONE_WORDS[tone]}`
          : "not played yet";
  const label = `Hole ${index + 1}, par ${par}, ${status}`;
  const mark =
    tone === "needs" || check
      ? `<span class="tick tick-needs" aria-hidden="true">!</span>`
      : played
        ? `<span class="tick" aria-hidden="true">✓</span>`
        : "";
  const value = tone === "needs" || check ? "–" : played ? String(hole.score) : "";
  return `<button type="button" id="hole-${index}" class="hole tone-${tone}${check ? " needs-check" : ""}${index === 9 ? " back-nine" : ""}${current ? " is-current" : ""}" data-action="hole" data-index="${index}" aria-current="${current ? "true" : "false"}" aria-label="${esc(label)}"><span class="hn">${index + 1}</span><span class="hs">${value}</span>${mark}</button>`;
}

function nav(current: number, waiting = false): string {
  return `<div class="nav">
    <button type="button" class="tap nav-btn" data-action="prev" aria-label="Previous hole"${current === 0 ? " disabled" : ""}>‹ Previous</button>
    <button type="button" class="tap nav-btn${waiting ? "" : " nav-next"}" data-action="next" aria-label="Next hole"${current === 17 ? " disabled" : ""}>Next hole ›</button>
  </div>`;
}

function helpButton(key: string, open: string | null, topic: string): string {
  return `<button type="button" class="help-btn" data-action="help" data-help="${esc(key)}" aria-expanded="${open === key ? "true" : "false"}" aria-controls="help-${esc(key)}" aria-label="Help: ${esc(topic)}">?</button>`;
}

function helpText(key: string, open: string | null, text: string): string {
  return `<p id="help-${esc(key)}" class="help help-pop"${open === key ? "" : " hidden"}>${esc(text)}</p>`;
}

function stepper(field: string, value: number, min: number, max: number, label: string, extra = ""): string {
  const valueId = field === "score" ? ` id="score-value"` : "";
  return `<div class="stepper${extra ? ` ${extra}` : ""}">
    <button type="button" class="tap step-btn" data-action="step" data-field="${field}" data-delta="-1" aria-label="${esc(label)}, subtract"${value <= min ? " disabled" : ""}>−</button>
    <span class="step-value"${valueId}>${value}</span>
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
  if (status === "Form cleared") return "cleared";
  if (status === "Saved") return "saved";
  if (status.startsWith("Could") || status.startsWith("Select")) return "error";
  return "saved";
}

function esc(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    if (char === "&") return "&amp;";
    if (char === "<") return "&lt;";
    if (char === ">") return "&gt;";
    if (char === '"') return "&quot;";
    return "&#39;";
  });
}
