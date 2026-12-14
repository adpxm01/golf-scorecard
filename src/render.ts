import { courseById, COURSES } from "./courses";
import {
  APPROACH_OPTIONS,
  buildCsv,
  coursePar,
  formatVsPar,
  girState,
  mismatchMessage,
  PENALTY_OPTIONS,
  REHIT_HINT,
  showApproachMiss,
  showSmartHint,
  summarize,
  teePenaltyLabel,
  totalPenalties,
} from "./logic";
import type { ApproachMiss, HoleDraft, RecoveryShot, RoundState, TeeShot } from "./types";

const SHOTS_HELP =
  "Physical swings before first green putt, including chips, fringe putts, and OB/re-tee swings; excluding penalty strokes.";

const PUNCH_HELP =
  "Tap when trees, bushes, or a high bunker lip block a normal shot toward the green, forcing a punch-out or sideways chip. Don't count normal rough with a clear shot, planned layups, normal bunker shots, or chips around the green.";

const TEE_BUTTONS: { id: TeeShot; short: string; name: string; label: string }[] = [
  { id: "F", short: "F", name: "Fairway", label: "Fairway" },
  { id: "L", short: "L", name: "Left", label: "Left" },
  { id: "R", short: "R", name: "Right", label: "Right" },
  { id: "B", short: "B", name: "Bunker", label: "Bunker" },
  { id: "H", short: "H", name: "Hazard", label: "Hazard" },
  { id: "OB", short: "OB", name: "Bounds", label: "Out of bounds" },
  { id: "-", short: "−", name: "None", label: "None / par 3" },
];

const RECOVERY_BUTTONS: { id: "None" | RecoveryShot; label: string }[] = [
  { id: "None", label: "None" },
  { id: "2nd", label: "2nd shot (after tee)" },
  { id: "3rd", label: "3rd shot (after 2nd)" },
  { id: "4th+", label: "4th+ shot" },
];

export function renderApp(options: {
  state: RoundState;
  status: string;
  resetArmed: boolean;
  copyFlash: "round" | "preview" | null;
}): string {
  const { state, status, resetArmed, copyFlash } = options;
  const course = courseById(state.courseId);
  const hole = state.draft[state.current];
  const par = course.pars[state.current] ?? 4;
  const summary = summarize(state, course);
  const penalties = totalPenalties(hole);
  const expected = hole.shotsToGreen + penalties + hole.putts;
  const mismatch = hole.score !== expected;
  const showApproach = showApproachMiss(par, hole);
  const gir = girState(par, hole);
  const scoreText = summary.holesEntered ? `${summary.score} (${formatVsPar(summary.vsPar)})` : "—";
  const csv = buildCsv(state, course);

  return `
    <div class="wrap">
      <header class="brand">
        <img src="./icon.svg" alt="" width="40" height="40">
        <div>
          <h1>Golf Scorecard</h1>
          <p class="tag">On your phone. No login.</p>
        </div>
      </header>
      <div class="layout">
        <div class="main-col">
          <section class="card">
            <div class="setup">
              <label class="field" for="course">Course
                <select id="course" data-field="course">
                  ${COURSES.map(
                    (item) =>
                      `<option value="${esc(item.id)}"${item.id === course.id ? " selected" : ""}>${esc(item.name)}</option>`,
                  ).join("")}
                </select>
              </label>
              <label class="field" for="round-date">Date
                <input id="round-date" data-field="date" type="date" value="${esc(state.date)}" required>
              </label>
            </div>
          </section>

          <section class="card">
            <div class="hole-head">
              <h2>Hole ${state.current + 1} · Par ${par}</h2>
              <p id="save-status" class="status status-${statusKind(status)}" role="status">${esc(status)}</p>
            </div>
            <p id="live-strip" class="live-strip">Holes ${summary.holesEntered} of 18 · Score ${scoreText}</p>
            <div class="holes" role="group" aria-label="Holes">
              ${state.draft
                .map((item, index) => holeButton(item, course.pars[index] ?? 4, index, index === state.current))
                .join("")}
            </div>
            ${nav(state.current)}
          </section>

          <section class="card">
            <h3>Tee shot</h3>
            <div class="tee-grid" role="group" aria-label="Tee shot">
              ${TEE_BUTTONS.map((button) => choiceButton({
                action: "tee",
                value: button.id,
                pressed: hole.tee === button.id,
                label: button.label,
                className: "tee-btn",
                body: `<span class="tee-short">${esc(button.short)}</span><span class="tee-name">${esc(button.name)}</span>`,
              })).join("")}
            </div>
            ${
              hole.tee === "OB"
                ? `<div class="ob-panel" role="group" aria-label="Out of bounds penalty">
                    ${choiceButton({
                      action: "ob-mode",
                      value: "OB-drop",
                      pressed: hole.teeObMode === "OB-drop",
                      label: "OB drop (+2)",
                      className: "ob-btn",
                      body: "OB drop (+2)",
                    })}
                    ${choiceButton({
                      action: "ob-mode",
                      value: "OB-retee",
                      pressed: hole.teeObMode === "OB-retee",
                      label: "OB re-tee (+1)",
                      className: "ob-btn",
                      body: "OB re-tee (+1)",
                    })}
                  </div>`
                : ""
            }
          </section>

          <section class="card">
            <h3>Penalties</h3>
            <p id="tee-penalty" class="readonly tee-penalty">${esc(teePenaltyLabel(hole))}</p>
            <h4>Non-tee-shot penalties</h4>
            <p class="help penalty-help">2nd shot and 3rd shot or later. The extra swing on a re-hit belongs in Shots to green.</p>
            ${hole.penalties
              .map(
                (penalty, index) => `
                  <div class="penalty">
                    <div class="penalty-top">
                      <span>Penalty ${index + 1}</span>
                      <button type="button" class="tap text-btn" data-action="remove-penalty" data-index="${index}" aria-label="Remove penalty ${index + 1}">Remove</button>
                    </div>
                    <div class="penalty-shot-row" role="group" aria-label="Penalty ${index + 1} shot">
                      ${choiceButton({
                        action: "penalty-shot",
                        value: "2nd",
                        index,
                        pressed: penalty.shot === "2nd",
                        label: "2nd shot",
                        className: "pen-btn",
                        body: "2nd",
                      })}
                      ${choiceButton({
                        action: "penalty-shot",
                        value: "3rd+",
                        index,
                        pressed: penalty.shot === "3rd+",
                        label: "3rd shot or later",
                        className: "pen-btn",
                        body: "3rd+",
                      })}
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
          </section>

          <section class="card">
            <h3>Punch-out / recovery shot</h3>
            <p class="help">${esc(PUNCH_HELP)}</p>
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
          </section>

          <section class="card">
            <h3>Shots to green</h3>
            <p class="help">${esc(SHOTS_HELP)}</p>
            ${stepper("shotsToGreen", hole.shotsToGreen, 0, 15, "Shots to green")}
            ${gir === "unknown" ? "" : `<p class="gir-note">${gir === "hit" ? "Green in regulation" : "Missed the green"}</p>`}
          </section>

          ${
            showApproach
              ? `<section class="card">
                  <h3>Approach miss</h3>
                  <p class="help">Optional. Tap again to clear.</p>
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
                </section>`
              : ""
          }

          <section class="card">
            <div class="split">
              <div>
                <h3>Chips</h3>
                <p class="help">Wedge and iron chips and pitches.</p>
                ${stepper("chips", hole.chips, 0, 8, "Chips")}
              </div>
              <div>
                <h3>Fringe putts</h3>
                <p class="help">Putts from off the green.</p>
                ${stepper("fringePutts", hole.fringePutts, 0, 6, "Fringe putts")}
              </div>
            </div>
          </section>

          <section class="card">
            <h3>Putts</h3>
            <p class="help">On the green only.</p>
            ${stepper("putts", hole.putts, 0, 8, "Putts")}
          </section>

          <section class="card score-card">
            <h3>Score</h3>
            ${stepper("score", hole.score, 0, 80, "Score", true)}
            <p id="score-equation" class="${mismatch ? "equation bad" : "equation"}">${hole.shotsToGreen} shots + ${penalties} penalties + ${hole.putts} putts = ${expected}</p>
            ${mismatch ? `<p id="score-warning" class="warning">${esc(mismatchMessage(hole) ?? "")}</p>` : ""}
            ${mismatch && showSmartHint(hole) ? `<p id="score-hint" class="hint">${esc(REHIT_HINT)}</p>` : ""}
            ${mismatch ? `<button type="button" class="tap add-btn" data-action="use-calculated">Use calculated score</button>` : ""}
          </section>

          ${nav(state.current)}
          <div class="reset-row${resetArmed ? " is-armed" : ""}">
            <button type="button" id="reset-btn" class="tap reset-btn${resetArmed ? " is-armed" : ""}" data-action="reset">${resetArmed ? "Tap again to reset" : "Reset"}</button>
            ${resetArmed ? `<button type="button" id="cancel-reset" class="tap" data-action="cancel-reset">Cancel</button>` : ""}
          </div>
        </div>

        <div class="side-col">
          ${summaryCard(course, summary, scoreText)}
          <section class="card">
            <h2>Copy round</h2>
            <p class="help">Stays on this phone. 16 columns, ready to paste to Tiger.</p>
            <button type="button" id="copy-round" class="tap primary" data-action="copy" data-which="round">${copyFlash === "round" ? "Copied!" : "Copy round"}</button>
            <label class="field" for="csv-preview">Round CSV
              <textarea id="csv-preview" readonly spellcheck="false" autocapitalize="off">${esc(csv)}</textarea>
            </label>
            <button type="button" id="copy-preview" class="tap" data-action="copy" data-which="preview">${copyFlash === "preview" ? "Copied!" : "Copy"}</button>
          </section>
        </div>
      </div>
    </div>`;
}

function summaryCard(
  course: ReturnType<typeof courseById>,
  summary: ReturnType<typeof summarize>,
  scoreText: string,
): string {
  return `
    <section class="card summary">
      <h2>Round</h2>
      <p class="course-line">${esc(course.name)} · Par ${coursePar(course)} · ${course.yards.toLocaleString("en-US")} yd</p>
      <p class="hero-label">Score</p>
      <p class="hero-score">${esc(scoreText)}</p>
      <p class="hero-sub">Out ${summary.out} / In ${summary.inn} · ${summary.holesEntered} of 18 holes</p>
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

function holeButton(hole: HoleDraft, par: number, index: number, current: boolean): string {
  const shown = hole.score > 0 ? String(hole.score) : "·";
  const tone = scoreTone(hole.score, par);
  return `<button type="button" id="hole-${index}" class="hole${tone ? ` ${tone}` : ""}${current ? " is-current" : ""}" data-action="hole" data-index="${index}" aria-current="${current ? "true" : "false"}" aria-label="Hole ${index + 1}, ${hole.score > 0 ? `score ${hole.score}` : "no score yet"}"><span class="hn">${index + 1}</span><span class="hs">${shown}</span></button>`;
}

function scoreTone(score: number, par: number): string {
  if (score <= 0) return "";
  const diff = score - par;
  if (diff <= -1) return "under";
  if (diff === 0) return "even";
  if (diff === 1) return "over";
  return "blow";
}

function nav(current: number): string {
  return `<div class="nav">
    <button type="button" class="tap" data-action="prev" aria-label="Previous hole"${current === 0 ? " disabled" : ""}>Previous</button>
    <button type="button" class="tap" data-action="next" aria-label="Next hole"${current === 17 ? " disabled" : ""}>Next</button>
  </div>`;
}

function stepper(field: string, value: number, min: number, max: number, label: string, large = false): string {
  const valueId = field === "score" ? ` id="score-value"` : "";
  return `<div class="stepper${large ? " stepper-lg" : ""}">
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
