import type { Course } from "./types";

/** Add a course here and it shows up in the course picker. */
export const COURSES: Course[] = [
  {
    id: "pinewoods",
    name: "Pinewoods G&CC, Baguio (blue tees)",
    csvName: "Pinewoods G&CC Baguio",
    tees: "blue",
    yards: 5557,
    pars: [4, 4, 4, 4, 4, 3, 5, 4, 3, 5, 4, 3, 5, 5, 4, 3, 4, 4],
  },
];

export function courseById(id: string): Course {
  return COURSES.find((course) => course.id === id) ?? COURSES[0];
}
