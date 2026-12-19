import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import type { LoginResponse, ParkRecoveryResponse, ScoutExpeditionState } from '@dino-park/shared';
import { isIsolatedParkConfigured, isolatedParkSetup, test } from './isolated-park';
import { selectTestLeader } from './park-entry-api';

test.skip(!isIsolatedParkConfigured, isolatedParkSetup);

test('zero gold and no animals can repay a recovery loan after normal reopening', async ({
  request,
  database,
}) => {
  const login = await request.post('/api/auth/toss/login', {
    data: { tossId: `recovery-${randomUUID()}`, nickname: '복구 개장 검증' },
  });
  expect(login.ok()).toBeTruthy();
  const { user, park, accessToken } = (await login.json()).data as LoginResponse;
  const headers = { Authorization: `Bearer ${accessToken}` };
  const post = (path: string, data?: object) => request.post(`/api${path}`, { headers, data });
  const status = async (): Promise<ParkRecoveryResponse> =>
    (await (await request.get('/api/parks/me/recovery', { headers })).json()).data;

  try {
    await selectTestLeader(request, headers);
    expect((await post('/parks/me/starter')).ok()).toBeTruthy();
    // Prepare only the failed save. Later costs and repaid gold use the real economy.
    await database.dinosaur.deleteMany({ where: { parkId: park.id } });
    await database.currency.update({ where: { userId: user.id }, data: { gold: 0 } });
    // Reuse the real starter grass even if the saved visitor path had been removed.
    await database.park.update({ where: { id: park.id }, data: { roadLayout: [] } });
    expect(await status()).toMatchObject({ status: 'available', canResume: false });

    const starts = await Promise.all([
      post('/parks/me/recovery/start'),
      post('/parks/me/recovery/start'),
    ]);
    const openings = await Promise.all(
      starts.map(async (reply) => {
        expect(reply.ok(), await reply.text()).toBeTruthy();
        return (await reply.json()).data as ParkRecoveryResponse;
      }),
    );
    expect(openings[0]).toMatchObject({
      status: 'active',
      canResume: false,
      temporaryHabitat: false,
      loan: {
        principal: 0,
        repaymentPercent: 20,
        actions: [{ kind: 'building', id: 'visitor-viewing-platform', coveredGold: 1500 }],
      },
    });
    expect(openings[1].rescueDinosaurId).toBe(openings[0].rescueDinosaurId);
    const rescueId = openings[0].rescueDinosaurId!;
    expect(await database.dinosaur.count({ where: { parkId: park.id, isRelief: true } })).toBe(1);
    expect((await request.delete(`/api/dinosaurs/${rescueId}`, { headers })).status()).toBe(400);
    expect((await post('/parks/me/recovery/resume')).status()).toBe(400);
    expect(
      (await request.patch('/api/parks/me/open', { headers, data: { isOpen: false } })).status(),
    ).toBe(400);

    // Shift the saved start of the interval in the disposable park and run the actual economy.
    const fourHoursAgo = new Date(Date.now() - 4 * 3600_000);
    const activePark = await database.park.findUniqueOrThrow({ where: { id: park.id } });
    const opening = activePark.recoveryOpening as object;
    await database.park.update({
      where: { id: park.id },
      data: {
        economySettledAt: fourHoursAgo,
        onlineUntil: fourHoursAgo,
        recoveryOpening: { ...opening, startedAt: +fourHoursAgo },
      },
    });
    await database.building.updateMany({
      where: { parkId: park.id },
      data: { createdAt: fourHoursAgo },
    });
    await database.dinosaur.update({ where: { id: rescueId }, data: { createdAt: fourHoursAgo } });
    const operations = await request.get('/api/parks/me/operations', { headers });
    expect(operations.ok(), await operations.text()).toBeTruthy();
    const paid = await database.park.findUniqueOrThrow({ where: { id: park.id } });
    const goldEarned = (await database.currency.findUniqueOrThrow({ where: { userId: user.id } }))
      .gold;
    expect(paid).toMatchObject({
      totalVisitors: 0,
      totalAdmissionGold: 0,
      recoveryIntroVisitors: 10,
      firstVisitorsRewarded: true,
    });
    expect(goldEarned).toBe(0);
    const points = await request.get('/api/great-figures/points', { headers });
    expect((await points.json()).data.balances.management).toBe(0);
    expect(await status()).toMatchObject({ status: 'active', rescueDinosaurId: rescueId });
    const optionalInvestment = await post('/buildings', {
      typeId: 'production-lumberyard',
      positionX: 12,
      positionY: 10,
    });
    expect(optionalInvestment.status()).toBe(400);
    expect((await optionalInvestment.json()).message).toContain('복구 개장 중');
    // The recovered path reaches the grassland. Extend it beside the new viewing platform.
    const route = await request.patch('/api/parks/me/roads', {
      headers,
      data: { add: Array.from({ length: 9 }, (_, index) => ({ x: index + 4, y: 11 })), remove: [] },
    });
    expect(route.ok(), await route.text()).toBeTruthy();

    const platform = await post('/buildings', {
      typeId: 'visitor-viewing-platform',
      positionX: 12,
      positionY: 10,
    });
    expect(platform.ok(), await platform.text()).toBeTruthy();
    const platformId = (await platform.json()).data.id;
    expect(await database.building.findUnique({ where: { id: platformId } })).toMatchObject({
      recoveryLoanGold: 1500,
    });
    await database.building.update({
      where: { id: platformId },
      data: { completesAt: new Date(Date.now() - 1) },
    });
    const hire = await post('/explorations/scouts/hire', { slot: 1 });
    expect(hire.ok(), await hire.text()).toBeTruthy();
    const { scouts } = (await hire.json()).data as ScoutExpeditionState;
    expect(await status()).toMatchObject({
      loan: {
        principal: 1500,
        actions: [
          { kind: 'dispatch', id: 'first-iguanodon-v1', spotId: 'park-meadow', coveredGold: 100 },
        ],
      },
    });
    expect(
      (
        await post('/explorations/scouts/dispatch', {
          scoutId: scouts[0].id,
          spotId: 'nest-hill',
          missionId: 'return-target-parasaurolophus',
        })
      ).status(),
    ).toBe(400);
    const dispatch = await post('/explorations/scouts/dispatch', {
      scoutId: scouts[0].id,
      spotId: 'park-meadow',
      missionId: 'first-iguanodon-v1',
    });
    expect(dispatch.ok(), await dispatch.text()).toBeTruthy();
    const { scouts: dispatched } = (await dispatch.json()).data as ScoutExpeditionState;
    const reportId = dispatched[0].assignment!.id;
    await database.scoutAssignment.update({
      where: { id: reportId },
      data: { completesAt: new Date(Date.now() - 1) },
    });
    expect((await post(`/explorations/scouts/reports/${reportId}/claim`)).ok()).toBeTruthy();
    const egg = await database.hatchingQueue.findFirstOrThrow({
      where: { userId: user.id, speciesId: 'iguanodon', completed: false },
    });
    expect((await post(`/explorations/hatching/${egg.id}/start`)).ok()).toBeTruthy();
    await database.hatchingQueue.update({
      where: { id: egg.id },
      data: { completesAt: new Date(Date.now() - 1) },
    });
    const hatch = await post(`/explorations/hatching/${egg.id}/claim`);
    expect(hatch.ok(), await hatch.text()).toBeTruthy();
    const ownId = (await hatch.json()).data.hatchedDinosaur.id;
    expect(ownId).not.toBe(rescueId);
    const place = await post(`/dinosaurs/${ownId}/place`, { positionX: 9, positionY: 9 });
    expect(place.ok(), await place.text()).toBeTruthy();
    expect(await status()).toMatchObject({
      status: 'active',
      canResume: true,
      loan: { principal: 1600, actions: [] },
    });
    expect(await database.currency.findUnique({ where: { userId: user.id } })).toMatchObject({
      gold: 0,
    });
    for (const result of await Promise.all([
      post('/parks/me/recovery/resume'),
      post('/parks/me/recovery/resume'),
    ])) {
      expect(result.ok(), await result.text()).toBeTruthy();
    }
    expect(await status()).toMatchObject({ status: 'unavailable', canResume: false });
    expect(await database.dinosaur.findUnique({ where: { id: rescueId } })).toBeNull();
    expect(await database.dinosaur.findUnique({ where: { id: ownId } })).toMatchObject({
      isInPark: true,
      isRelief: false,
    });
    expect(await database.park.findUnique({ where: { id: park.id } })).toMatchObject({
      isOpen: true,
      recoveryOpening: null,
    });
    // Replay four exact offline hours after normal service starts using this same park.
    const normalFrom = new Date(Date.now() - 4 * 3600_000 - 10);
    const normalPark = await database.park.findUniqueOrThrow({ where: { id: park.id } });
    await database.park.update({
      where: { id: park.id },
      data: {
        economySettledAt: normalFrom,
        onlineUntil: normalFrom,
        recoveryLoan: { ...(normalPark.recoveryLoan as object), repaymentAt: null },
      },
    });
    await database.dinosaur.update({
      where: { id: ownId },
      data: { createdAt: normalFrom, lastFedAt: normalFrom },
    });
    await database.building.updateMany({
      where: { parkId: park.id },
      data: { createdAt: normalFrom },
    });
    const normal = await request.get('/api/parks/me/operations', { headers });
    expect(normal.ok(), await normal.text()).toBeTruthy();
    const normalData = (await normal.json()).data;
    const afterRepayment = await status();
    const repaid = 1600 - afterRepayment.loan!.principal;
    expect(repaid).toBeGreaterThan(500);
    expect(repaid).toBeLessThan(600);
    expect(normalData.gold).toBeGreaterThan(2000);
    expect(Math.abs(normalData.gold / 4 - repaid)).toBeLessThanOrEqual(1);
    console.info(
      `복구 개장 4시간 잔액 ${goldEarned}, 정상 개장 4시간 잔액 ${normalData.gold}, 원금 상환 ${repaid}`,
    );
  } finally {
    await database.user.delete({ where: { id: user.id } });
  }
});

test('a stored egg is preferred but an unusable habitat allows a temporary relief exhibit', async ({
  request,
  database,
}) => {
  const login = await request.post('/api/auth/toss/login', {
    data: { tossId: `recovery-${randomUUID()}`, nickname: '복구 조건 검증' },
  });
  expect(login.ok()).toBeTruthy();
  const { user, park, accessToken } = (await login.json()).data as LoginResponse;
  const headers = { Authorization: `Bearer ${accessToken}` };
  try {
    await selectTestLeader(request, headers);
    expect((await request.post('/api/parks/me/starter', { headers })).ok()).toBeTruthy();
    await database.dinosaur.deleteMany({ where: { parkId: park.id } });
    await database.currency.update({ where: { userId: user.id }, data: { gold: 0 } });
    await database.hatchingQueue.create({
      data: {
        userId: user.id,
        eggType: 'common',
        speciesId: 'parasaurolophus',
        readyToStart: true,
        completesAt: new Date(),
      },
    });
    const pending = await request.get('/api/parks/me/recovery', { headers });
    expect((await pending.json()).data).toMatchObject({
      status: 'unavailable',
      action: 'exploration',
    });
    expect((await request.post('/api/parks/me/recovery/start', { headers })).status()).toBe(400);
    await database.building.deleteMany({ where: { parkId: park.id, typeId: 'habitat-grassland' } });
    // Older saves can have a gate in the middle of the park as well as a missing grassland.
    await database.building.updateMany({
      where: { parkId: park.id, typeId: 'operation-entrance-gate' },
      data: { positionX: 4, positionY: 4 },
    });
    const hero = await database.dinosaur.create({
      data: {
        parkId: park.id,
        speciesId: 'stegoceratops',
        positionX: 0,
        positionY: 0,
        isInPark: false,
      },
    });
    const claimedAt = new Date();
    await database.firstSynthesisJob.create({
      data: {
        parkId: park.id,
        labId: 'recovery-fixture',
        parentIds: [],
        startedAt: claimedAt,
        readyAt: claimedAt,
        claimedAt,
        resultDinosaurId: hero.id,
      },
    });
    const relief = await request.post('/api/parks/me/recovery/start', { headers });
    expect(relief.ok(), await relief.text()).toBeTruthy();
    expect((await relief.json()).data).toMatchObject({
      status: 'active',
      temporaryHabitat: true,
      loan: { actions: [{ kind: 'building', id: 'habitat-grassland', coveredGold: 5000 }] },
    });
    expect(await database.hatchingQueue.count({ where: { userId: user.id } })).toBe(1);
    const active = await database.park.findUniqueOrThrow({ where: { id: park.id } });
    const oneMinuteAgo = new Date(Date.now() - 60_000);
    await database.park.update({
      where: { id: park.id },
      data: {
        economySettledAt: oneMinuteAgo,
        onlineUntil: oneMinuteAgo,
        recoveryOpening: { ...(active.recoveryOpening as object), startedAt: +oneMinuteAgo },
      },
    });
    await database.dinosaur.updateMany({
      where: { parkId: park.id, isRelief: true },
      data: {
        createdAt: oneMinuteAgo,
      },
    });
    const settled = await request.get('/api/parks/me/operations', { headers });
    expect(settled.ok(), await settled.text()).toBeTruthy();
    const operation = (await settled.json()).data;
    expect(operation.totalVisitors).toBe(0);
    expect(operation.gold).toBe(0);
    expect(operation.occupancy.current).toBeGreaterThan(0);
    expect(operation.occupancy.capacity).toBe(24);
    expect(
      await database.firstSynthesisJob.findUnique({ where: { parkId: park.id } }),
    ).toMatchObject({
      resultDinosaurId: hero.id,
      exhibitedAt: null,
    });
    expect(await database.dinosaur.findUnique({ where: { id: hero.id } })).toMatchObject({
      isRelief: false,
      isInPark: false,
    });
    const moved = await request.patch('/api/parks/me/entrance', {
      headers,
      data: { positionX: 1, positionY: 16 },
    });
    expect(moved.ok(), await moved.text()).toBeTruthy();
    const grass = await request.post('/api/buildings', {
      headers,
      data: { typeId: 'habitat-grassland', positionX: 8, positionY: 8 },
    });
    expect(grass.ok(), await grass.text()).toBeTruthy();
    const grassId = (await grass.json()).data.id;
    expect(await database.building.findUnique({ where: { id: grassId } })).toMatchObject({
      recoveryLoanGold: 5000,
    });
    await database.building.update({
      where: { id: grassId },
      data: { completesAt: new Date(Date.now() - 1) },
    });
    const savedEgg = await database.hatchingQueue.findFirstOrThrow({ where: { userId: user.id } });
    expect(
      (await request.post(`/api/explorations/hatching/${savedEgg.id}/start`, { headers })).ok(),
    ).toBeTruthy();
    await database.hatchingQueue.update({
      where: { id: savedEgg.id },
      data: { completesAt: new Date(Date.now() - 1) },
    });
    const hatch = await request.post(`/api/explorations/hatching/${savedEgg.id}/claim`, {
      headers,
    });
    expect(hatch.ok(), await hatch.text()).toBeTruthy();
    const own = (await hatch.json()).data.hatchedDinosaur.id;
    const place = await request.post(`/api/dinosaurs/${own}/place`, {
      headers,
      data: { positionX: 9, positionY: 9 },
    });
    expect(place.ok(), await place.text()).toBeTruthy();
    const resumed = await request.post('/api/parks/me/recovery/resume', { headers });
    expect(resumed.ok(), await resumed.text()).toBeTruthy();
    expect((await resumed.json()).data).toMatchObject({
      status: 'unavailable',
      loan: { principal: 5000, actions: [] },
    });
  } finally {
    await database.user.delete({ where: { id: user.id } });
  }
});
