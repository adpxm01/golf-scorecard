# Golf Scorecard

Hole-by-hole scoring for a round, built for an iPhone on the course.

Scores stay in this browser. There is no account and no server. When the round is done, copy the 16-column CSV and paste it to Tiger.

## On your iPhone

1. Open the scorecard in Safari.
2. Tap Share, then Add to Home Screen.
3. Open it from the icon next time. After the first visit it still works with no signal.

## Using it

- Start screen: pick the date (today in the Philippines), the course and the tees, then tap Create Scorecard. A round in progress shows "Resume round". Starting a new round asks first.
- Each hole, top to bottom in play order: tee shot, full swings, penalties, Recovery (one row, "None" until you tap it), missed green (only when it applies), chips, fringe putts, putts, score.
- A hole with shots but no putts is flagged "needs checking" and left out of the totals until you add putts, or set the score yourself if you holed out.
- Leaving a hole that needs checking (or whose score doesn't add up) opens a panel first. Its buttons (I holed out, Use calculated score, Keep it / Keep N, Clear this hole) fix the hole you are on and close the panel; you stay on that hole and tap Next hole yourself. After "Keep", leaving the unchanged hole doesn't ask again.
- Green in reg. (quick button): sets full swings so that shots to green + penalty strokes = par − 2 (Tiger's rule). On a hole where a penalty makes that impossible, the button is hidden.
- Up-and-downs: missed green, then a chip or fringe putt, then at most 2 more strokes (chips + fringe putts + putts <= 2).
- Full swings: every real swing, including the tee shot, re-tees and whiffs. Not chips, fringe putts, putts or penalty strokes. Shots to green = full swings + chips + fringe putts.
- Undo and Redo are in the top bar. Clear hole and Clear round ask first, and Undo brings them back.

## Add a course

Add an object to `COURSES` in `src/courses.ts`. Include 18 pars, a `csvName` with no comma, `tees` (lowercase CSV value) and `teeName`.
Courses typed in on the phone ("Type it myself") are saved in this browser and can be edited from the start screen.
