export type ProjectField = 'operations' | 'care' | 'field' | 'genetics';
export type ProjectStep = {
  label: string;
  reason: string;
  building?: string;
  shortage?: string;
  hatch?: string;
  technology?: string;
  mission?: string;
  spot?: string;
  dinosaur?: string;
  panel?: 'operations' | 'hybrid' | 'hatch' | 'care' | 'exploration';
};
export type ProjectSample = { guests: number; crowd: number; satisfaction: number };
export interface ParkProjectsState {
  now: number;
  pin: ProjectField;
  paths: { id: ProjectField; title: string; done: boolean; detail: string; step: ProjectStep }[];
  week: {
    end: number;
    title: string;
    description: string;
    completed: ProjectField[];
    surveys: number;
    surveyStep?: ProjectStep;
    genetics: number;
    claimed: boolean;
  };
  supplies: { material: string; label: string; amount: number; missingRoom: number }[];
  pending: number[];
  completedWeeks: number;
  areas: {
    id: string;
    name: string;
    reason: string;
    feedId?: string;
    type: string;
    plaque?: string;
    crowd: number;
    satisfaction: number;
    tourBlock: string;
    visits: number;
    minutes: number;
    quiet: number;
    quietMinutes: number;
  }[];
  tour?: {
    id: string;
    name: string;
    start: number;
    end: number;
    stop?: string;
    candidates: number;
    moved: number;
    before: Record<string, ProjectSample>;
    after: Record<string, ProjectSample>;
  };
  lab?: ProjectStep;
  openingNet: number;
  legacy: string[];
  plaques: number;
}
