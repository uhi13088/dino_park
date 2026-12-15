import { expect, type APIResponse, type Page } from '@playwright/test';
import type {
  AvailableGreatFiguresResponse,
  BuildingResponse,
  GreatFigurePointBalances,
  GreatFigurePointsResponse,
  LoginResponse,
} from '@dino-park/shared';
import { isIsolatedParkConfigured, isolatedParkSetup, test } from './isolated-park';

test.skip(!isIsolatedParkConfigured, isolatedParkSetup);

async function authenticateGreatFigurePage(page: Page, account: LoginResponse) {
  await page.addInitScript((player) => {
    localStorage.setItem('accessToken', player.accessToken);
    localStorage.setItem('refreshToken', player.refreshToken);
    localStorage.setItem(
      'dino-park-auth',
      JSON.stringify({
        state: {
          isAuthenticated: true,
          user: player.user,
          currency: player.currency,
          park: player.park,
        },
        version: 0,
      }),
    );
  }, account);
}

test('earn separate starting career GP and spend husbandry points through the codex', async ({
  page,
  request,
  database,
}) => {
  const login = await request.post('/api/auth/toss/login', {
    data: { tossId: `gp-intro-${Date.now()}-${Math.random()}`, nickname: '위인 도감 검증' },
  });
  expect(login.ok()).toBeTruthy();
  const { data: account }: { data: LoginResponse } = await login.json();
  const headers = { Authorization: `Bearer ${account.accessToken}` };

  try {
    const starter = await request.post('/api/parks/me/starter', { headers });
    expect(starter.ok()).toBeTruthy();
    const { data: park } = await (await request.get('/api/parks/me', { headers })).json();
    const para = park.dinosaurs[0];
    expect(para.speciesId).toBe('parasaurolophus');

    const start = await request.post('/api/stories/chapters/prologue/start', { headers });
    expect(start.ok()).toBeTruthy();
    let { data: story } = await start.json();
    for (let scene = 0; scene < 4; scene += 1) {
      const advance = await request.post('/api/stories/chapters/prologue/advance', {
        headers,
        data: { sceneId: story.currentScene.id, choiceId: story.currentScene.choices?.[0]?.id },
      });
      expect(advance.ok()).toBeTruthy();
      ({ data: story } = await advance.json());
    }
    expect(story.isChapterComplete).toBe(true);
    const placed = await request.post(`/api/dinosaurs/${para.id}/place`, {
      headers,
      data: { positionX: 9, positionY: 9 },
    });
    expect(placed.ok()).toBeTruthy();
    const feed = await request.post(`/api/dinosaurs/${para.id}/feed`, { headers });
    expect(feed.ok()).toBeTruthy();
    expect((await feed.json()).data.hungerReduce).toBeGreaterThan(0);

    const points = await request.get('/api/great-figures/points', { headers });
    expect((await points.json()).data).toMatchObject({
      balances: { general: 0, legacy: 100, husbandry: 100 },
      legacyAllocationAvailable: false,
    });
    const catalogue = await request.get('/api/great-figures/available', { headers });
    const { greatFigures }: AvailableGreatFiguresResponse = (await catalogue.json()).data;
    expect(greatFigures).toHaveLength(50);
    const counts = [
      ['research', 10],
      ['construction', 7],
      ['management', 7],
      ['exploration', 6],
      ['husbandry', 7],
      ['medical', 5],
      ['security', 4],
      ['legacy', 4],
    ] as const;
    for (const [track, count] of counts) {
      expect(greatFigures.filter((figure) => figure.pointTrack === track)).toHaveLength(count);
    }

    await authenticateGreatFigurePage(page, account);
    await page.goto('/great-figures');
    await expect(page.getByRole('heading', { name: '위인 도감' })).toBeVisible();
    await page.getByRole('button', { name: /윌리엄.*영입 가능/ }).click();
    await expect(page.getByRole('progressbar', { name: '사육 GP 영입 진행' })).toHaveAttribute(
      'value',
      '100',
    );
    const recruited = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/great-figures/gf-032/recruit') &&
        response.request().method() === 'POST',
    );
    await page.getByRole('button', { name: '영입하기', exact: true }).click();
    expect((await recruited).ok()).toBeTruthy();
    await expect(page.getByText('윌리엄 영입을 완료했어요.')).toBeVisible();
    await page.getByRole('button', { name: '보유 위인 1명' }).click();
    await expect(page.getByRole('button', { name: /윌리엄.*Lv.1/ })).toBeVisible();

    const retry = await request.post('/api/great-figures/gf-032/recruit', { headers });
    expect(retry.ok()).toBeTruthy();
    const balance = await database.currency.findUniqueOrThrow({
      where: { userId: account.user.id },
    });
    expect(balance.greatFigurePoints).toBe(0);
    expect(balance.husbandryGreatFigurePoints).toBe(0);
    expect(balance.legacyGreatFigurePoints).toBe(100);
    expect(balance.diamond).toBe(account.currency.diamond);
  } finally {
    await database.user.delete({ where: { id: account.user.id } });
  }
});

test('career spending stays separate and old common points transfer once', async ({
  page,
  request,
  database,
}) => {
  test.setTimeout(90_000);
  const accounts: LoginResponse[] = [];
  const initialBalances: GreatFigurePointBalances = {
    general: 200,
    research: 75,
    construction: 75,
    management: 0,
    exploration: 0,
    husbandry: 0,
    medical: 0,
    security: 0,
    legacy: 0,
  };

  async function read<T>(response: APIResponse): Promise<T> {
    expect(response.ok(), `${response.status()} ${response.url()}`).toBeTruthy();
    return (await response.json()).data;
  }

  async function createPark(nickname: string) {
    const account = await read<LoginResponse>(
      await request.post('/api/auth/toss/login', {
        data: { tossId: `gp-tracks-${Date.now()}-${Math.random()}`, nickname },
      }),
    );
    accounts.push(account);
    const { user, park } = account;
    if (!park) throw new Error('The fixture account has no park');
    const headers = { Authorization: `Bearer ${account.accessToken}` };
    await read(await request.post('/api/parks/me/starter', { headers }));

    // Both routes begin at the same checkpoint. Only the next completed job differs.
    const prior = new Date(Date.now() - 60_000);
    const buildings = [
      { typeId: 'research-dna-lab', positionX: 4, positionY: 6 },
      { typeId: 'production-quarry', positionX: 3, positionY: 12 },
      { typeId: 'operation-security-center', positionX: 14, positionY: 8 },
      ...Array.from({ length: 10 }, (_, positionX) => ({
        typeId: 'decoration-flower-bed',
        positionX,
        positionY: 0,
      })),
    ];
    await database.$transaction([
      database.park.update({ where: { id: park.id }, data: { level: 5 } }),
      database.currency.update({ where: { userId: user.id }, data: { greatFigurePoints: 200 } }),
      database.building.createMany({
        data: buildings.map((building) => ({ parkId: park.id, ...building })),
      }),
      database.parkTechnologyResearch.createMany({
        data: ['exp-clue-comparison', 'gene-common-herbivore', 'gene-analysis'].map(
          (technologyId) => ({
            parkId: park.id,
            technologyId,
            level: 1,
            startedAt: prior,
            completesAt: prior,
          }),
        ),
      }),
      database.resourceInventory.createMany({
        data: ['wood', 'stone'].map((material) => ({ parkId: park.id, material, amount: 100 })),
      }),
    ]);
    const lab = await database.building.findFirstOrThrow({
      where: { parkId: park.id, typeId: 'research-dna-lab' },
    });
    await database.firstSynthesisJob.create({
      data: { parkId: park.id, labId: lab.id, parentIds: [], readyAt: prior, claimedAt: prior },
    });
    return { account, parkId: park.id, headers };
  }

  const wallet = async (headers: Record<string, string>) =>
    (
      await read<GreatFigurePointsResponse>(
        await request.get('/api/great-figures/points', { headers }),
      )
    ).balances;

  async function candidates(headers: Record<string, string>) {
    const { greatFigures } = await read<AvailableGreatFiguresResponse>(
      await request.get('/api/great-figures/available', { headers }),
    );
    return {
      mia: greatFigures.find(({ id }) => id === 'gf-004'),
      javier: greatFigures.find(({ id }) => id === 'gf-014'),
    };
  }

  async function startLumberyard(headers: Record<string, string>) {
    return read<BuildingResponse>(
      await request.post('/api/buildings', {
        headers,
        data: { typeId: 'production-lumberyard', positionX: 3, positionY: 3 },
      }),
    );
  }

  async function completeBuilding(id: string, headers: Record<string, string>) {
    await database.building.update({
      where: { id },
      data: { completesAt: new Date(Date.now() - 1000) },
    });
    await read(await request.post(`/api/buildings/${id}/complete`, { headers }));
  }

  try {
    const research = await createPark('연구 우선 검증');
    const construction = await createPark('건설 우선 검증');
    for (const { headers } of [research, construction]) {
      expect(await wallet(headers)).toEqual(initialBalances);
      expect(await candidates(headers)).toMatchObject({
        mia: { isUnlocked: true, canRecruit: false, pointTrack: 'research' },
        javier: { isUnlocked: true, canRecruit: false, pointTrack: 'construction' },
      });
    }

    await read(
      await request.post('/api/research/ops-entry/start', {
        headers: research.headers,
        data: { level: 1 },
      }),
    );
    const lumberyard = await startLumberyard(construction.headers);
    expect(await wallet(research.headers)).toEqual(initialBalances);
    expect(await wallet(construction.headers)).toEqual(initialBalances);

    // Shorten only the clock on actual jobs started via the public API.
    await database.parkTechnologyResearch.update({
      where: {
        parkId_technologyId_level: { parkId: research.parkId, technologyId: 'ops-entry', level: 1 },
      },
      data: { completesAt: new Date(Date.now() - 1000) },
    });
    await completeBuilding(lumberyard.id, construction.headers);
    // Earned milestones survive removal even if the wallet has not settled since completion.
    await read(
      await request.delete(`/api/buildings/${lumberyard.id}`, { headers: construction.headers }),
    );
    expect(await wallet(research.headers)).toEqual({ ...initialBalances, research: 100 });
    expect(await wallet(construction.headers)).toEqual({ ...initialBalances, construction: 100 });
    const rebuilt = await startLumberyard(construction.headers);
    await completeBuilding(rebuilt.id, construction.headers);
    expect(await wallet(construction.headers)).toEqual({ ...initialBalances, construction: 100 });

    expect(await candidates(research.headers)).toMatchObject({
      mia: { canRecruit: true },
      javier: { canRecruit: false },
    });
    expect(await candidates(construction.headers)).toMatchObject({
      mia: { canRecruit: false },
      javier: { canRecruit: true },
    });
    expect(
      (
        await request.post('/api/great-figures/gf-014/recruit', { headers: research.headers })
      ).status(),
    ).toBe(400);
    expect(
      (
        await request.post('/api/great-figures/gf-004/recruit', { headers: construction.headers })
      ).status(),
    ).toBe(400);

    await authenticateGreatFigurePage(page, research.account);
    await page.goto('/great-figures');
    await page.getByRole('button', { name: /미아.*영입 가능/ }).click();
    const progress = page.getByRole('progressbar', { name: '연구 GP 영입 진행' });
    await expect(progress).toHaveAttribute('value', '100');
    await expect(progress).toHaveAttribute('max', '100');
    const recruited = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/great-figures/gf-004/recruit') &&
        response.request().method() === 'POST',
    );
    await page.getByRole('button', { name: '영입하기', exact: true }).click();
    expect((await recruited).ok()).toBeTruthy();
    await expect(page.getByText('미아 영입을 완료했어요.')).toBeVisible();

    const repeats = await Promise.all(
      [0, 1].map(() =>
        request.post('/api/great-figures/gf-014/recruit', { headers: construction.headers }),
      ),
    );
    expect(repeats.every((response) => response.ok())).toBeTruthy();
    expect(await wallet(research.headers)).toEqual({ ...initialBalances, research: 0 });
    expect(await wallet(construction.headers)).toEqual({ ...initialBalances, construction: 0 });
    const path = '/api/great-figures/points/allocate';
    const headers = research.headers;
    for (const allocations of [{ management: 199 }, { management: 100, research: 100 }]) {
      expect((await request.post(path, { headers, data: { allocations } })).status()).toBe(400);
    }
    const data = { allocations: { exploration: 125, security: 75 } };
    const transfers = await Promise.all([0, 1].map(() => request.post(path, { headers, data })));
    for (const response of transfers) {
      const state = await read<GreatFigurePointsResponse>(response);
      expect(state.legacyAllocationAvailable).toBe(false);
      expect(state.balances).toEqual({
        ...initialBalances,
        general: 0,
        research: 0,
        exploration: 125,
        security: 75,
      });
    }
    expect(await wallet(construction.headers)).toEqual({ ...initialBalances, construction: 0 });
    for (const { account, name } of [
      { account: research.account, name: '미아' },
      { account: construction.account, name: '하비에르' },
    ]) {
      const balance = await database.currency.findUniqueOrThrow({
        where: { userId: account.user.id },
      });
      expect(balance.diamond).toBe(account.currency?.diamond);
      expect(
        await database.transaction.count({
          where: {
            userId: account.user.id,
            type: 'SPEND',
            amount: -100,
            reason: { contains: name },
          },
        }),
      ).toBe(1);
    }
  } finally {
    await database.user.deleteMany({ where: { id: { in: accounts.map(({ user }) => user.id) } } });
  }
});
