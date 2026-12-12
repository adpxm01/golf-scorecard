# Golf Scorecard

Hole-by-hole scoring for a round at Pinewoods, built for an iPhone on the course.

Scores stay in this browser. There is no account and no server. When the round is done, copy the 16-column CSV and paste it to Tiger.

## On your iPhone

1. Open the scorecard in Safari.
2. Tap Share, then Add to Home Screen.
3. Open it from the icon next time. After the first visit it still works with no signal.

## Add a course

Add an object to `COURSES` in `src/courses.ts`. Include 18 pars and a `csvName` with no comma.
