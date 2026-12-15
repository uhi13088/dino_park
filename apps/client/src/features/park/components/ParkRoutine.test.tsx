import { describe, it, expect } from 'vitest';
import type { DinosaurResponse, ScoutExpeditionState } from '@dino-park/shared';
import { feedingList, stamp } from './ParkRoutine';
import { reports } from '../../exploration/components/CollectResults';

const creature = (id: string, hunger: number, t = 100) =>
  ({ id, hunger, isInPark: true, lastFedAt: new Date(t).toISOString() }) as DinosaurResponse;
describe('routine suggestions', () => {
  it('respects exclusions, hunger and oldest feed without changing the herd', () => {
    const herd = [
      creature('a', 20),
      creature('b', 60),
      creature('c', 60, 50),
      creature('d', 19),
      { ...creature('e', 80), isRelief: true },
      { ...creature('f', 90), isInPark: false },
    ];
    expect(feedingList(herd).map(stamp)).toEqual(['c:50', 'b:100', 'a:100']);
    expect(feedingList(herd, 'a').map(stamp)).toEqual(['a:100', 'c:50', 'b:100']);
    expect(herd[0].id).toBe('a');
  });
  it('only suggests completed material reports for selected repeat missions', () => {
    const report = (id: string, missionId: string, ms: number, type = 'materials') => ({
      id,
      missionId,
      reward: { type },
      readyAt: new Date(ms).toISOString(),
    });
    const state = {
      serverNow: new Date(100).toISOString(),
      repeatedMaterials: ['clay', 'stone'],
      scouts: [
        {
          assignment: report('future', 'clay', 101),
          readyReports: [
            report('ready', 'clay', 100),
            report('other', 'stone', 10),
            report('first', 'new', 99),
            report('egg', 'clay', 20, 'egg'),
          ],
        },
      ],
    } as unknown as ScoutExpeditionState;
    expect(reports(state)).toEqual(['ready', 'other']);
    expect(reports(state, ['clay'])).toEqual(['ready']);
    expect(reports(state, [])).toEqual([]);
  });
});
