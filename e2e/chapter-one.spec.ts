import { randomUUID } from 'node:crypto';
import { expect, type APIResponse } from '@playwright/test';
import type { LoginResponse, ParkOperationsResponse } from '@dino-park/shared';
import { isIsolatedParkConfigured, isolatedParkSetup, test } from './isolated-park';
import { completePrologue, selectTestLeader } from './park-entry-api';

test.skip(!isIsolatedParkConfigured, isolatedParkSetup);

const chapter = '/stories/chapters/chapter-1';
const due = () => new Date(Date.now() - 1);

async function payload(response: Promise<APIResponse>) {
  const result = await response;
  await expect(result).toBeOK();
  return (await result.json()).data;
}

test('chapter 1 requires paid entry, a completed platform and a placed hatchling without story rewards', async ({
  request,
  database,
}) => {
  const account: LoginResponse = await payload(
    request.post('/api/auth/toss/login', {
      data: { tossId: `ch1-${randomUUID()}`, nickname: '첫 부화 검증' },
    }),
  );
  const userId = account.user.id;
  const parkId = account.park.id;
  const headers = { Authorization: `Bearer ${account.accessToken}` };
  const get = (path: string) => payload(request.get('/api' + path, { headers }));
  const post = (path: string, data?: object) =>
    payload(request.post('/api' + path, { headers, data }));
  const advance = (sceneId: string) => post(chapter + '/advance', { sceneId });
  const blocked = async (sceneId: string, firstStep: string) => {
    const saved = await post(chapter + '/start');
    expect(saved).toMatchObject({
      currentScene: { id: sceneId },
      requirement: { firstStep },
      isChapterComplete: false,
    });
    const result = await request.post('/api' + chapter + '/advance', {
      headers,
      data: { sceneId },
    });
    expect(result.status()).toBe(400);
    expect((await get(chapter)).progress).toMatchObject({ sceneId, completed: false });
  };
  const assets = () =>
    database.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        currency: true,
        park: {
          select: {
            exp: true,
            level: true,
            _count: { select: { buildings: true, dinosaurs: true, dinosaurCollections: true } },
            resourceInventory: { orderBy: { id: 'asc' } },
          },
        },
      },
    });

  try {
    await selectTestLeader(request, headers);
    await completePrologue(request, headers);
    await post('/parks/me/starter');
    await blocked('ch1-scene-1', 'admission');
    const [para] = (await get('/parks/me')).dinosaurs;
    await post(`/dinosaurs/${para.id}/place`, { positionX: 9, positionY: 9 });
    await post(`/dinosaurs/${para.id}/feed`);
    const opened = await payload(
      request.patch('/api/parks/me/open', {
        headers,
        data: { isOpen: true },
      }),
    );
    expect(opened).toMatchObject({ isOpen: true, totalVisitors: 0, totalAdmissionGold: 0 });
    await blocked('ch1-scene-1', 'admission');

    // Move only this QA park's opening clock and first sailing. The server must sell
    // real tickets and grant the level, never seed guest counts, ledger entries or XP.
    const park = await database.park.findUniqueOrThrow({ where: { id: parkId } });
    const harbor = park.harborService as {
      firstSailingAt: number;
      gate: { nextAt: number; voyages: { departAt: number }[] };
    };
    const elapsed = 100_000;
    const from = new Date(harbor.firstSailingAt - elapsed);
    await database.park.update({
      where: { id: parkId },
      data: {
        economySettledAt: from,
        harborService: {
          ...harbor,
          firstSailingAt: from.getTime(),
          gate: {
            ...harbor.gate,
            nextAt: harbor.gate.nextAt - elapsed,
            voyages: harbor.gate.voyages.map((v) => ({ ...v, departAt: v.departAt - elapsed })),
          },
        },
        buildings: { updateMany: { where: {}, data: { createdAt: from } } },
        dinosaurs: { updateMany: { where: {}, data: { createdAt: from, lastFedAt: from } } },
      },
    });
    const paid: ParkOperationsResponse = await get('/parks/me/operations');
    expect(paid.totalVisitors).toBeGreaterThanOrEqual(paid.firstVisitorsGoal.target);
    expect(paid.totalAdmissionGold).toBe(paid.totalVisitors * paid.ticketPrice);
    expect(paid.parkLevel).toBe(2);
    await blocked('ch1-scene-1', 'platform');
    // Build along the initial diagonal path from the gate to the grassland.
    expect(paid.pathTiles).toContainEqual({ x: 7, y: 10 });
    const platform = await post('/buildings', {
      typeId: 'visitor-viewing-platform',
      positionX: 7,
      positionY: 9,
    });
    await blocked('ch1-scene-1', 'platform');
    await database.building.update({ where: { id: platform.id }, data: { completesAt: due() } });
    await get('/parks/me/operations');
    const beforeChapter = await assets();
    expect((await advance('ch1-scene-1')).currentScene.id).toBe('ch1-scene-2');
    await blocked('ch1-scene-2', 'scout');
    expect(await assets()).toEqual(beforeChapter);

    const { scouts } = await post('/explorations/scouts/hire', { slot: 1 });
    const dispatched = await post('/explorations/scouts/dispatch', {
      scoutId: scouts[0].id,
      spotId: 'park-meadow',
      missionId: 'first-iguanodon-v1',
    });
    const report = dispatched.scouts[0].assignment.id;
    await database.scoutAssignment.update({ where: { id: report }, data: { completesAt: due() } });
    await blocked('ch1-scene-2', 'scout');
    await post(`/explorations/scouts/reports/${report}/claim`);
    const hatch = async (stage: string) => {
      const state = await get('/explorations/first');
      expect(state.stage).toBe(stage);
      await blocked('ch1-scene-2', 'hatch');
      return state.egg.id;
    };
    const egg = await hatch('egg');
    await post(`/explorations/hatching/${egg}/start`);
    await hatch('hatching');
    await database.hatchingQueue.update({ where: { id: egg }, data: { completesAt: due() } });
    await hatch('hatch_ready');
    const { hatchedDinosaur } = await post(`/explorations/hatching/${egg}/claim`);
    expect(hatchedDinosaur.speciesId).toBe('iguanodon');
    await blocked('ch1-scene-2', 'place');
    await post(`/dinosaurs/${hatchedDinosaur.id}/place`, { positionX: 10, positionY: 9 });
    expect((await get('/explorations/first')).stage).toBe('complete');

    const beforeEnding = await assets();
    const ending = await advance('ch1-scene-2');
    expect(ending.currentScene.id).toBe('ch1-scene-3');
    expect(ending.releasedIguanodon).not.toBe(true);
    const completed = { isChapterComplete: true, currentScene: null, rewards: [] };
    expect(await advance('ch1-scene-3')).toMatchObject(completed);
    expect(await post(chapter + '/start')).toMatchObject(completed);
    expect(await advance('ch1-scene-3')).toMatchObject(completed);
    expect(await assets()).toEqual(beforeEnding);
  } finally {
    await database.user.delete({ where: { id: userId } });
  }
});
