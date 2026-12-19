import cards from './park-policies.json';
export const PARK_POLICIES: ReadonlyArray<Readonly<(typeof cards)[number]>> = cards;
export const policyById = (id: number) => PARK_POLICIES.find((card) => card.id === id);

import presets from './park-policy-plans.json';
export const PARK_POLICY_PLANS = presets;
export function availablePreset(ids: number[], owned: Record<string, unknown>, slots: number) {
  return ids.filter((id) => Object.hasOwn(owned, id)).slice(0, slots);
}
