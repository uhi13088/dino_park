import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { MaterialQuality, Rarity, type PolicyPlan } from '@dino-park/shared';
import { PolicyLabTargets } from './PolicyLabTargets';

afterEach(cleanup);
it('preserves the current plan and clears stale guidance when reserve parents change', () => {
  let latest: PolicyPlan = { active: [41], target: 'iguanodon', second: 'nothosaurus' };
  function Host() {
    const [plan, set] = useState(latest);
    return (
      <PolicyLabTargets
        plan={plan}
        update={(p) => {
          latest = { ...plan, ...p };
          set(latest);
        }}
      />
    );
  }
  render(<Host />);
  const select = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  select('이번 실험 방향', 'sprint');
  select('이번 실험 환경 유도', 'water:' + MaterialQuality.HIGH);
  select('다음 실험 재료', 'on');
  select('다음 실험 부모 1', 'dimorphodon');
  select('다음 실험 부모 2', 'nothosaurus');
  select('다음 실험 환경 유도', 'flight:' + MaterialQuality.MIDDLE);
  select('다음 실험 부모 1', 'tapejara');
  expect(latest.secondLabPlan?.guidance?.environment).toBe('flight');
  select('다음 실험 부모 1', 'iguanodon');
  expect(latest.secondLabPlan?.guidance).toBeUndefined();
  expect(screen.getByText(/적용할 수 없는 환경 유도를 해제/)).toBeTruthy();
  expect(latest.labPlan).toMatchObject({
    tier: Rarity.EPIC,
    focus: 'sprint',
    guidance: { environment: 'water', quality: MaterialQuality.HIGH },
  });
  select('다음 실험 재료', 'off');
  expect(latest.secondLabPlan).toBeUndefined();
});
