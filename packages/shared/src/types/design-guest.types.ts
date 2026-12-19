export type GuestPlan = {
  primary: string;
  secondary?: string;
  third?: string;
  species?: string;
  otherSpecies?: string;
  mode:
    | 'quiet'
    | 'watch'
    | 'wide'
    | 'forest'
    | 'alternate'
    | 'focus'
    | 'ride'
    | 'observe'
    | 'trial';
  /** Coordinates are existing walkable feeding candidates. */
  bowl?: string;
  via?: string[];
  first?: boolean;
  share?: number;
  closed?: 'left' | 'right';
  retry?: boolean;
  entrants?: string[];
};
export type GuestProgram = {
  kind: 'alex' | 'mira' | 'sora' | 'mateo';
  plans: GuestPlan[];
  slot: number;
  /** The server supplies the activation time and animal identities. */
  since?: number;
  herd?: string[];
  mounts?: string[];
};
export type GuestRace = {
  building: string;
  dinosaur: string;
  at: number;
  finish: number;
  restUntil: number;
  skipped?: boolean;
};
export type GuestReport = {
  homes: {
    id: string;
    species: { id: string; name: string }[];
    seats: number;
    adjacent: string[];
    fronts: { point: string; visible: number; walk: number }[];
    bowls: { point: string; visible: number; walk: number }[];
    warning: boolean;
    round?: number;
    keeper?: boolean;
    recent?: string;
    closed: number;
    featured: number;
  }[];
  rides: {
    id: string;
    name: string;
    reason?: string;
    ready?: number;
    seconds?: number;
    riders: number;
    best?: number;
  }[];
  races: GuestRace[];
  cards: number[];
  manual: string[];
  paused: boolean;
  wave?: number;
  message?: string;
};
