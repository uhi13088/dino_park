import { useEffect, useId, useState, type ReactNode, type Ref } from 'react';
import {
  calculateMiraBuildingGold,
  calculateMiraBuildingSeconds,
  ENTRANCE_RESEARCH,
  FIRST_EXPEDITION,
  getBuildingById,
  getParkEntranceUpgrade,
  resolveDinosaurSpecies,
  MAX_VIEWING_PLATFORM_LEVEL,
} from '@dino-park/game-data';
import {
  PARK_ADMISSION,
  PARK_HARBOR,
  type DinosaurResponse,
  type ParkLeaderId,
  type ParkOperationsResponse,
  type StaffJob,
  type ParkInvestmentAdvice,
  type FirstExpeditionStateResponse,
  type ParkRecoveryResponse,
} from '@dino-park/shared';
import { Button } from '@/components/ui';
import { ParkIcon } from './ParkHud';
import PlatformAdmissionPreview from './PlatformAdmissionPreview';
import StaffAdvice from './StaffAdvice';
import './ParkOperations.css';

const platformType = getBuildingById(PARK_ADMISSION.platformTypeId)!;
const firstGateUpgrade = getParkEntranceUpgrade(2)!;
const admissionFactorLabels = {
  demand: '관람 수요',
  harbor: '선착장 처리량',
  entrance: '입구 처리량',
  exhibit: '전시 구역 수용량',
};
const admissionRate = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 });
const recoveryActionLabels = {
  dinosaur: '공룡 관리',
  exploration: '탐험 기지',
  construction: '시설 보기',
};
const recoveryPurchaseActions = {
  building: 'construction',
  dispatch: 'exploration',
  feed: 'dinosaur',
} as const;

interface Props {
  investment?: ParkInvestmentAdvice;
  platformBudget?: number;
  onInvestment?: (action: ParkInvestmentAdvice) => void;
  platformQuote?: {
    buildingId: string;
    available: boolean;
    targetLevel: number | null;
    cost: { gold: number };
  } | null;
  policies?: ReactNode;
  routine?: ReactNode;
  guideMissions?: ReactNode;
  storyLink?: ReactNode;
  operations: ParkOperationsResponse;
  leaderId?: ParkLeaderId | null;
  dinosaurs: DinosaurResponse[];
  busy: boolean;
  openBusy?: boolean;
  refreshNotice?: ReactNode;
  onClose?: () => void;
  onOpenChange: (isOpen: boolean) => void;
  onPlaceDinosaur: (dinosaur: DinosaurResponse) => void;
  onCareDinosaur: (dinosaur: DinosaurResponse) => void;
  onMoveEntrance: () => void;
  onEditRoads?: () => void;
  onEditFence?: () => void;
  onRecoverEntrance?: () => void;
  onBuildPlatform: () => void;
  onCompletePlatform: (id: string) => void;
  onShowBuildings: () => void;
  firstExpedition?: FirstExpeditionStateResponse;
  onExplore?: () => void;
  onClaimHatch?: (id: string) => void;
  onFirstParcel?: () => void;
  onShowResources?: () => void;
  onVault?: () => void;
  onPurchaseResources?: () => void;
  onShowGrowth?: () => void;
  onShowShuttle?: () => void;
  onShowHarbor?: () => void;
  onShowIceCream?: () => void;
  onShowStaff?: (job?: StaffJob) => void;
  onManageDemand?: () => void;
  onManageEntrance?: () => void;
  onManageExhibits?: () => void;
  onViewPlatformUpgrade?: () => void;
  platformExhibitName?: string;
  growthTrigger?: Ref<HTMLButtonElement>;
  shuttleTrigger?: Ref<HTMLButtonElement>;
  harborTrigger?: Ref<HTMLButtonElement>;
  onFirstHybrid?: () => void;
  firstHybridExhibited?: boolean;
  recovery?: ParkRecoveryResponse;
  recoveryBusy?: boolean;
  onStartRecovery?: () => void;
  onResumeNormal?: () => void;
  onRecoveryAction?: (action: NonNullable<ParkRecoveryResponse['action']>) => void;
}

export default function ParkOperationsPanel({
  investment,
  onInvestment,
  platformBudget,
  platformQuote,
  policies,
  routine,
  guideMissions,
  storyLink,
  operations,
  leaderId,
  dinosaurs,
  busy,
  openBusy = busy,
  refreshNotice,
  onClose,
  onOpenChange,
  onPlaceDinosaur,
  onCareDinosaur,
  onMoveEntrance,
  onEditRoads,
  onEditFence,
  onRecoverEntrance,
  onBuildPlatform,
  onCompletePlatform,
  onShowBuildings,
  firstExpedition,
  onExplore,
  onClaimHatch,
  onFirstParcel,
  onShowResources,
  onVault,
  onPurchaseResources,
  onShowGrowth,
  onShowShuttle,
  onShowHarbor,
  onShowIceCream,
  onShowStaff,
  onManageDemand,
  onManageEntrance,
  onManageExhibits,
  onViewPlatformUpgrade,
  platformExhibitName,
  growthTrigger,
  shuttleTrigger,
  harborTrigger,
  onFirstHybrid,
  firstHybridExhibited,
  recovery,
  recoveryBusy = busy,
  onStartRecovery,
  onResumeNormal,
  onRecoveryAction,
}: Props) {
  const [dismissed, dismiss] = useState('');
  const [now, setNow] = useState(Date.now);
  const recoveryDetailsId = useId();
  const recovering = recovery?.status === 'active';
  const recoveryAvailable = recovery?.status === 'available';
  const recoveryLoan = recovery?.loan;
  const recoveryPurchase = recovering ? recoveryLoan?.actions[0] : undefined;
  const platformLoan = recovering
    ? recoveryLoan?.actions.find(
        ({ kind, id }) => kind === 'building' && id === PARK_ADMISSION.platformTypeId,
      )
    : undefined;
  const nextRecoveryAction =
    (recoveryPurchase && recoveryPurchaseActions[recoveryPurchase.kind]) ??
    recovery?.action ??
    (recovering
      ? dinosaurs.some(({ isRelief }) => !isRelief)
        ? 'dinosaur'
        : 'exploration'
      : null);
  const recoveryAdvice =
    recovery?.status === 'unavailable' && nextRecoveryAction && recovery.reason;
  let recoveryDetail = recovery?.reason;
  if (recovering) {
    recoveryDetail = recovery.canResume
      ? '준비한 일반 전시로 운영을 이어갈 수 있어요.'
      : (recovery.resumeReason ?? '안전한 일반 전시를 준비하면 정상 운영을 재개할 수 있어요.');
  } else if (recoveryAvailable) {
    recoveryDetail = recovery.usesOwnExhibit
      ? '전시 한 곳을 무료로 열고 필요한 복구비를 은행에서 결제해요.'
      : '구호 파라로 무료 관람을 열고 필요한 복구비를 은행에서 결제해요.';
  }
  const platform = operations.viewingPlatform;
  const constructing = platform && platform.status.toUpperCase() !== 'ACTIVE';
  const upgrading = platform?.status.toUpperCase() === 'UPGRADING';
  const hasEntranceLevels = operations.entrance?.level !== undefined;
  const canInspectEntrance =
    hasEntranceLevels && operations.parkLevel >= firstGateUpgrade.parkLevel;
  const admission =
    !recovering && (firstHybridExhibited || canInspectEntrance) ? operations.admission : undefined;
  const bottlenecks = admission?.bottlenecks ?? [];
  const bottleneckActionClass = bottlenecks.length === 1 ? 'park-panel-action--primary' : undefined;
  const platformImpact = admission?.platformImpact;
  const fullVault =
    !recovering && operations.isOpen && operations.goldVault?.admissionPaused
      ? operations.goldVault
      : undefined;
  const [hiddenInvestment, setHiddenInvestment] = useState(false);
  const showInvestment = fullVault && operations.parkLevel >= 20 && !!onInvestment;
  useEffect(() => {
    if (!fullVault) setHiddenInvestment(false);
  }, [fullVault]);
  const deck =
    platformBudget !== undefined &&
    !investment?.protected &&
    onViewPlatformUpgrade &&
    platformQuote?.available &&
    platformImpact?.buildingId === platformQuote.buildingId &&
    platformImpact.toLevel === platformQuote.targetLevel &&
    platformImpact.before &&
    platformImpact.after &&
    platformImpact.before.crowdingPercent > platformImpact.after.crowdingPercent &&
    Math.min(operations.gold, platformBudget) >= platformQuote.cost.gold
      ? {
          title: '관람대 Lv.' + platformImpact.toLevel + ' 강화',
          reason:
            '혼잡도 ' +
            platformImpact.before.crowdingPercent +
            '% → ' +
            platformImpact.after.crowdingPercent +
            '%',
          cost: platformQuote.cost.gold,
          remaining: operations.gold - platformQuote.cost.gold,
        }
      : undefined;
  const offer = deck ?? investment;
  const admissionEstimateLabel = fullVault ? '재개 시 예상 입장' : '예상 입장';
  const occupancy = operations.occupancy;
  const parkIsFull = occupancy && occupancy.capacity > 0 && occupancy.current >= occupancy.capacity;
  const traffic = operations.isOpen && operations.canOpen ? operations.harbor?.traffic : undefined;
  const landed = traffic?.voyages.some(
    (v) => v.processed < v.count && traffic.at >= v.departAt + PARK_HARBOR.landingMs,
  );
  const gateStatus = traffic && (
    <div className="park-operations__traffic" role="group" aria-label="정문 현황">
      <span>
        이동 중 <strong>{admissionRate.format(traffic.approaching)}명</strong>
      </span>
      <span>
        정문 대기 <strong>{admissionRate.format(traffic.waiting)}명</strong>
      </span>
      {occupancy && (
        <span>
          파크 안{' '}
          <strong>
            {admissionRate.format(occupancy.current)} / {admissionRate.format(occupancy.capacity)}명
          </strong>
        </span>
      )}
      {fullVault ? (
        <p>금고가 가득 차 유료 입장을 멈췄어요.</p>
      ) : parkIsFull ? (
        <p>정원이 찼어요. 자리가 나면 차례로 입장해요.</p>
      ) : null}
    </div>
  );
  const visitDuration =
    occupancy &&
    (occupancy.visitSeconds % 60 === 0
      ? `${occupancy.visitSeconds / 60}분`
      : `${occupancy.visitSeconds}초`);
  const parkLimitLabel = occupancy
    ? `파크 안 ${admissionRate.format(occupancy.current)} / ${admissionRate.format(occupancy.capacity)}명`
    : `파크 입장 한도 ${admissionRate.format(operations.capacity)}명/분`;
  const hasOpeningRequirements = !operations.canOpen && operations.openingRequirements.length > 0;
  const hatching = firstExpedition?.stage === 'hatching';
  const demandLimited = bottlenecks.includes('demand');
  const entranceLimited = bottlenecks.includes('entrance');
  const harborLimited = bottlenecks.includes('harbor');
  const exhibitLimited = bottlenecks.includes('exhibit');
  const blockedRoute = !!admission && !operations.canOpen && !admission.exhibitedDinosaurIds.length;
  const manageLimits = !!admission && operations.isOpen && !fullVault && operations.canOpen;
  const careTarget =
    manageLimits && demandLimited
      ? dinosaurs
          .filter(
            ({ id, isInPark, hunger, happiness }) =>
              isInPark &&
              admission.exhibitedDinosaurIds.includes(id) &&
              hunger > 0 &&
              (hunger > 20 || happiness < 80),
          )
          .sort(
            (a, b) =>
              Number(b.hunger > 80) - Number(a.hunger > 80) ||
              a.happiness - b.happiness ||
              b.hunger - a.hunger,
          )[0]
      : undefined;
  const careName = careTarget
    ? careTarget.nickname || resolveDinosaurSpecies(careTarget)?.nameKo || '공룡'
    : undefined;
  const firstGrowth = !!firstHybridExhibited && operations.parkLevel === 5;
  useEffect(() => {
    if (!constructing && !hatching) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [constructing, hatching]);
  const secondsLeft = platform?.completesAt
    ? Math.max(0, Math.ceil((Date.parse(platform.completesAt) - now) / 1000))
    : 0;
  const waiting = dinosaurs.some((dinosaur) => dinosaur.isInPark)
    ? undefined
    : dinosaurs.find((dinosaur) => !dinosaur.isInPark && !dinosaur.isRelief);
  const needsCare = dinosaurs.find(
    (dinosaur) =>
      !dinosaur.isRelief && dinosaur.isInPark && (dinosaur.hunger > 20 || dinosaur.happiness < 80),
  );
  const platformCost = calculateMiraBuildingGold(
    platformType.id,
    leaderId,
    platformType.baseCost ?? platformType.unlockCondition.cost.gold,
  );
  const goldShortage = Math.max(0, platformCost - operations.gold);
  const goal = operations.firstVisitorsGoal;
  const firstPlacement =
    operations.parkLevel === 1 &&
    waiting?.speciesId === 'parasaurolophus' &&
    operations.totalVisitors === 0 &&
    !operations.isOpen;
  const showOpeningRequirements = hasOpeningRequirements && !admission && !firstPlacement;
  let title = '손님을 맞이할 준비를 해요';
  let detail = '입구와 관람길이 준비되면 파크를 개장할 수 있어요.';
  let action: React.ReactNode = null;

  if (!operations.entrance && onRecoverEntrance) {
    title = '입구를 놓을 자리를 비워주세요';
    detail = '입구를 복구하려면 파크 테두리에 빈 공간이 필요해요.';
    action = (
      <Button className="park-operations__primary" disabled={busy} onClick={onRecoverEntrance}>
        입구 다시 찾기 · 무료
      </Button>
    );
  } else if (waiting) {
    title = '첫 공룡의 집을 정해주세요';
    detail = firstPlacement
      ? '파라를 초원 서식지에 놓고 배치를 확정한 뒤 먹이를 주세요.'
      : `${waiting.nickname || '공룡'}를 배치하고 먹이를 주세요.`;
    action = (
      <Button className="park-operations__primary" onClick={() => onPlaceDinosaur(waiting)}>
        공룡 배치하기
      </Button>
    );
  } else if (operations.entrance && !operations.entrance.onBoundary) {
    title = '입구를 파크 테두리에 연결해주세요';
    detail = '기존 시설은 그대로 두고 입구만 무료로 옮길 수 있어요.';
    action = (
      <Button className="park-operations__primary" onClick={onMoveEntrance}>
        입구 옮기기 · 무료
      </Button>
    );
  } else if (operations.roadSuggestion && onEditRoads && !fullVault) {
    const target = dinosaurs.find((d) => d.id === operations.roadSuggestion?.dinosaurId);
    const name = target && (target.nickname || resolveDinosaurSpecies(target)?.nameKo);
    title = name ? name + ' 전시까지 길이 끊겼어요' : '관람길이 끊겼어요';
    detail = '도로 편집에서 추천 길을 미리 보고 저장하면 손님이 갈 수 있어요.';
    action = (
      <Button className="park-operations__primary" disabled={busy} onClick={onEditRoads}>
        끊긴 곳 보기
      </Button>
    );
  } else if (needsCare && !operations.canOpen) {
    title = '공룡을 돌봐주세요';
    detail = '행복하고 배부른 공룡이 손님을 맞이할 준비가 됐는지 확인해요.';
    action = (
      <Button className="park-operations__primary" onClick={() => onCareDinosaur(needsCare)}>
        공룡 돌보기
      </Button>
    );
  } else if (
    platform &&
    firstExpedition &&
    firstExpedition.stage !== 'locked' &&
    firstExpedition.stage !== 'complete'
  ) {
    const first = firstExpedition;
    const exploreButton = (label: string) =>
      onExplore ? (
        <Button className="park-operations__primary" disabled={busy} onClick={onExplore}>
          {label}
        </Button>
      ) : null;
    if (first.stage === 'available') {
      title = '초원에서 두 번째 친구를 찾아요';
      detail = `탐험가를 고용해 파크 뒤 초원에 보내요. 준비비 ${FIRST_EXPEDITION.goldCost}골드`;
      action = exploreButton('첫 탐험가 파견');
    } else if (first.stage === 'reward') {
      title = '탐험가가 돌아왔어요';
      detail = '귀환 보고서에서 이구아노돈 알을 수령해 부화시켜봐요.';
      action = exploreButton('귀환 보고서 보기');
    } else if (first.stage === 'egg') {
      title = '첫 알을 부화시켜봐요';
      detail = `별도 부화장을 사지 않아도 기본 슬롯에서 ${first.egg?.remainingSeconds ?? FIRST_EXPEDITION.hatchSeconds}초 동안 부화할 수 있어요.`;
      action = exploreButton('알 부화하러 가기');
    } else if (first.stage === 'hatching') {
      const remaining = first.egg?.completesAt
        ? Math.max(0, Math.ceil((Date.parse(first.egg.completesAt) - now) / 1000))
        : (first.egg?.remainingSeconds ?? 0);
      title = remaining > 0 ? `이구아노돈 부화 중 · ${remaining}초` : '부화 상태를 확인하고 있어요';
      detail = '기다리는 동안 자원 시설에서 벌목장·채석장을 배치하고 첫 생산을 준비해보세요.';
      action = onShowResources ? (
        <Button className="park-operations__primary" onClick={onShowResources}>
          자원 시설 보기
        </Button>
      ) : (
        exploreButton('부화 상태 보기')
      );
    } else if (first.stage === 'hatch_ready') {
      title = '새 친구가 태어날 준비를 마쳤어요';
      detail = '부화한 이구아노돈을 직접 수령하면 도감에 등록돼요. 파크의 빈 초원에 배치해봐요.';
      action =
        first.egg && onClaimHatch ? (
          <Button
            className="park-operations__primary"
            disabled={busy}
            onClick={() => onClaimHatch(first.egg!.id)}
          >
            이구아노돈 만나기
          </Button>
        ) : (
          exploreButton('이구아노돈 만나러 가기')
        );
    } else if (first.stage === 'placement' && first.dinosaur) {
      title = '이구아노돈을 파크에 배치해요';
      detail =
        '건강하게 태어난 새 친구예요. 추천된 초원 빈칸에 배치하면 손님이 두 종을 관람할 수 있어요.';
      action = (
        <>
          <Button
            className="park-operations__primary"
            onClick={() => onPlaceDinosaur(first.dinosaur!)}
          >
            이구아노돈 배치하기
          </Button>
          {onFirstParcel && (
            <Button className="park-operations__primary" variant="outline" onClick={onFirstParcel}>
              유진의 첫 부지
            </Button>
          )}
        </>
      );
    }
  } else if (platform && constructing) {
    title =
      secondsLeft > 0
        ? `관람대 ${upgrading ? '확장' : '건설'} 중 · ${secondsLeft}초`
        : '관람대 완공을 확인해주세요';
    detail = upgrading
      ? '완공되면 연결된 전시를 더 쾌적하게 볼 수 있어요. 공사 중에도 관람은 계속돼요.'
      : '완공되면 가까운 전시에서 손님들이 편하게 공룡을 볼 수 있어요.';
    action = (
      <Button
        className="park-operations__primary"
        disabled={secondsLeft > 0 || busy}
        onClick={() => onCompletePlatform(platform.id)}
      >
        완공 확인
      </Button>
    );
  } else if (platform && !constructing) {
    if (firstHybridExhibited) {
      title = admission ? '' : '스테고케라톱스 첫 전시를 열었어요';
      detail = '도감에 등록한 영웅을 관람객이 파크에서 만나고 있어요.';
    } else if (firstExpedition?.stage === 'complete') {
      title = firstExpedition.dinosaur
        ? dinosaurs.filter((dinosaur) => dinosaur.isInPark).length >= 2
          ? '두 친구가 파크에 모였어요'
          : '이구아노돈이 파크에 왔어요'
        : '기존 수집 기록을 이어가요';
      detail =
        platform.level >= 2
          ? '관람대 확장도 마쳤어요. 자원 생산과 새로운 연구를 준비할 수 있어요.'
          : '목재·석재로 관람대를 확장하면 연결된 전시를 더 쾌적하게 볼 수 있어요.';
      action = onShowResources ? (
        <Button className="park-operations__primary" onClick={onShowResources}>
          자원 시설 보기
        </Button>
      ) : null;
    } else {
      title = '첫 관람대가 완공됐어요';
      detail = '가까운 전시에서 손님들이 편하게 공룡을 볼 수 있어요.';
      action = (
        <Button variant="ghost" onClick={onShowBuildings}>
          시설 보기
        </Button>
      );
    }
  } else if (goal.rewarded) {
    const covered = platformLoan?.coveredGold ?? 0;
    title = recovering ? '첫 관람대를 지어요' : '입장료로 첫 관람대를 지어요';
    detail =
      covered > 0
        ? `은행 결제 ${covered.toLocaleString('ko-KR')}골드 · 건설 ${calculateMiraBuildingSeconds(platformType.id, { leaderId, level: operations.parkLevel }, platformType.constructionTime ?? 0)}초`
        : goldShortage > 0
          ? recovering
            ? '복구 안내에 나온 작업부터 진행해주세요.'
            : `${platformCost.toLocaleString()}골드 중 ${goldShortage.toLocaleString()}골드를 더 모으면 지을 수 있어요.`
          : `${platformCost.toLocaleString()}골드 · 건설 ${calculateMiraBuildingSeconds(platformType.id, { leaderId, level: operations.parkLevel }, platformType.constructionTime ?? 0)}초 · 가까운 전시의 관람 환경 개선`;
    action = (
      <Button
        className="park-operations__primary"
        disabled={goldShortage > covered || busy}
        onClick={onBuildPlatform}
      >
        관람대 짓기
      </Button>
    );
  } else if (operations.isOpen) {
    title = `첫 손님 맞이 · ${goal.current}/${goal.target}명`;
    if (recovering) {
      detail = `구호 전시를 ${goal.target}명이 관람하면 첫 관람대가 열려요.`;
    } else if (
      !fullVault &&
      operations.visitorsPerMinute > 0 &&
      (traffic || operations.harbor?.openingElapsedSeconds !== undefined) &&
      !occupancy?.current &&
      goal.current === 0
    ) {
      detail = traffic?.waiting
        ? '정문에서 입장 차례를 기다려요. 통과하면 입장료가 들어와요.'
        : landed
          ? '손님이 선착장에서 내려 정문으로 걸어와요.'
          : '첫 손님이 배를 타고 와요. 정문을 통과하면 입장료가 들어와요.';
    } else {
      detail = `${goal.target}명의 유료 입장을 달성하면 경험치 ${PARK_ADMISSION.firstVisitorsXp}점을 받고 관람대가 열려요.`;
    }
  } else if (operations.canOpen) {
    title = '‘파크 개장’을 눌러 손님을 맞이해요';
    detail = `첫 손님 ${goal.current}/${goal.target}명 · 목표를 달성하면 건설 메뉴에서 관람대를 지을 수 있어요.`;
  }

  if (
    !title &&
    admission &&
    operations.isOpen &&
    operations.canOpen &&
    !fullVault &&
    operations.visitorsPerMinute > 0
  ) {
    title =
      traffic && !occupancy?.current
        ? traffic.waiting
          ? '손님이 정문에서 기다려요'
          : '손님이 도착하기를 기다려요'
        : '손님이 관람 중이에요';
    detail = '';
  }
  const optionalHint =
    operations.isOpen &&
    operations.canOpen &&
    !operations.roadSuggestion &&
    !fullVault &&
    !recovering &&
    !!title;
  let admissionReason = '';
  if (admission) {
    if (!operations.isOpen || !operations.canOpen) {
      admissionReason = hasOpeningRequirements
        ? '개장 조건을 먼저 확인해주세요.'
        : '파크를 개장하면 입장 제한 요인을 확인할 수 있어요.';
    } else if (bottlenecks.length) {
      const restriction = fullVault ? '재개 시 입장 제한' : '현재 입장 제한';
      admissionReason = `${restriction} · ${bottlenecks.map((factor) => admissionFactorLabels[factor]).join(' · ')}`;
    } else {
      admissionReason =
        operations.openingRequirements.join(' ') || '입구와 관람 가능한 전시를 연결해주세요.';
    }
  }

  return (
    <section className="park-operations" aria-label="파크 운영">
      <header className="park-operations__heading park-panel-header">
        <div className="park-operations__name">
          <h1>파크 운영</h1>
          <span className={operations.isOpen || recovering ? 'park-operations__open' : ''}>
            {recovering ? '복구 개장 중' : operations.isOpen ? '개장 중' : '휴장 중'}
          </span>
        </div>
        <div className="park-operations__header-controls">
          {!recovering && onShowShuttle && (
            <Button
              ref={shuttleTrigger}
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={onShowShuttle}
            >
              셔틀버스
            </Button>
          )}
          {!recovering && !recoveryAvailable && (
            <Button
              variant={operations.isOpen ? 'outline' : 'primary'}
              className={
                operations.isOpen ? 'park-operations__secondary' : 'park-operations__primary'
              }
              disabled={openBusy || (!operations.isOpen && !operations.canOpen)}
              aria-describedby={hasOpeningRequirements ? 'park-opening-requirements' : undefined}
              onClick={() => onOpenChange(!operations.isOpen)}
            >
              {operations.isOpen ? '파크 휴장' : '파크 개장'}
            </Button>
          )}
          {onClose && (
            <button
              type="button"
              className="park-panel-close"
              aria-label="운영 패널 닫기"
              onClick={onClose}
            >
              <ParkIcon name="close" />
            </button>
          )}
        </div>
      </header>
      <div className="park-panel-body">
        {showInvestment ? (
          <div className="park-operations__vault" role="status">
            <div>
              <strong>금고가 차서 유료 입장이 멈췄어요.</strong>
              {offer && !hiddenInvestment && (
                <>
                  <p>{offer.reason}</p>
                  {offer.remaining !== undefined && (
                    <p>
                      {offer.cost?.toLocaleString('ko-KR')}골드 사용 후{' '}
                      <strong>{offer.remaining.toLocaleString('ko-KR')}골드</strong> 남아요.
                    </p>
                  )}
                </>
              )}
            </div>
            {offer && !hiddenInvestment && (deck || (investment && investment.kind !== 'wait')) && (
              <Button
                size="sm"
                disabled={busy}
                onClick={() =>
                  deck ? onViewPlatformUpgrade?.() : investment && onInvestment(investment)
                }
              >
                {offer.title} 보기
              </Button>
            )}
            {offer && !hiddenInvestment && (
              <button
                type="button"
                aria-label="투자 안내 접기"
                onClick={() => setHiddenInvestment(true)}
              >
                ×
              </button>
            )}
            {offer && hiddenInvestment && (
              <button type="button" onClick={() => setHiddenInvestment(false)}>
                투자 안내
              </button>
            )}
          </div>
        ) : (
          fullVault && (
            <div className="park-operations__vault" role="status">
              <div>
                <p>
                  <strong>금고가 찼어요</strong> · 한도 {fullVault.capacity.toLocaleString()}골드
                </p>
                <p>유료 입장이 멈췄어요. 골드를 쓰거나 금고를 강화하면 다시 손님을 받아요.</p>
              </div>
              {onVault && (
                <Button size="sm" variant="outline" onClick={onVault}>
                  금고 한도 보기
                </Button>
              )}
              {onPurchaseResources && (
                <Button variant="outline" size="sm" onClick={onPurchaseResources} disabled={busy}>
                  기본 자원 구매
                </Button>
              )}
            </div>
          )
        )}
        {!recoveryAvailable &&
          !(recovering && recovery.canResume) &&
          !(optionalHint && dismissed === title) &&
          (title || showOpeningRequirements) && (
            <div className="park-operations__goal">
              <div>
                {title && (
                  <>
                    <h2>{title}</h2>
                    {optionalHint && (
                      <button
                        type="button"
                        className="park-operations__hide"
                        onClick={() => dismiss(title)}
                      >
                        이번 안내 접기
                      </button>
                    )}
                    {detail && (
                      <p
                        id={firstPlacement && !admission ? 'park-opening-requirements' : undefined}
                      >
                        {detail}
                      </p>
                    )}
                  </>
                )}
                {showOpeningRequirements && (
                  <p id="park-opening-requirements" className="park-operations__requirements">
                    {operations.openingRequirements.join(' · ')}
                  </p>
                )}
              </div>
              {action && <div className="park-operations__action">{action}</div>}
            </div>
          )}
        {refreshNotice}
        {!recovering && !recoveryAvailable && storyLink}
        {policies}
        {!recovering && onShowStaff && !!operations.staffTeams?.length && (
          <StaffAdvice
            teams={operations.staffTeams}
            advice={operations.staffAdvice}
            busy={busy}
            onOpen={onShowStaff}
          />
        )}
        {!admission && gateStatus}
        {!recovering && operations.canOpen && routine}
        <dl className="park-operations__numbers">
          <div>
            <dt>입장료</dt>
            <dd>
              {recovering || operations.ticketPrice === 0
                ? '무료 관람'
                : `${operations.ticketPrice.toLocaleString()}골드`}
            </dd>
          </div>
          <div>
            <dt>유료 입장객</dt>
            <dd>{operations.totalVisitors.toLocaleString()}명</dd>
          </div>
          <div>
            <dt>누적 입장료</dt>
            <dd>{operations.totalAdmissionGold.toLocaleString()}골드</dd>
          </div>
        </dl>
        {recovery && (recovering || recoveryAvailable || (recoveryAdvice && !firstPlacement)) && (
          <section
            className="park-operations__goal park-operations__recovery"
            aria-label="복구 개장"
          >
            <div>
              <h2>복구 개장</h2>
              <p id={recoveryDetailsId}>{recoveryDetail}</p>
              {recovering && recoveryLoan && (
                <p>복구 대출 잔액 {recoveryLoan.principal.toLocaleString('ko-KR')}골드</p>
              )}
              {!recovery.canResume &&
                recoveryPurchase?.kind === 'building' &&
                recoveryPurchase.id !== PARK_ADMISSION.platformTypeId &&
                recoveryPurchase.coveredGold > 0 && (
                  <p>
                    {getBuildingById(recoveryPurchase.id)?.nameKo ?? '복구 시설'} 은행 결제{' '}
                    {recoveryPurchase.coveredGold.toLocaleString('ko-KR')}골드
                  </p>
                )}
            </div>
            <div className="park-operations__action">
              {recoveryAvailable && onStartRecovery && (
                <Button
                  className="park-operations__primary"
                  disabled={recoveryBusy}
                  aria-describedby={recoveryDetailsId}
                  onClick={onStartRecovery}
                >
                  {recovery.usesOwnExhibit ? '복구 개장 시작' : '구호 파라 받기'}
                </Button>
              )}
              {recovering && onResumeNormal && (
                <Button
                  className="park-operations__primary"
                  disabled={recoveryBusy || !recovery.canResume}
                  aria-describedby={recoveryDetailsId}
                  onClick={onResumeNormal}
                >
                  일반 운영 재개
                </Button>
              )}
              {!recoveryAvailable &&
                !recovery.canResume &&
                nextRecoveryAction &&
                recoveryPurchase?.id !== PARK_ADMISSION.platformTypeId &&
                onRecoveryAction && (
                  <Button
                    variant="outline"
                    disabled={recoveryBusy}
                    onClick={() => onRecoveryAction(nextRecoveryAction)}
                  >
                    {recoveryActionLabels[nextRecoveryAction]}
                  </Button>
                )}
            </div>
          </section>
        )}
        {!recovering && recoveryLoan && recoveryLoan.principal > 0 && (
          <section className="park-operations__goal" aria-label="복구 대출">
            <div>
              <h2>복구 대출 잔액 {recoveryLoan.principal.toLocaleString('ko-KR')}골드</h2>
              <p>일반 운영 순수익의 {recoveryLoan.repaymentPercent}%로 자동 상환해요.</p>
            </div>
          </section>
        )}
        {onEditFence && (
          <Button variant="outline" size="sm" disabled={busy} onClick={onEditFence}>
            파크 울타리
          </Button>
        )}
        {guideMissions}
        {admission && (
          <section className="park-operations__admission" aria-labelledby="park-admission-title">
            <div className="park-operations__admission-heading">
              <div>
                <h2 id="park-admission-title">입장 진단</h2>
                <p>{admissionReason}</p>
                {hasOpeningRequirements && (
                  <p id="park-opening-requirements" className="park-operations__requirements">
                    {operations.openingRequirements.join(' · ')}
                  </p>
                )}
              </div>
              <div className="park-operations__admission-rates">
                {occupancy && !traffic && (
                  <p className="park-operations__admission-rate">
                    파크 안{' '}
                    <strong>
                      {admissionRate.format(occupancy.current)} /{' '}
                      {admissionRate.format(occupancy.capacity)}명
                    </strong>
                  </p>
                )}
                <p className="park-operations__admission-rate">
                  {admissionEstimateLabel}{' '}
                  <strong>{admissionRate.format(operations.visitorsPerMinute)}명/분</strong>
                </p>
              </div>
            </div>
            {gateStatus}
            {occupancy && (
              <p className="park-operations__visit-duration">
                관람 {visitDuration}
                {!!operations.offlineVisitorsPerMinute &&
                  ` · 비접속 예상 ${admissionRate.format(operations.offlineVisitorsPerMinute)}명/분`}
                {parkIsFull &&
                  !traffic &&
                  operations.isOpen &&
                  !fullVault &&
                  ' · 관람을 마친 손님이 나가면 다음 손님을 받아요.'}
              </p>
            )}
            {admission.exhibits.some((exhibit) => exhibit.guideSeats) && (
              <p className="park-operations__visit-duration">
                소라 · 전시 {admission.exhibits.filter((exhibit) => exhibit.guideSeats).length}곳에
                관람 자리 2석씩 추가
              </p>
            )}
            {!!admission.redirectedVisitors && (
              <p className="park-operations__visit-duration">
                소라가 덜 붐비는 전시로 {admissionRate.format(admission.redirectedVisitors)}명을
                안내했어요.
              </p>
            )}
            <div className="park-operations__admission-detail">
              <dl
                className="park-operations__admission-factors"
                data-harbor={admission.harborPerMinute !== undefined}
              >
                {(
                  [
                    ['demand', operations.demandPerMinute],
                    ['harbor', admission.harborPerMinute],
                    ['entrance', admission.gatePerMinute],
                    ['exhibit', admission.exhibitPerMinute],
                  ] as const
                ).map(([factor, rate]) =>
                  rate === undefined ? null : (
                    <div key={factor} data-limiting={bottlenecks.includes(factor)}>
                      <dt>{admissionFactorLabels[factor]}</dt>
                      <dd>
                        {admissionRate.format(rate)}명/분
                        {factor === 'entrance' && hasEntranceLevels && (
                          <span>정문 Lv.{operations.entrance?.level}</span>
                        )}
                        {factor === 'exhibit' && <span>운영 중 {admission.exhibitCount}곳</span>}
                      </dd>
                    </div>
                  ),
                )}
              </dl>
              {blockedRoute && !operations.roadSuggestion && (
                <div className="park-operations__admission-actions">
                  <div>
                    {operations.entrance?.onBoundary && onEditRoads && (
                      <Button variant="outline" size="sm" disabled={busy} onClick={onEditRoads}>
                        도로 편집
                      </Button>
                    )}
                    {operations.entrance?.onBoundary && !onEditRoads && (
                      <Button variant="outline" size="sm" disabled={busy} onClick={onMoveEntrance}>
                        입구 옮기기 · 무료
                      </Button>
                    )}
                    {onManageExhibits && (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={onManageExhibits}
                      >
                        전시 구역 관리
                      </Button>
                    )}
                  </div>
                </div>
              )}
              {manageLimits && bottlenecks.length > 0 && (
                <div className="park-operations__admission-actions">
                  {bottlenecks.length > 1 && (
                    <p>같은 수치로 제한된 항목은 함께 개선해야 입장이 늘어요.</p>
                  )}
                  {demandLimited && careTarget && (
                    <div>
                      <p>
                        {careName}의 행복도 {careTarget.happiness} · 허기 {careTarget.hunger}
                      </p>
                      <Button
                        variant="outline"
                        size="sm"
                        className={bottleneckActionClass}
                        disabled={busy}
                        onClick={() => onCareDinosaur(careTarget)}
                      >
                        {careName} 돌보기
                      </Button>
                    </div>
                  )}
                  {demandLimited && !careTarget && (
                    <div>
                      <p>매력도가 높거나 종류가 다른 공룡을 전시하면 관람 수요를 높일 수 있어요.</p>
                      {(onManageDemand || onManageExhibits) && (
                        <Button
                          variant="outline"
                          size="sm"
                          className={bottleneckActionClass}
                          disabled={busy}
                          onClick={onManageExhibits ?? onManageDemand}
                        >
                          전시·돌봄 보기
                        </Button>
                      )}
                    </div>
                  )}
                  {entranceLimited && onManageEntrance && (
                    <div>
                      <p>
                        {hasEntranceLevels
                          ? '정문을 강화하면 입구 처리량이 늘어요.'
                          : admission.entranceResearchCompleted
                            ? '입장 수속 연구 효과가 적용 중이에요.'
                            : `입구 처리량을 ${ENTRANCE_RESEARCH.bonusPercent}% 늘리는 연구예요.`}
                      </p>
                      <Button
                        variant="outline"
                        size="sm"
                        className={bottleneckActionClass}
                        disabled={busy}
                        onClick={onManageEntrance}
                      >
                        {hasEntranceLevels || admission.entranceResearchCompleted
                          ? '입구 관리 보기'
                          : '입장 수속 연구 보기'}
                      </Button>
                    </div>
                  )}
                  {harborLimited && onShowHarbor && (
                    <div>
                      <p>선착장을 강화하면 배로 도착할 수 있는 인원이 늘어요.</p>
                      <Button
                        variant="outline"
                        size="sm"
                        className={bottleneckActionClass}
                        disabled={busy}
                        onClick={onShowHarbor}
                      >
                        선착장 강화 보기
                      </Button>
                    </div>
                  )}
                  {exhibitLimited && onManageExhibits && (
                    <div>
                      <p>관람길이 닿는 서식지에 공룡을 전시하면 파크 정원이 늘어요.</p>
                      <Button
                        variant="outline"
                        size="sm"
                        className={bottleneckActionClass}
                        disabled={busy}
                        onClick={onManageExhibits}
                      >
                        전시 구역 관리
                      </Button>
                    </div>
                  )}
                </div>
              )}
              {platformImpact ? (
                <div className="park-operations__platform-impact">
                  <div>
                    <h3>
                      관람대 Lv.{platformImpact.fromLevel} → Lv.{platformImpact.toLevel}
                    </h3>
                    <PlatformAdmissionPreview
                      impact={platformImpact}
                      exhibitName={platformExhibitName}
                      isParkOpen={operations.isOpen}
                      admissionPaused={!!fullVault}
                    />
                  </div>
                  {onViewPlatformUpgrade && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={onViewPlatformUpgrade}
                    >
                      {upgrading ? '관람대 완공 보기' : '관람대 강화 보기'}
                    </Button>
                  )}
                </div>
              ) : (
                platform &&
                !constructing &&
                platform.level >= MAX_VIEWING_PLATFORM_LEVEL && (
                  <p className="park-operations__platform-limit">
                    관람대는 현재 최고 단계인 Lv.{platform.level}에 도달했어요.
                  </p>
                )
              )}
            </div>
          </section>
        )}
        <div className="park-operations__shortcuts">
          {!recovering && onShowIceCream && (
            <Button variant="outline" size="sm" disabled={busy} onClick={onShowIceCream}>
              아이스크림 가게
            </Button>
          )}
          {!recovering && onShowHarbor && (
            <Button
              ref={harborTrigger}
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={onShowHarbor}
            >
              선착장
            </Button>
          )}
          {admission && !blockedRoute && !(manageLimits && exhibitLimited) && onManageExhibits && (
            <Button variant="outline" size="sm" disabled={busy} onClick={onManageExhibits}>
              전시 구역 관리
            </Button>
          )}
          {firstHybridExhibited && onShowGrowth && (
            <Button
              ref={growthTrigger}
              variant={firstGrowth ? 'primary' : 'outline'}
              size="sm"
              className={firstGrowth ? 'park-operations__primary' : 'park-operations__growth'}
              aria-describedby={firstGrowth ? 'park-first-growth-benefit' : undefined}
              onClick={onShowGrowth}
            >
              {firstGrowth ? 'Lv.6 성장 목표 보기' : '성장 목표'}
            </Button>
          )}
          {firstExpedition?.stage === 'complete' && onFirstHybrid && (
            <Button
              variant="ghost"
              size="sm"
              className="park-operations__secondary"
              onClick={onFirstHybrid}
            >
              {firstHybridExhibited ? '반복 합성 준비' : '첫 스테고케라톱스 준비'}
            </Button>
          )}
        </div>
        {firstGrowth && onShowGrowth && (
          <p className="park-operations__capacity" id="park-first-growth-benefit">
            입장 수속을 익히고 Lv.6에서 전시 확장과 재료 원정 중 먼저 할 일을 골라요.
          </p>
        )}
        <p className="park-operations__capacity">
          {!admission && !(traffic && occupancy) && `${parkLimitLabel} · `}
          {!admission &&
            `${admissionEstimateLabel} ${admissionRate.format(operations.visitorsPerMinute)}명/분 · `}
          {recovering
            ? '복구 기간 유지비 지원'
            : `유지비 ${operations.hourlyMaintenance.toLocaleString()}골드/시간`}
          {!recovering &&
            !!operations.staffHourlyGold &&
            ` · 급여 ${operations.staffHourlyGold.toLocaleString('ko-KR')}골드 포함`}
        </p>
      </div>
    </section>
  );
}
