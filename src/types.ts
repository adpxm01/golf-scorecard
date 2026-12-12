export type TeeShot = "F" | "L" | "R" | "B" | "H" | "OB" | "-";

export type TeeObMode = "OB-drop" | "OB-retee";

export type OtherShot = "2nd" | "3rd+";

export type PenaltyKind =
  | "hazard"
  | "unplayable"
  | "OB-drop"
  | "OB-retee"
  | "lost-drop"
  | "lost-rehit";

export type RecoveryShot = "2nd" | "3rd" | "4th+";

export type ApproachMiss = "short" | "long" | "left" | "right";

export type CountField = "shotsToGreen" | "chips" | "fringePutts" | "putts";

export interface OtherPenalty {
  shot: OtherShot;
  kind: PenaltyKind;
}

export interface HoleDraft {
  tee: TeeShot | null;
  teeObMode: TeeObMode;
  penalties: OtherPenalty[];
  recovery: RecoveryShot[];
  shotsToGreen: number;
  approachMiss: ApproachMiss | null;
  chips: number;
  fringePutts: number;
  putts: number;
  score: number;
  scoreManual: boolean;
}

export interface RoundState {
  courseId: string;
  date: string;
  draft: HoleDraft[];
  current: number;
}

export interface Course {
  id: string;
  name: string;
  csvName: string;
  tees: string;
  yards: number;
  pars: number[];
}
