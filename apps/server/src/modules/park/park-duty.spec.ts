import { dutyOrder, startDuty } from './park-duty';
import { KEEPER_SHIFT } from './park-habitat-enrichment.logic';

const due = Date.UTC(2026, 11, 14, 12);
type Row = Parameters<typeof startDuty>[2];
function fixture() {
  const row: Row = {
    id: 'a',
    office: '사육사',
    due,
    cost: KEEPER_SHIFT.gold,
    allowance: 0,
    requested: 1,
    revision: 'rev',
    status: 'pending',
    message: '',
    goal: { key: 'none', gold: 0, title: '보호할 목표 없음', wood: 0, stone: 0 },
  };
  const park = {
    recoveryOpening: false,
    buildings: [
      {
        id: 'a',
        typeId: 'habitat-grassland',
        status: 'ACTIVE',
        createdAt: new Date(0),
        positionX: 3,
        positionY: 3,
        habitatEnrichment: {
          revision: 1,
          props: [],
          owned: [],
          keeper: { startedAt: due - KEEPER_SHIFT.hours * 3600000 },
        },
      },
    ],
    dinosaurs: [{ isInPark: true, isRelief: false, positionX: 4, positionY: 4 }],
  };
  const pay = jest.fn().mockResolvedValue({ count: 0 });
  const tx = {
    park: { findUniqueOrThrow: async () => park },
    currency: { updateMany: pay },
  } as unknown as Parameters<typeof startDuty>[0];
  return { park, pay, row, run: () => startDuty(tx, 'user', row, new Date(due)) };
}
describe('one more park shift', () => {
  it('orders competing shifts by due date, then request time and stable id', () => {
    const { row } = fixture();
    const sorted = [
      { ...row, id: 'b' },
      { ...row, id: 'later', requested: 2 },
      { ...row, id: 'early', due: due - 1000 },
      row,
    ].sort(dutyOrder);
    expect(sorted.map((r) => r.id)).toEqual(['early', 'a', 'b', 'later']);
  });
  it('cannot borrow or spend below the required gold', async () => {
    const { run, pay, row } = fixture();
    await run();
    expect(pay).toHaveBeenCalledWith({
      where: { userId: 'user', gold: { gte: KEEPER_SHIFT.gold } },
      data: { gold: { decrement: KEEPER_SHIFT.gold } },
    });
    expect(row.status).toBe('stopped');
    expect(row.message).toContain('잔액');
  });
  it.each(['recovery', 'moved', 'price', 'expired', 'changed goal'])(
    'stops before charging on %s',
    async (mode) => {
      const { run, pay, row, park } = fixture();
      if (mode === 'recovery') park.recoveryOpening = true;
      if (mode === 'moved') park.dinosaurs[0].isInPark = false;
      if (mode === 'expired') row.due++;
      if (mode === 'price') row.cost++;
      if (mode === 'changed goal') row.goal.gold++;
      await run();
      expect(pay).not.toHaveBeenCalled();
      expect(row.status).toBe('stopped');
    },
  );
});
