import { PARK_DINOSAUR_RIDES } from './park-rides.constants';

export const PARK_LEADER_IDS = [
  'alex',
  'mira',
  'leo',
  'ines',
  'sora',
  'nadia',
  'yujin',
  'mateo',
] as const;

export function isParkLeaderId(
  value: string | null | undefined,
): value is (typeof PARK_LEADER_IDS)[number] {
  return PARK_LEADER_IDS.some((id) => id === value);
}

export const PARK_LEADER_BENEFITS = {
  alexCarePercent: 15,
  leoTransferPercent: 8,
  leoTransferMax: 50,
  inesResearchGoldPercent: 5,
  nadiaOrderPercent: 10,
  miraBuildingGoldPercent: 8,
  miraQueueParkLevel: 15,
  leoNaturalEggTimePercent: 10,
  inesGeneticMaterialsPercent: 10,
  soraRedistributionPercent: 20,
  nadiaExtraProductionLots: 1,
  yujinParcelGoldPercent: 10,
} as const;

export function leaderDiscountedAmount(amount: number, percent: number) {
  return Math.ceil((amount * (100 - percent)) / 100);
}

export function scoutPreparationGold(base: number, from?: string, to?: string) {
  if (!from || !to || from === to) return base;
  return Math.max(
    base - PARK_LEADER_BENEFITS.leoTransferMax,
    leaderDiscountedAmount(base, PARK_LEADER_BENEFITS.leoTransferPercent),
  );
}

export const PARK_PARCELS = {
  unlockLevel: 15,
  stripWidth: 4,
  goldPerTile: 250,
  maxSide: 64,
  sides: ['right', 'bottom'],
  firstParcel: { unlockLevel: 3, width: 4, height: 4, gold: 2500 },
} as const;

export const PARK_LEADERS = {
  alex: {
    name: '알렉스',
    role: '사육 리더',
    description: `호환 서식지에 전시한 공룡의 허기 증가와 행복 감소가 ${PARK_LEADER_BENEFITS.alexCarePercent}% 느려져요.`,
  },
  mira: {
    name: '미라',
    role: '시설 리더',
    description: `일반 관람·생산 시설의 공사비가 ${PARK_LEADER_BENEFITS.miraBuildingGoldPercent}% 줄고, Lv.${PARK_LEADER_BENEFITS.miraQueueParkLevel}부터 다음 공사를 예약해요.`,
  },
  leo: {
    name: '레오',
    role: '탐험 리더',
    description: `선택 자연종 알 목표의 첫 파견을 ${PARK_LEADER_BENEFITS.leoNaturalEggTimePercent}% 일찍 마쳐요. Lv.20부터 지역을 바꿀 때 준비비를 8%씩 최대 50골드 절약해요.`,
  },
  ines: {
    name: '이네스',
    role: '연구 리더',
    description: `유전 기술에 들어가는 목재·석재·금속이 ${PARK_LEADER_BENEFITS.inesGeneticMaterialsPercent}% 줄어요. Lv.20부터 유전 연구비도 5% 절약해요.`,
  },
  sora: {
    name: '소라',
    role: '관람 동선 리더',
    description: `두 곳 이상을 전시하면 붐비는 전시의 손님을 연결된 빈 관람 자리로 최대 ${PARK_LEADER_BENEFITS.soraRedistributionPercent}% 안내해요.`,
  },
  nadia: {
    name: '나디아',
    role: '생산 리더',
    description:
      '한 번에 목재·석재·금속을 한 회분 더 보관하고 Lv.20부터 목재·석재 주문비를 10% 절약해요.',
  },
  yujin: {
    name: '유진',
    role: '부지 리더',
    description: `이구아노돈 부화 뒤 Lv.${PARK_PARCELS.firstParcel.unlockLevel}부터 작은 부지 한 곳을 ${PARK_PARCELS.firstParcel.gold.toLocaleString('ko-KR')}골드에 사고, Lv.${PARK_PARCELS.unlockLevel}부터 인접 부지 가격이 ${PARK_LEADER_BENEFITS.yujinParcelGoldPercent}% 줄어요.`,
  },
  mateo: {
    name: '마테오',
    role: '체험 리더',
    description: `공룡 종마다 유료 탑승 체험관을 한 곳씩 짓고, 첫 체험관은 ${PARK_DINOSAUR_RIDES.firstConstructionGold}골드에 열어요.`,
  },
} as const satisfies Record<
  (typeof PARK_LEADER_IDS)[number],
  { name: string; role: string; description: string }
>;
