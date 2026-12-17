import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { dinosaurArtwork } from '@/game/parkArtwork';
import { aviaryOccupancy, buildingFootprint } from '@/game/logic/placement';
import {
  AVIARY_ID,
  MARINE_AQUARIUM_TYPE_ID,
  AVIARY_STAGES,
  aviaryShape,
  exhibitFacilityPlan,
  exhibitFacilityRequirement,
  applyConstructionResearch,
} from '@dino-park/game-data';
import type { DinosaurResponse, ParkOperationsResponse } from '@dino-park/shared';
import type { BuildingResponse } from '@dino-park/shared';
import { useCompleteBuilding, useUpgradeBuilding } from '@/api';
import { useResources } from '@/api/queries/resources';
import { Button } from '@/components/ui';
import { formatFacilityCountdown } from '@/utils/facilityCountdown';

interface Props {
  dinosaurs?: DinosaurResponse[];
  onExpand?: () => void;
  security?: ParkOperationsResponse['security'];
  building: BuildingResponse;
  onShowResources: () => void;
  onReturnToGrowth?: () => void;
}

export default function SecurityCenterPanel({
  building,
  security,
  dinosaurs = [],
  onExpand,
  onShowResources,
  onReturnToGrowth,
}: Props) {
  const resources = useResources();
  const upgrade = useUpgradeBuilding();
  const complete = useCompleteBuilding();
  const status = building.status.toUpperCase();
  const isWorking = status === 'CONSTRUCTING' || status === 'UPGRADING';
  const completedLevel = status === 'UPGRADING' ? building.level - 1 : building.level;
  const dome = building.typeId === AVIARY_ID;
  const aquarium = building.typeId === MARINE_AQUARIUM_TYPE_ID;
  const title = dome ? '익룡 돔' : aquarium ? '해양관' : '보안센터';
  const stage = dome ? aviaryShape(building.habitatTiles ?? []) : undefined;
  const residents = stage ? aviaryOccupancy(building, dinosaurs) : undefined;
  const targetLevel = building.level + 1;
  const plan = exhibitFacilityPlan(building.typeId, targetLevel);
  const stats = exhibitFacilityPlan(building.typeId, completedLevel);
  const levels = new Map(Object.entries(resources.data?.completedResearch ?? {}));
  const need = exhibitFacilityRequirement(targetLevel);
  const gate = (levels.get('ops-engineering') ?? 0) < need;
  const quote =
    plan &&
    applyConstructionResearch(
      levels,
      plan.gold,
      plan.seconds,
      plan.materials,
      plan.minimumDurationSeconds,
    );
  const remaining = (now: number) =>
    Math.max(0, Math.ceil((Date.parse(building.completesAt ?? '') - now) / 1000));
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!isWorking || !building.completesAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [building.completesAt, isWorking]);

  const remainingSeconds = building.completesAt ? remaining(now) : undefined;
  const stock = resources.data?.inventory ?? [];
  const needsMaterials = Object.entries(quote?.materials ?? {}).some(
    ([material, required]) =>
      (stock.find((item) => item.material === material)?.amount ?? 0) < required,
  );
  const canAfford = !!quote && !!resources.data && resources.data.gold >= quote.gold;
  const error = upgrade.error ?? complete.error;
  return (
    <section
      className="w-full space-y-2 border-t border-slate-200 pt-3 text-sm"
      aria-label={title + ' 강화'}
    >
      {status !== 'CONSTRUCTING' &&
        stats &&
        (stage && residents ? (
          <>
            <p>
              <strong>
                {stage.stage}단계 · 비행 공간 {stage.flightPoints - residents.used}점 남음
              </strong>{' '}
              · {residents.count}/{Math.min(stage.animalLimit, stats.capacity)}마리
            </p>
            {residents.groups.map(({ animal, name, count }) => {
              const portrait = dinosaurArtwork(animal.speciesId, animal.hybrid);
              return (
                <p key={animal.id} className="flex items-center gap-2">
                  {portrait && (
                    <img
                      src={portrait}
                      alt=""
                      width={42}
                      height={36}
                      className="h-9 w-11 rounded-lg object-contain"
                    />
                  )}
                  {name} {count}마리
                </p>
              );
            })}
            {residents.count > 0 && (
              <p>
                최소 {residents.used}점 · 적정 {residents.adequate}점 · 전체 {stage.flightPoints}점
              </p>
            )}
            {residents.adequate > stage.flightPoints && (
              <p>편안하게 지내려면 {residents.adequate - stage.flightPoints}점 더 필요해요.</p>
            )}
            <p>한 마리당 최소 공간은 소형 1 · 중형 2 · 대형 4 · 거대 6점이에요.</p>
            <p>
              {stage.giantLimit
                ? '거대 익룡 ' +
                  residents.giants +
                  '/1마리' +
                  ((levels.get('care-giant') ?? 0) < 3 ? ' · 거대종 사육 Lv.3 필요' : '')
                : '거대 익룡은 5단계부터 전시할 수 있어요.'}
            </p>
            {onExpand && stage.stage < AVIARY_STAGES.length && (
              <Button variant="outline" onClick={onExpand}>
                {stage.stage + 1}단계 증축 · 비행 공간 {AVIARY_STAGES[stage.stage].flightPoints}점
              </Button>
            )}
          </>
        ) : aquarium ? (
          <p>
            수면 {buildingFootprint(building).length}칸 · 관리 한도 {stats.capacity}마리 · 유지비{' '}
            {stats.maintenanceCost}골드/시간
          </p>
        ) : (
          <p>
            위험 수용량 {stats.capacity}점 · 유지비 {stats.maintenanceCost}골드/시간
          </p>
        ))}
      {security && (
        <p>
          파크 전체 위험 {security.used}/{security.capacity}점 · 최고 보안센터 기준
        </p>
      )}
      {status === 'ACTIVE' && plan && quote && (
        <>
          <p>
            {[
              quote.gold.toLocaleString('ko-KR') + '골드',
              ...Object.entries(quote.materials ?? {}).map(
                ([id, n]) =>
                  (({ wood: '목재', stone: '석재', metal: '금속' })[id] ?? id) + ' ' + n + '개',
              ),
              quote.seconds < 3600
                ? Math.floor(quote.seconds / 60) + '분 ' + (quote.seconds % 60) + '초'
                : formatFacilityCountdown(quote.seconds),
            ].join(' · ')}
          </p>
          <p className="text-slate-600">
            완공 시{' '}
            {dome
              ? '관리 한도 ' + plan.capacity + '마리 · 돔 크기는 유지'
              : aquarium
                ? '관리 한도 ' + plan.capacity + '마리 · 수면 면적은 유지'
                : '위험 수용량 ' +
                  plan.capacity +
                  '점 · 위험종 유지비 ' +
                  plan.reductionPercent +
                  '% 절감'}{' '}
            · 유지비 {plan.maintenanceCost}골드/시간
          </p>
          {gate ? (
            <Link to={'/research?technology=ops-engineering&level=' + need}>
              시설 고도화 Lv.{need} 연구하기
            </Link>
          ) : resources.error ? (
            <Button variant="outline" className="min-h-11" onClick={() => void resources.refetch()}>
              자원 정보 다시 확인
            </Button>
          ) : resources.data && needsMaterials ? (
            <Button variant="outline" className="min-h-11" onClick={onShowResources}>
              강화 자재 마련
            </Button>
          ) : (
            <Button
              className="min-h-11"
              disabled={!canAfford}
              isLoading={upgrade.isPending}
              onClick={() => upgrade.mutate({ id: building.id, targetLevel })}
            >
              {title} Lv.{targetLevel} 강화
            </Button>
          )}
          {resources.data && !canAfford && (
            <p className="text-slate-600">강화에 필요한 골드가 부족해요.</p>
          )}
        </>
      )}
      {isWorking && (
        <>
          {remainingSeconds !== undefined && remainingSeconds > 0 && (
            <p>완공까지 {remainingSeconds}초</p>
          )}
          <Button
            variant="outline"
            className="min-h-11"
            disabled={(remainingSeconds ?? 0) > 0}
            isLoading={complete.isPending}
            onClick={() => complete.mutate(building.id)}
          >
            완공 확인
          </Button>
        </>
      )}
      {error && (
        <p role="alert" className="text-red-700">
          {error.message}
        </p>
      )}
      {onReturnToGrowth && (
        <Button
          variant="outline"
          className="inline-flex min-h-11 w-full justify-center"
          onClick={onReturnToGrowth}
        >
          성장 목표로 돌아가기
        </Button>
      )}
    </section>
  );
}
