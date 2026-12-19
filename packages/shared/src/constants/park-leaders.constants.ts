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
  leoSurveyTimePercent: 10,
  inesResearchGoldPercent: 5,
  nadiaOrderPercent: 10,
  miraBuildingGoldPercent: 8,
  miraQueueParkLevel: 15,
  miraDurationLevel: 20,
  miraDurationPercent: 10,
  miraChainLevel: 35,
  nadiaDurationLevel: 20,
  nadiaMetalLevel: 35,
  nadiaDurationPercent: 10,
  inesSynthesisGoldPercent: 3,
  inesLegendaryGoldPercent: 2,
  inesHatchTimePercent: 10,
  inesGeneticMaterialsPercent: 10,
  soraRedistributionPercent: 25,
  nadiaExtraProductionLots: 1,
  yujinParcelGoldPercent: 10,
} as const;

export function leaderDiscountedAmount(amount: number, percent: number) {
  return Math.ceil((amount * (100 - percent)) / 100);
}

export function scoutPreparationGold(base: number, from?: string, to?: string) {
  if (!from || !to || from === to) return base;
  return leaderDiscountedAmount(base, PARK_LEADER_BENEFITS.leoTransferPercent);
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
    role: '공룡 사육사',
    background:
      '구조 센터에서 겁이 많은 새끼들을 돌봤어요. 매일 곁에서 기다리면 어느 날 먼저 손에 코를 비비죠.',
    description:
      '알맞은 서식지에서 허기 증가와 행복 감소가 15% 느려져요. Lv.10부터 사육사 비용도 10% 아껴요.',
  },
  mira: {
    name: '미라',
    role: '건축가',
    background:
      '첫 공사로 폭풍에 무너진 다리를 다시 놓았어요. 그때부터 낡은 건물에 가면 쓸 만한 들보부터 찾아요.',
    description:
      '관람·생산 시설과 쉼터 비용을 8% 아껴요. Lv.15부터 공사를 예약하고 Lv.20부터 공사 시간도 10% 줄여요.',
  },
  leo: {
    name: '레오',
    role: '탐험가',
    background:
      '첫 탐험에선 큰 발자국만 쫓다가 둥지를 지나쳤죠. 이젠 풀잎 하나가 꺾인 방향까지 살펴봐요.',
    description:
      '모든 파견 시간이 10% 줄어요. Lv.20부터 같은 탐험가가 지역을 옮기면 준비비도 8% 아껴요.',
  },
  ines: {
    name: '이네스',
    role: '유전학자',
    background:
      '연구실 동료들은 제 노트를 ‘실패 도감’이라 불러요. 첫 부화의 실마리도 그 안에서 찾았답니다.',
    description: '자연종 부화 시간을 10% 줄여요. 유전 연구비 5%와 자재 10%, 합성비 2~3%를 아껴요.',
  },
  sora: {
    name: '소라',
    role: '파크 운영 총괄',
    background:
      '항구 축제를 맡았을 땐 매일 유모차를 밀고 행사장을 돌았어요. 어디서 길이 막힐지 금세 알 수 있거든요.',
    description:
      '운영 정책을 한 장 더 써요. 첫 전시 관람석을 두 자리 늘리고 붐비는 전시 손님의 최대 25%를 다른 전시의 빈자리로 안내해요.',
  },
  nadia: {
    name: '나디아',
    role: '생산 관리자',
    background:
      '보급선이 끊긴 겨울에도 제철소 불을 지켰죠. 제 창고엔 늘 한 번 더 쓸 몫이 남아 있어요.',
    description:
      '목재·석재 주문비를 10% 아끼고 한 회분 더 주문해요. 금속 보관량이 늘고 성장하면 자재 생산도 빨라져요.',
  },
  yujin: {
    name: '유진',
    role: '도시계획가',
    background:
      '섬마을을 설계할 때 아이들이 낸 샛길부터 지도에 그렸어요. 사람들이 어디로 다니고 싶은지 그 길이 알려 주죠.',
    description:
      '이구아노돈을 맞으면 Lv.3부터 작은 첫 부지가 무료예요. 먼 전시까지 걷는 시간과 부지·지점 도로 비용을 줄여요.',
  },
  mateo: {
    name: '마테오',
    role: '체험 기획자',
    background:
      '제 첫 제자는 말에 올라타기까지 사흘이 걸렸어요. 지금은 그 친구가 제 승마장을 맡고 있답니다!',
    description:
      'Lv.3부터 파라와 함께 유료 체험관을 열어요. 적합한 자연종과 하이브리드도 탑승 훈련을 할 수 있어요.',
  },
} as const satisfies Record<
  (typeof PARK_LEADER_IDS)[number],
  { name: string; role: string; background: string; description: string }
>;
