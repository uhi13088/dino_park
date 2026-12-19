import type { PolicyLabPlan, PolicyLabReserve } from './park-policy-lab.types';
export type { PolicyLabPlan, PolicyLabReserve } from './park-policy-lab.types';
export type PolicyReading = {
  roadAdditions?: { x: number; y: number }[];
  tile?: { x: number; y: number };
  id: number;
  status: 'ready' | 'waiting' | 'blocked' | 'done' | 'urgent';
  summary: string;
  metrics?: string[];
  target?: string;
  estimated?: boolean;
  action?: string;
  cost?: number;
};
export type PolicyPlan = {
  labPlan?: PolicyLabPlan;
  secondLabPlan?: PolicyLabReserve;
  manual?: string[];
  active: number[];
  once?: number;
  throughTicket?: number;
  paused?: boolean;
  target?: string;
  second?: string;
  deadline?: number;
  reserve?: number;
  goal?: string;
  nextGoal?: string;
};
export type PolicyChange = PolicyPlan & {
  revision: number;
  recover?: number;
  week?: number;
  dismiss?: string;
  trial?: number;
  confirmGold?: number;
};
export type PolicyState = PolicyPlan & {
  schedule: PolicySchedule;
  goldBalance: number;
  exhibits: { id: string; name: string }[];
  revision: number;
  level: number;
  slots: number;
  leader: string;
  unlocked: Record<string, { at: number; source: string }>;
  weeks: number[];
  viewing?: { label: string; facts: string[]; warning: boolean }[];
  readings: PolicyReading[];
  /** Whether to surface the first suggestion without opening the policy panel. */
  proactive?: boolean;
  suggestions: number[];
  key?: string;
  goals: { id: string; name: string }[];
  earlier: Record<string, { at: number; summary: string; metrics?: string[] }>;
  updatedAt: number;
  nextTicket: number;
};
export const policySlots = (level: number, leader?: string) =>
  (level >= 50 ? 6 : level >= 35 ? 5 : level >= 20 ? 4 : level >= 10 ? 3 : 2) +
  (leader === 'sora' ? 1 : 0);
export const POLICY_REVIEW_GOLD_PER_LEVEL = 100;

export type PolicySchedule = {
  review: 'opening' | 'level' | 'milestone' | 'project' | 'locked';
  trialAvailable: boolean;
  goldCost: number;
};
