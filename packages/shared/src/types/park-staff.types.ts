/** A recommendation never places an order. Each preview is for just one employee. */
export interface StaffPlan {
  count: number;
  recommended: number;
  reason: string;
  currentEffect: string;
  /** Null when the next person would have no work to do. */
  addEffect: string | null;
  removeEffect: string | null;
  /** Higher is more urgent. Zero means no action is recommended. */
  priority: number;
}

export const STAFF_JOBS = ['keeper', 'cleaner', 'maintenance', 'vet', 'security'] as const;
export type StaffJob = (typeof STAFF_JOBS)[number];

export interface ParkStaffTeam {
  job: StaffJob;
  label: string;
  hourlyGold: number;
  revision: number;
  staffing: StaffPlan;
  /** Number of employees currently covered by an old paid shift. */
  prepaidCount: number;
  /** A prior paid booking covers the next hire until it expires. */
  addDeferred?: boolean;
}
