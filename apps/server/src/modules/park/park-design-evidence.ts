import {
  getBuildingById,
  getDinosaurById,
  SCOUT_REGIONS,
  resolveDinosaurSpecies,
  readExperimentalHybridIdentity,
  getSynthesisRecipe,
} from '@dino-park/game-data';
import type {
  DesignCount,
  DesignPicture,
  DesignRecord,
  ScoutReward,
  ParkDesign,
} from '@dino-park/shared';
import type { PolicyContext } from './policy-types';
import { readBranch } from './park-branch-state';
import { readTraffic, tourZoneKey } from './policy-traffic-ledger';
import { homes } from './policy-care-housing';
import { warning } from './policy-care-feed';
import { activeAt, admissionSnapshot } from './park-admission.logic';
import { canSeeResident, worldEnrichment, tileId } from './park-habitat-enrichment.logic';

export function countTours(saved: unknown, after: number, ids?: string[]) {
  const counts: Record<string, DesignCount> = {};
  const key = ids && tourZoneKey(ids);
  for (const [site, ledger] of [
    ['본점', saved],
    ['지점', readBranch(saved)],
  ] as const) {
    if (!ledger && site === '지점') continue;
    const traffic = readTraffic(ledger);
    const zone = key ? traffic.tourZones[key] : undefined;
    for (const [mode, history, samples] of [
      ['접속', traffic.tourOnline, zone?.online],
      ['비접속', traffic.tourOffline, zone?.offline],
    ] as const) {
      const c: DesignCount = { n: 0, miss: 0, first: 0, served: 0, seen: 0 };
      const add = (at: number, seconds: number, seen: number) => {
        // Exclude in-flight tickets that started before the comparison.
        if (at < after) return;
        c.n++;
        c.seen += seen;
        if (seconds < 0) c.miss++;
        else {
          c.served++;
          c.first += seconds;
        }
      };
      if (samples) {
        for (const [at, seconds, seen] of samples) add(at, seconds, seen);
      } else {
        // Existing games and newly drawn zones still have the site sample.
        for (const [at, home, seconds, seen] of history)
          if (!ids || ids.includes(home)) add(at, seconds, seen);
      }
      counts[site + ' · ' + mode] = c;
    }
  }
  return counts;
}

const day = (date: Date) => date.toISOString().slice(0, 10);
const spotById = new Map(
  SCOUT_REGIONS.flatMap((r) =>
    r.spots.map((s) => [s.id, { region: r.name, spot: s.name }] as const),
  ),
);
export async function designEvidence(ctx: PolicyContext) {
  const { park, tx, now } = ctx;
  const buildings = park.buildings.map((b) => ({
    id: b.id,
    typeId: b.typeId,
    name: getBuildingById(b.typeId)?.nameKo ?? b.typeId,
    x: b.positionX,
    y: b.positionY,
  }));
  const claims = await tx.scoutAssignment.findMany({
    where: { scout: { parkId: park.id }, claimedAt: { not: null } },
    select: { id: true, spotId: true, reward: true, claimedAt: true },
    orderBy: [{ claimedAt: 'asc' }, { id: 'asc' }],
  });
  const reports: DesignRecord[] = [];
  const speciesSites = new Map<string, Set<string>>();
  for (const claim of claims) {
    const site = spotById.get(claim.spotId);
    if (!site || !claim.claimedAt) continue;
    const reward = claim.reward as ScoutReward;
    const species = reward?.type === 'egg' ? reward.speciesId : undefined;
    if (species) {
      if (!speciesSites.has(species)) speciesSites.set(species, new Set());
      speciesSites.get(species)!.add(site.region);
    }
    reports.push({
      id: 'r_' + claim.id,
      name:
        site.spot +
        ' · ' +
        (species ? (getDinosaurById(species)?.nameKo ?? species) + ' 알' : '조사 기록'),
      detail: day(claim.claimedAt) + ' · ' + site.region,
      region: site.region,
      species,
    });
  }
  const groups = homes(ctx);
  const housing = new Map(groups.flatMap((g) => g.residents.map((d) => [d.id, g.b.id] as const)));
  const animals: DesignRecord[] = park.dinosaurs
    .filter((d) => !d.isRelief)
    .map((d) => {
      const home = housing.get(d.id);
      const name = resolveDinosaurSpecies(d)?.nameKo ?? d.speciesId;
      const sites = speciesSites.get(d.speciesId);
      const parents =
        readExperimentalHybridIdentity(d.hybridSpecies)?.parentSpeciesIds ??
        getSynthesisRecipe(d.speciesId)?.parentSpeciesIds;
      return {
        id: d.id,
        name: d.nickname ? d.nickname + ' · ' + name : name,
        home,
        species: d.speciesId,
        parents: parents ? [...parents] : undefined,
        detail:
          day(d.createdAt) +
          ' 입수 · Lv.' +
          d.level +
          (sites
            ? ' · 같은 종 알 회수 ' + [...sites].join(' / ')
            : parents
              ? ' · 부모 종 ' + parents.map((s) => getDinosaurById(s)?.nameKo ?? s).join(' + ')
              : ' · 직접 사육'),
      };
    });
  const faces: DesignRecord[] = [];
  const branch = readBranch(park.harborService);
  for (const snap of [
    admissionSnapshot(park, now),
    ...(branch ? [admissionSnapshot(park, now, undefined, branch)] : []),
  ]) {
    for (const [id, fronts] of snap.viewingFrontages) {
      const b = park.buildings.find((b) => b.id === id);
      if (!b) continue;
      const group = groups.find((g) => g.b.id === id);
      if (!group) continue;
      const herd = group.residents;
      const care =
        group.current?.status === 'blocked' ||
        group.current?.occupants.some((o) => warning(o, snap.enrichment.get(id)?.stress));
      const blocks = new Set(
        worldEnrichment(b)
          .filter((p) => p.kind !== 'pond')
          .map(tileId),
      );
      for (const { tile } of fronts) {
        const visible = herd.filter((d) =>
          canSeeResident(tile, { x: d.positionX, y: d.positionY }, blocks),
        );
        if (!visible.length) continue;
        const distance = Math.min(
          ...visible.map((d) => Math.hypot(tile.x - d.positionX, tile.y - d.positionY)),
        );
        faces.push({
          id: 'f_' + id + '_' + tileId(tile),
          home: id,
          warning: care,
          name: tileId(tile) + ' · ' + visible.length + '마리 보임',
          detail:
            '가까운 개체까지 ' +
            distance.toFixed(1) +
            '칸 · ' +
            visible
              .map(
                (d) =>
                  (d.nickname || resolveDinosaurSpecies(d)?.nameKo || d.speciesId) +
                  ' 급식 ' +
                  Math.max(0, Math.floor((now - d.lastFedAt.getTime()) / 60000)) +
                  '분 전',
              )
              .join(' / '),
        });
      }
    }
  }
  const waiting = await tx.hatchingQueue.findMany({
    where: { userId: park.userId, completed: false, speciesId: { not: null } },
    select: { id: true, speciesId: true },
  });
  const eggs = waiting.map((e) => ({
    id: 'e_' + e.id,
    name: (getDinosaurById(e.speciesId!)?.nameKo ?? e.speciesId) + ' 알',
    detail: '부화 대기',
    species: e.speciesId!,
  }));
  // Preserve first evidence for each species/site, recent reports and anything pinned in a saved programme.
  const saved = (park.growthJournal as { design?: ParkDesign } | null)?.design;
  const keep = new Set(
    [saved, ...(saved?.presets ?? []).map((p) => p.layout)].flatMap((d) => [
      ...(d?.origins ?? []),
      ...(d?.notes ?? []),
      ...(d?.zones.flatMap((z) => z.future?.report ?? []) ?? []),
    ]),
  );
  const found = new Set<string>();
  const selected = reports.filter((r, i) => {
    const key = r.species + '-' + r.region;
    const first = !!r.species && !found.has(key);
    found.add(key);
    return first || keep.has(r.id) || i >= reports.length - 60;
  });
  const records: DesignRecord[] = [...animals, ...eggs, ...selected.reverse(), ...faces];
  const picture = (design: ParkDesign): DesignPicture => ({
    at: now,
    buildings: buildings.filter((b) => activeAt(park.buildings.find((x) => x.id === b.id)!, now)),
    stars: design.zones.flatMap((z) => animals.find((a) => a.id === z.sign)?.name ?? []),
    births: [...park.dinosaurCollections]
      .sort((a, b) => a.firstCollectedAt.getTime() - b.firstCollectedAt.getTime())
      .slice(0, 3)
      .map(
        (c) =>
          (getDinosaurById(c.speciesId)?.nameKo ??
            animals.find((a) => a.species === c.speciesId)?.name ??
            '신종') +
          ' · ' +
          day(c.firstCollectedAt),
      ),
  });
  return { records, buildings, picture };
}
export function relation(records: DesignRecord[], ids: string[]) {
  const members = ids.map((id) => records.find((r) => r.id === id));
  if (!members.length || members.some((a) => !a?.home || !a.species)) return;
  if (members.length === 1) return '성장 기록';
  if (
    members.some(
      (a) => a?.parents && members.every((b) => b === a || a.parents?.includes(b!.species!)),
    )
  )
    return '부모 종과 자손';
  const sites = members.map((a) =>
    records.filter((r) => r.region && r.species === a!.species).map((r) => r.region),
  );
  if (
    new Set(members.map((a) => a!.species)).size > 1 &&
    sites[0].some((s) => sites.every((ss) => ss.includes(s)))
  )
    return '같은 지역에서 알을 회수한 종';
  return;
}
