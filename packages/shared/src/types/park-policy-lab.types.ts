import type { ExperimentalHybridSelection } from './experimental-hybrid.types';

/** Policies select species, while an actual experiment still requires two individual IDs. */
export type PolicyLabPlan = Omit<ExperimentalHybridSelection, 'parentIds'>;
export type PolicyLabReserve = PolicyLabPlan & { speciesIds: [string, string] };
