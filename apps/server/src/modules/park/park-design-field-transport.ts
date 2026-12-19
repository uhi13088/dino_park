import { getBuildingById } from '@dino-park/game-data';
import { PARK_SHUTTLE, walkingTime, type FieldReport, type ParkDesign } from '@dino-park/shared';
import { safeConnectedExhibitIds } from '../story/story-scene-gates';
import { getParkOccupancy } from './park-operations.service';
import { admissionSnapshot } from './park-admission.logic';
import { parkPathDistance, readShuttleService } from './park-shuttle.logic';
import { journey, journeyStops } from './design-journey';
import { fieldFunds } from './design-field-budget';
import { policyPlan, type PolicyContext, type PolicyPark } from './policy-types';

export function qualifiedShuttleStops(
  park: PolicyPark,
  s: ReturnType<typeof admissionSnapshot>,
  now: number,
) {
  const safe = safeConnectedExhibitIds(park, s, now);
  const { manual } = policyPlan(park.growthJournal);
  const full =
    s.occupancyCapacity > 0 && getParkOccupancy(park.visitorDepartures, now) >= s.occupancyCapacity;
  const distances = new Map(
    s.shuttle.state.destinations.flatMap((d) =>
      d.distance &&
      d.distance >= PARK_SHUTTLE.minimumDistance &&
      safe.has(d.exhibitId) &&
      !manual?.includes(d.exhibitId)
        ? [[d.exhibitId, d.distance] as const]
        : [],
    ),
  );
  return { distances, safe, full };
}
export async function transportReport(ctx: PolicyContext, d: ParkDesign): Promise<FieldReport> {
  const { park, now } = ctx;
  const funds = await fieldFunds(ctx);
  const s = admissionSnapshot(park, now);
  const { distances, safe, full } = qualifiedShuttleStops(park, s, now);
  const spare = s.shuttle.state.unassignedBusCount;
  const booked = journey(park.shuttleService, now);
  const last = readShuttleService(park.shuttleService).journey;
  const stops = [...safe].flatMap((id) => {
    const b = park.buildings.find((b) => b.id === id),
      path = s.visitorPaths.get(id);
    if (!b || !path?.length) return [];
    const n = parkPathDistance(path);
    const name =
      (getBuildingById(b.typeId)?.nameKo ?? '전시') + ' (' + b.positionX + ', ' + b.positionY + ')';
    const branch = path.find((t) =>
      [...safe].some(
        (k) => k !== id && s.visitorPaths.get(k)?.some((q) => t.x === q.x && t.y === q.y),
      ),
    );
    const detail =
      '도보 ' +
      walkingTime(n, true) +
      '초 · ' +
      (distances.has(id)
        ? '차량 ' + n * PARK_SHUTTLE.secondsPerBusTile + '초 + 대기'
        : '도보 전용') +
      (park.level >= 30 && branch ? ' · 경유 (' + branch.x + ', ' + branch.y + ')' : '');
    return [{ id, name, detail }];
  });
  return {
    funds,
    spare,
    stops,
    zones: d.zones.map((z) => {
      const p = z.program?.kind === 'yujin' ? z.program : undefined;
      const notes: string[] = [];
      const list = journeyStops(park.growthJournal, z.id, full);
      const seen = last?.revision === d.revision && last.zone === z.id;
      const ok =
        !seen &&
        spare > 0 &&
        !booked &&
        s.admittingVisitors &&
        !s.isRecovery &&
        list.length > 0 &&
        list.length <= (park.level >= 50 ? 3 : park.level >= 40 ? 2 : 1) &&
        list.every((id) => distances.has(id));
      if (p)
        for (const id of p.stops) {
          const t = stops.find((t) => t.id === id);
          notes.push(t ? t.name + ' · ' + t.detail : '연결과 공룡 상태를 점검해주세요.');
        }
      if (booked)
        for (const trip of booked.trips.filter((t) => t.end > now)) {
          const secs = Math.ceil(((trip.depart > now ? trip.depart : trip.end) - now) / 1000);
          notes.push(
            (stops.find((s) => s.id === trip.id)?.name ?? '왕복 차량') +
              ' · ' +
              secs +
              '초 뒤 ' +
              (trip.depart > now ? '출발' : '귀환'),
          );
        }
      else if (seen) notes.push('앞선 시간표가 끝났어요. 다음 운행은 시간표를 다시 저장해 주세요.');
      else if (!spare)
        notes.push('대기 차량이 없어 도보만 비교해요. 기존 노선과 지점 차량은 유지해요.');
      else if (!ok && p?.travel === 'shuttle')
        notes.push('정상 영업, 관람길 거리, 직접 관리 대상과 정지 설정을 확인하세요.');
      return {
        id: z.id,
        title: full ? '만석 시간표' : '평시 시간표',
        notes,
        next:
          ok && funds.available >= list.length * PARK_SHUTTLE.goldPerDeparture ? list : undefined,
        marks: (list.length ? list : (p?.stops ?? []))
          .filter((id) => safe.has(id))
          .map((id, i) => ({ id, text: i + 1 + (list.length ? '번 환승' : '번 산책길') })),
      };
    }),
  };
}
