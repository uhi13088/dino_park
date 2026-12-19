import type { Prisma } from '@prisma/client';
import { teamInclude } from '../great-figure/figure-support';
import type { PolicyReading, PolicyPlan } from '@dino-park/shared';

export type { PolicyReading, PolicyPlan };
export const policyInclude = {
  ...teamInclude,
  dinosaurs: true,
  buildings: true,
  technologyResearch: true,
  growthClaims: true,
  firstSynthesis: true,
  rideVenues: true,
  resourceInventory: true,
  dinosaurCollections: true,
  scouts: true,
  experimentalHybridRecipes: true,
  experimentalHybridJobs: true,
  productionJobs: true,
} as const;
export type PolicyPark = Prisma.ParkGetPayload<{ include: typeof policyInclude }>;
export type PolicyResult = {
  rows: PolicyReading[];
  earned?: number[];
  availableGold?: number;
  goals?: { id: string; name: string }[];
};
export type PolicyContext = PolicyPlan & {
  tx: Prisma.TransactionClient;
  park: PolicyPark;
  now: number;
  gold: number;
};
export type PolicyProgress = { level: number; milestones: number; projects: number };
export type PolicySave = PolicyPlan & {
  advisoryWatch?: import('./staff-advice').Observation;
  review?: PolicyProgress;
  trialReview?: PolicyProgress;
  revision: number;
  unlocked: Record<string, { at: number; source: string }>;
  skipped?: string;
  weeks: Record<string, number>;
  prior?: Record<string, { at: number; summary: string; metrics?: string[] }>;
};

export function policyState(data: unknown): PolicySave {
  const saved = (data as { policy?: PolicySave } | null)?.policy;
  return saved ?? { revision: 0, active: [], unlocked: {}, weeks: {} };
}
export function policyPlan(data: unknown): PolicyPlan {
  const {
    labPlan,
    secondLabPlan,
    manual,
    active,
    target,
    second,
    deadline,
    reserve,
    goal,
    nextGoal,
    once,
    throughTicket,
    paused,
  } = policyState(data);
  return {
    labPlan,
    secondLabPlan,
    manual,
    active: paused ? [] : active,
    target,
    second,
    deadline,
    reserve,
    goal,
    nextGoal,
    once,
    throughTicket,
    paused,
  };
}
export function activePolicies(data: unknown): number[] {
  return policyPlan(data).active;
}
