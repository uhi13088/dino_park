import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { getSynthesisRecipe } from '@dino-park/game-data';
import RepeatSynthesisPanel from './RepeatSynthesisPanel';

const query = vi.hoisted(() => vi.fn());
vi.mock('@/api/queries/repeatSynthesis', () => ({
  useRepeatSynthesis: query,
  useRepeatSynthesisAction: () => ({ isPending: false }),
}));

describe('지정 하이브리드 합성 견적', () => {
  it.each([
    [false, /합성이 끝난 레벨에서 이 종을 처음 받아야 개발 성과.*이월되지/],
    [true, /이미 개발한 종/],
  ] as const)(
    'shows the first receipt rule before spending (previously received %s)',
    (alreadyDeveloped, hint) => {
      query.mockReturnValue({
        data: {
          unlocked: true,
          alreadyDeveloped,
          recipe: getSynthesisRecipe('ankylodocus'),
          availableRecipeIds: ['ankylodocus'],
          gold: 24000,
          leaderGoldSaved: 180,
          attempt: 1,
          successChance: 0.5,
          guaranteedAttempt: 5,
          parents: [],
          ingredients: [],
          missing: [],
          focuses: [
            {
              id: 'balanced',
              label: '균형형',
              outcomes: { appeal: [], speed: [], stamina: [], aggression: [] },
            },
          ],
        },
      });
      render(
        <MemoryRouter
          initialEntries={['/exploration?tab=repeat&recipe=ankylodocus']}
          future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
        >
          <RepeatSynthesisPanel />
        </MemoryRouter>,
      );
      expect(screen.getByText(hint)).toBeVisible();
      expect(screen.getByText(/이네스 180골드 절약/)).toBeVisible();
    },
  );
});
