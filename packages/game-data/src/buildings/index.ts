/**
 * 건물 데이터
 * 수록량은 BUILDING_STATS에서 계산한다. 카탈로그 수록과 실제 구현 범위는 다르다.
 * 실제 기능: TASK.md / 역할·통합 검토: docs/current/buildings.md
 */

import {
  BuildingType,
  BuildingCategory,
  FIRST_HYBRID_HABITAT_ID,
  ICE_CREAM_STALL_ID,
  ICE_CREAM_STALL_UNLOCK_LEVEL,
  PARK_ADMISSION,
  PARK_DINOSAUR_RIDES,
  PARK_HARBOR,
  PARK_LEADER_BENEFITS,
  PARK_RESORT,
  leaderDiscountedAmount,
} from '@dino-park/shared';
import {
  FEED_FACTORY_MAX_LEVEL,
  FEED_FACTORY_CONSTRUCTION,
  FEED_FACTORY_UNLOCK_LEVELS,
  getFeedFactoryUpgrade,
  FEED_FACTORY_TYPE_ID,
  FUEL_DEPOT_TYPE_ID,
  METAL_WORKSHOP_TYPE_ID,
} from '../production';
import {
  GOLD_VAULT_ID,
  MARINE_CARE_RESEARCH_ID,
  RESEARCH_FACILITY_UPGRADES,
  RESEARCH_LAB_ID,
  RESEARCH_STORAGE_ID,
} from '../research/progression';
import {
  AVIARY_ID,
  MARINE_AQUARIUM_TYPE_ID,
  exhibitFacilityPlan,
  SECURITY_CENTER_LEVEL_ONE_STATS,
  SECURITY_CENTER_TYPE_ID,
} from './security-center';
import { MAX_VIEWING_PLATFORM_LEVEL, VIEWING_PLATFORM_BASE_STATS } from './viewing-platform';
import {
  PARK_ENTRANCE_LEVELS,
  getParkEntranceStats,
  getParkEntranceUpgrade,
} from './park-entrance';

export * from './security-center';
export * from './viewing-platform';
export * from './park-entrance';

const initialAviary = exhibitFacilityPlan(AVIARY_ID, 1)!;
const initialAquarium = exhibitFacilityPlan(MARINE_AQUARIUM_TYPE_ID, 1)!;

// Keep the original upgrade scale and refund basis for saves without a construction receipt.
export const ORIGINAL_CONSTRUCTION_GOLD: Readonly<Partial<Record<string, number>>> = {
  [FIRST_HYBRID_HABITAT_ID]: 12000,
  [MARINE_AQUARIUM_TYPE_ID]: 50000,
  [SECURITY_CENTER_TYPE_ID]: 20000,
};

// === 크기별 사이즈 ===
const SIZE = {
  XS: { width: 1, height: 1 },
  S: { width: 1, height: 1 },
  M: { width: 2, height: 2 },
  L: { width: 3, height: 3 },
  XL: { width: 4, height: 4 },
} as const;

const warehouseLevels = RESEARCH_FACILITY_UPGRADES[RESEARCH_STORAGE_ID];
const vaultLevels = RESEARCH_FACILITY_UPGRADES[GOLD_VAULT_ID];
const labLevels = RESEARCH_FACILITY_UPGRADES[RESEARCH_LAB_ID];

// === 공룡 서식지 ===
const DINOSAUR_HABITATS: BuildingType[] = [
  {
    id: 'habitat-grassland',
    name: 'Grassland Habitat',
    nameKo: '초원 서식지',
    category: BuildingCategory.DINOSAUR,
    maxLevel: 25,
    baseStats: {
      capacity: 4,
      revenue: 0,
      maintenanceCost: 50,
      space: 9,
    },
    size: SIZE.L,
    unlockCondition: {
      parkLevel: 1,
      cost: { gold: 5000 },
    },
    description:
      '초식 공룡들이 서식할 수 있는 넓은 초원. 나무 울타리와 먹이통, 작은 연못이 있습니다.',
  },
  {
    id: 'habitat-forest',
    name: 'Forest Habitat',
    nameKo: '숲 서식지',
    category: BuildingCategory.DINOSAUR,
    maxLevel: 25,
    baseStats: {
      capacity: 4,
      revenue: 0,
      maintenanceCost: 60,
      space: 9,
    },
    size: SIZE.L,
    unlockCondition: {
      parkLevel: 5,
      cost: { gold: 8000 },
    },
    description: '울창한 나무가 있는 서식지. 그늘과 은신처를 선호하는 공룡에게 적합합니다.',
  },
  {
    id: 'habitat-carnivore',
    name: 'Carnivore Habitat',
    nameKo: '육식 서식지',
    category: BuildingCategory.DINOSAUR,
    maxLevel: 25,
    baseStats: {
      capacity: 3,
      revenue: 0,
      maintenanceCost: 100,
      space: 9,
    },
    size: SIZE.L,
    constructionTime: 180,
    unlockCondition: {
      parkLevel: 4,
      cost: { gold: 15000, materials: { wood: 30, stone: 30 } },
    },
    description:
      '기본 전기 안전망을 갖춘 육식 공룡 전용 서식지입니다. Lv.5부터 기둥과 안전망 외형이 두꺼워집니다.',
  },
  {
    id: FIRST_HYBRID_HABITAT_ID,
    name: 'Herbivore Hybrid Habitat',
    nameKo: '초식 하이브리드 서식지',
    category: BuildingCategory.DINOSAUR,
    maxLevel: 25,
    baseStats: { capacity: 2, revenue: 0, maintenanceCost: 80, space: 9 },
    size: SIZE.L,
    constructionTime: 180,
    unlockCondition: {
      parkLevel: 5,
      cost: { gold: 6000, materials: { wood: 40, stone: 30 } },
    },
    description: '스테고케라톱스처럼 온순한 하이브리드를 안전하게 전시하는 서식지입니다.',
  },
  {
    id: AVIARY_ID,
    name: 'Pterosaur Dome',
    constructionTime: initialAviary.seconds,
    nameKo: '익룡 돔',
    category: BuildingCategory.DINOSAUR,
    maxLevel: 25,
    baseStats: {
      capacity: initialAviary.capacity,
      revenue: 0,
      maintenanceCost: initialAviary.maintenanceCost,
      space: 16,
    },
    size: SIZE.XL,
    unlockCondition: {
      research: { technologyId: 'care-aerial', level: 1 },
      parkLevel: 15,
      requiresFirstHero: true,
      cost: { gold: initialAviary.gold, materials: initialAviary.materials },
    },
    description: '거대한 유리 돔 구조의 익룡 서식지. 높은 횃대와 비행 공간이 있습니다.',
  },
  {
    id: MARINE_AQUARIUM_TYPE_ID,
    name: 'Marine Aquarium',
    constructionTime: initialAquarium.seconds,
    nameKo: '해양관',
    category: BuildingCategory.DINOSAUR,
    maxLevel: 25,
    baseStats: {
      capacity: initialAquarium.capacity,
      revenue: 0,
      maintenanceCost: initialAquarium.maintenanceCost,
      space: 16,
    },
    size: SIZE.XL,
    unlockCondition: {
      parkLevel: 20,
      research: { technologyId: MARINE_CARE_RESEARCH_ID, level: 1 },
      cost: { gold: initialAquarium.gold },
    },
    description: '거대한 유리 수조가 있는 해양 생물 서식지. 수중 관람 구역이 포함됩니다.',
  },
  {
    id: 'habitat-desert',
    name: 'Desert Habitat',
    nameKo: '사막 서식지',
    category: BuildingCategory.DINOSAUR,
    maxLevel: 25,
    baseStats: {
      capacity: 4,
      revenue: 0,
      maintenanceCost: 70,
      space: 9,
    },
    size: SIZE.L,
    unlockCondition: {
      research: { technologyId: 'care-desert', level: 1 },
      parkLevel: 8,
      cost: { gold: 10000 },
    },
    description: '선인장과 바위가 있는 건조한 사막 환경. 오아시스가 있습니다.',
  },
  {
    id: 'habitat-volcanic',
    name: 'Volcanic Habitat',
    nameKo: '화산 서식지',
    category: BuildingCategory.DINOSAUR,
    maxLevel: 25,
    baseStats: {
      capacity: 3,
      revenue: 0,
      maintenanceCost: 120,
      space: 9,
    },
    size: SIZE.L,
    unlockCondition: {
      research: { technologyId: 'care-volcanic', level: 1 },
      parkLevel: 25,
      cost: { gold: 40000 },
    },
    description: '어두운 화산암과 용암 장식이 있는 특수 서식지. 내열성 울타리가 있습니다.',
  },
  {
    id: 'habitat-glacier',
    name: 'Glacier Habitat',
    nameKo: '빙하 서식지',
    category: BuildingCategory.DINOSAUR,
    maxLevel: 25,
    baseStats: {
      capacity: 4,
      revenue: 0,
      maintenanceCost: 100,
      space: 9,
    },
    size: SIZE.L,
    unlockCondition: {
      research: { technologyId: 'care-glacier', level: 1 },
      parkLevel: 22,
      cost: { gold: 35000 },
    },
    description: '눈과 얼음이 있는 극지방 환경. 온열 쉘터가 포함됩니다.',
  },
];

// === 연구 시설 (6종) ===
const RESEARCH_FACILITIES: BuildingType[] = [
  {
    id: 'research-hatchery',
    name: 'Hatchery',
    nameKo: '부화장',
    category: BuildingCategory.RESEARCH,
    maxLevel: 25,
    baseStats: {
      capacity: 3,
      revenue: 0,
      maintenanceCost: 30,
      space: 4,
    },
    size: SIZE.M,
    constructionTime: 120,
    unlockCondition: {
      parkLevel: 3,
      cost: { gold: 3000, materials: { wood: 20, stone: 10 } },
    },
    description: '공룡 알을 부화시키는 시설. 유리 패널이 있는 돔 구조로 내부가 보입니다.',
  },
  {
    id: RESEARCH_LAB_ID,
    name: 'DNA Lab',
    nameKo: 'DNA 연구소',
    category: BuildingCategory.RESEARCH,
    maxLevel: labLevels.length,
    baseStats: {
      capacity: 1,
      revenue: 0,
      maintenanceCost: labLevels[0].upkeep,
      space: 4,
    },
    size: SIZE.M,
    constructionTime: labLevels[0].durationSeconds,
    unlockCondition: {
      parkLevel: labLevels[0].parkLevel,
      cost: {
        gold: labLevels[0].costs.gold,
        materials: { wood: labLevels[0].costs.wood, stone: labLevels[0].costs.stone },
      },
    },
    description: 'DNA 조합과 유전자 연구를 수행하는 현대적인 연구소. DNA 나선 로고가 있습니다.',
  },
  {
    id: 'research-fossil-lab',
    name: 'Fossil Lab',
    nameKo: '화석 연구소',
    category: BuildingCategory.RESEARCH,
    maxLevel: 25,
    baseStats: {
      capacity: 1,
      revenue: 0,
      maintenanceCost: 40,
      space: 4,
    },
    size: SIZE.M,
    unlockCondition: {
      parkLevel: 5,
      cost: { gold: 10000 },
    },
    description: '화석을 분석하고 복원하는 연구소. 발굴 도구와 화석 전시가 있습니다.',
  },
  {
    id: 'research-genetics-center',
    name: 'Genetics Center',
    nameKo: '유전자 센터',
    category: BuildingCategory.RESEARCH,
    maxLevel: 25,
    baseStats: {
      capacity: 2,
      revenue: 0,
      maintenanceCost: 80,
      space: 9,
    },
    size: SIZE.L,
    unlockCondition: {
      parkLevel: 15,
      cost: { gold: 25000 },
    },
    description: '고급 유전자 연구를 수행하는 대형 시설. 여러 연구 섹션이 있습니다.',
  },
  {
    id: 'research-evolution-lab',
    name: 'Evolution Lab',
    nameKo: '진화 연구소',
    category: BuildingCategory.RESEARCH,
    maxLevel: 25,
    baseStats: {
      capacity: 1,
      revenue: 0,
      maintenanceCost: 70,
      space: 9,
    },
    size: SIZE.L,
    unlockCondition: {
      parkLevel: 20,
      cost: { gold: 30000 },
    },
    description: '진화 연구 전문 시설. 진화 차트와 표본 보관소가 있습니다.',
  },
  {
    id: 'research-behavior-lab',
    name: 'Behavior Lab',
    nameKo: '행동 연구소',
    category: BuildingCategory.RESEARCH,
    maxLevel: 25,
    baseStats: {
      capacity: 1,
      revenue: 0,
      maintenanceCost: 45,
      space: 4,
    },
    size: SIZE.M,
    unlockCondition: {
      parkLevel: 10,
      cost: { gold: 15000 },
    },
    description: '공룡 행동을 관찰하고 연구하는 시설. 일방향 유리창과 모니터링 장비가 있습니다.',
  },
];

// === 관람 시설 (6종) ===
const VISITOR_FACILITIES: BuildingType[] = [
  {
    id: 'visitor-viewing-platform',
    name: 'Viewing Platform',
    nameKo: '관람대',
    category: BuildingCategory.VISITOR,
    maxLevel: MAX_VIEWING_PLATFORM_LEVEL,
    baseCost: 1500,
    constructionTime: 30,
    baseStats: {
      ...VIEWING_PLATFORM_BASE_STATS,
      revenue: 0,
      space: 1,
    },
    size: SIZE.S,
    unlockCondition: {
      parkLevel: 2,
      cost: { gold: 1500 },
    },
    description: '높은 곳에서 서식지를 관람할 수 있는 나무 플랫폼. 안전 난간과 망원경이 있습니다.',
  },
  {
    id: 'visitor-tour-train',
    name: 'Tour Train',
    nameKo: '관람 열차',
    category: BuildingCategory.VISITOR,
    maxLevel: 15,
    baseStats: {
      capacity: 40,
      revenue: 300,
      maintenanceCost: 60,
      space: 4,
    },
    size: SIZE.M,
    unlockCondition: {
      parkLevel: 8,
      cost: { gold: 20000 },
    },
    description: '공원을 돌아다니는 귀여운 열차. 역사 건물과 레일이 포함됩니다.',
  },
  {
    id: 'visitor-safari-jeep',
    name: 'Safari Jeep Station',
    nameKo: '사파리 지프',
    category: BuildingCategory.VISITOR,
    maxLevel: 10,
    baseStats: {
      capacity: 12,
      revenue: 200,
      maintenanceCost: 40,
      space: 1,
    },
    size: SIZE.S,
    unlockCondition: {
      parkLevel: 12,
      cost: { gold: 15000 },
    },
    description: '서식지를 직접 탐험할 수 있는 지프 스테이션. 모험 장비가 있습니다.',
  },
  {
    id: 'visitor-underwater-tunnel',
    name: 'Underwater Tunnel',
    nameKo: '수중 터널',
    category: BuildingCategory.VISITOR,
    maxLevel: 15,
    baseStats: {
      capacity: 50,
      revenue: 500,
      maintenanceCost: 100,
      space: 9,
    },
    size: SIZE.L,
    unlockCondition: {
      parkLevel: 22,
      cost: { gold: 45000 },
    },
    description: '해양관을 통과하는 유리 터널. 물고기가 주변에서 헤엄칩니다.',
  },
  {
    id: 'visitor-skywalk',
    name: 'Skywalk',
    nameKo: '스카이워크',
    category: BuildingCategory.VISITOR,
    maxLevel: 10,
    baseStats: {
      capacity: 30,
      revenue: 250,
      maintenanceCost: 50,
      space: 4,
    },
    size: SIZE.M,
    unlockCondition: {
      parkLevel: 18,
      cost: { gold: 35000 },
    },
    description: '나무 위 높이에서 파크를 관람하는 유리 산책로. 파노라마 뷰가 있습니다.',
  },
  {
    id: 'visitor-photo-zone',
    name: 'Photo Zone',
    nameKo: '포토존',
    category: BuildingCategory.VISITOR,
    maxLevel: 5,
    baseStats: {
      capacity: 10,
      revenue: 50,
      maintenanceCost: 15,
      space: 1,
    },
    size: SIZE.S,
    unlockCondition: {
      parkLevel: 3,
      cost: { gold: 3000 },
    },
    description: '기념 사진을 찍을 수 있는 장식 구역. 공룡 조형물이 있습니다.',
  },
];

// === 편의 시설 (12종) ===
const AMENITY_FACILITIES: BuildingType[] = [
  {
    id: PARK_RESORT.buildingTypeId,
    name: 'Small Crescent Bay Resort',
    nameKo: '소형 리조트',
    category: BuildingCategory.AMENITY,
    maxLevel: 1,
    constructionTime: 600,
    baseStats: { capacity: PARK_RESORT.roomCapacity, revenue: 0, maintenanceCost: 0, space: 16 },
    size: SIZE.XL,
    unlockCondition: {
      parkLevel: PARK_HARBOR.upgrades[3].requiredParkLevel,
      cost: { gold: 6000, materials: { wood: 80, stone: 60 } },
    },
    description:
      '선착장 Lv.3을 완공하면 지을 수 있어요. 정문에서 관람길을 연결해 투숙객을 맞이하세요.',
  },
  {
    id: 'amenity-food-court',
    name: 'Food Court',
    nameKo: '푸드코트',
    category: BuildingCategory.AMENITY,
    maxLevel: 15,
    baseStats: {
      capacity: 50,
      revenue: 400,
      maintenanceCost: 80,
      space: 4,
    },
    size: SIZE.M,
    unlockCondition: {
      parkLevel: 2,
      cost: { gold: 5000 },
    },
    description: '파라솔 테이블과 음식 부스가 있는 야외 식당. 공룡 테마 장식이 있습니다.',
  },
  {
    id: 'amenity-gift-shop',
    name: 'Gift Shop',
    nameKo: '기념품샵',
    category: BuildingCategory.AMENITY,
    maxLevel: 10,
    baseStats: {
      capacity: 15,
      revenue: 300,
      maintenanceCost: 30,
      space: 1,
    },
    size: SIZE.S,
    unlockCondition: {
      parkLevel: 1,
      cost: { gold: 3000 },
    },
    description: '인형과 기념품을 판매하는 작은 상점. 공룡 로고 간판이 있습니다.',
  },
  {
    id: 'amenity-restroom',
    name: 'Restroom',
    nameKo: '화장실',
    category: BuildingCategory.AMENITY,
    maxLevel: 5,
    baseStats: {
      capacity: 10,
      revenue: 0,
      maintenanceCost: 20,
      space: 1,
    },
    size: SIZE.S,
    unlockCondition: {
      parkLevel: 1,
      cost: { gold: 1500 },
    },
    description: '깨끗한 현대식 화장실. 남녀 구분 표시가 있습니다.',
  },
  {
    id: 'amenity-drinking-fountain',
    name: 'Drinking Fountain',
    nameKo: '음수대',
    category: BuildingCategory.AMENITY,
    maxLevel: 3,
    baseStats: {
      capacity: 5,
      revenue: 0,
      maintenanceCost: 5,
      space: 1,
    },
    size: SIZE.XS,
    unlockCondition: {
      parkLevel: 1,
      cost: { gold: 500 },
    },
    description: '공룡 모양의 물 분수대. 돌 받침대가 있습니다.',
  },
  {
    id: 'amenity-bench',
    name: 'Bench',
    nameKo: '벤치',
    category: BuildingCategory.AMENITY,
    maxLevel: 3,
    baseStats: {
      capacity: 3,
      revenue: 0,
      maintenanceCost: 3,
      space: 1,
    },
    size: SIZE.XS,
    unlockCondition: {
      parkLevel: 1,
      cost: { gold: 300 },
    },
    description: '공룡 발자국 장식이 있는 나무 벤치. 편안한 휴식 공간입니다.',
  },
  {
    id: 'amenity-dino-cafe',
    name: 'Dino Cafe',
    nameKo: '디노 카페',
    category: BuildingCategory.AMENITY,
    maxLevel: 15,
    baseStats: {
      capacity: 30,
      revenue: 350,
      maintenanceCost: 60,
      space: 4,
    },
    size: SIZE.M,
    unlockCondition: {
      parkLevel: 5,
      cost: { gold: 8000 },
    },
    description: '야외 좌석이 있는 아늑한 카페. 공룡 테마 컵 로고가 있습니다.',
  },
  {
    id: ICE_CREAM_STALL_ID,
    name: 'Ice Cream Shop',
    nameKo: '아이스크림 가게',
    category: BuildingCategory.AMENITY,
    maxLevel: 10,
    baseStats: {
      capacity: 15,
      revenue: 0,
      maintenanceCost: 25,
      space: 1,
    },
    size: SIZE.S,
    unlockCondition: {
      parkLevel: ICE_CREAM_STALL_UNLOCK_LEVEL,
      cost: { gold: 4000 },
    },
    description: '관람길 옆에서 손님이 잠깐 쉬어요. 옆길에 놓으면 주 관람길이 넓게 열려요.',
  },
  {
    id: 'amenity-dino-restaurant',
    name: 'Dino Restaurant',
    nameKo: '디노 레스토랑',
    category: BuildingCategory.AMENITY,
    maxLevel: 20,
    baseStats: {
      capacity: 60,
      revenue: 600,
      maintenanceCost: 120,
      space: 9,
    },
    size: SIZE.L,
    unlockCondition: {
      parkLevel: 15,
      cost: { gold: 25000 },
    },
    description: '공룡 골격 장식이 있는 고급 레스토랑. 따뜻한 조명이 있습니다.',
  },
  {
    id: 'amenity-first-aid',
    name: 'First Aid Station',
    nameKo: '구급소',
    category: BuildingCategory.AMENITY,
    maxLevel: 10,
    baseStats: {
      capacity: 10,
      revenue: 0,
      maintenanceCost: 40,
      space: 1,
    },
    size: SIZE.S,
    unlockCondition: {
      parkLevel: 5,
      cost: { gold: 5000 },
    },
    description: '적십자 표시가 있는 의료 시설. 응급 장비가 있습니다.',
  },
  {
    id: 'amenity-info-center',
    name: 'Information Center',
    nameKo: '정보센터',
    category: BuildingCategory.AMENITY,
    maxLevel: 10,
    baseStats: {
      capacity: 20,
      revenue: 0,
      maintenanceCost: 30,
      space: 4,
    },
    size: SIZE.M,
    unlockCondition: {
      parkLevel: 2,
      cost: { gold: 4000 },
    },
    description: '큰 안내 표지판과 지도가 있는 방문객 서비스 건물입니다.',
  },
  {
    id: 'amenity-locker',
    name: 'Locker Storage',
    nameKo: '물품보관소',
    category: BuildingCategory.AMENITY,
    maxLevel: 5,
    baseStats: {
      capacity: 30,
      revenue: 50,
      maintenanceCost: 15,
      space: 1,
    },
    size: SIZE.S,
    unlockCondition: {
      parkLevel: 4,
      cost: { gold: 2500 },
    },
    description: '번호가 매겨진 보관함이 있는 시설. 안전한 보관 공간입니다.',
  },
  {
    id: 'amenity-atm',
    name: 'ATM',
    nameKo: 'ATM',
    category: BuildingCategory.AMENITY,
    maxLevel: 3,
    baseStats: {
      capacity: 3,
      revenue: 20,
      maintenanceCost: 10,
      space: 1,
    },
    size: SIZE.XS,
    unlockCondition: {
      parkLevel: 3,
      cost: { gold: 2000 },
    },
    description: '화면과 카드 슬롯이 있는 ATM 키오스크입니다.',
  },
];

// === 생산 시설 ===
const PRODUCTION_FACILITIES: BuildingType[] = [
  {
    id: 'production-lumberyard',
    name: 'Lumberyard',
    nameKo: '벌목장',
    category: BuildingCategory.PRODUCTION,
    maxLevel: 1,
    baseCost: 1500,
    constructionTime: 60,
    baseStats: { capacity: 0, revenue: 0, maintenanceCost: 0, space: 4 },
    size: SIZE.M,
    unlockCondition: { parkLevel: 2, cost: { gold: 1500 } },
    description:
      '골드와 시간을 들여 건설용 목재를 생산합니다. 작업을 시작하고 완료된 목재를 직접 수령하세요.',
  },
  {
    id: 'production-quarry',
    name: 'Quarry',
    nameKo: '채석장',
    category: BuildingCategory.PRODUCTION,
    maxLevel: 1,
    baseCost: 1500,
    constructionTime: 60,
    baseStats: { capacity: 0, revenue: 0, maintenanceCost: 0, space: 4 },
    size: SIZE.M,
    unlockCondition: { parkLevel: 2, cost: { gold: 1500 } },
    description:
      '골드와 시간을 들여 기반 공사용 석재를 생산합니다. 생산 작업이 끝나면 직접 수령하세요.',
  },
  {
    id: FUEL_DEPOT_TYPE_ID,
    name: 'Expedition Fuel Depot',
    nameKo: '탐험 연료 보급소',
    category: BuildingCategory.PRODUCTION,
    maxLevel: 1,
    baseCost: 1000,
    constructionTime: 60,
    baseStats: { capacity: 0, revenue: 0, maintenanceCost: 0, space: 4 },
    size: SIZE.M,
    unlockCondition: { parkLevel: 2, cost: { gold: 1000 } },
    description: '깊은 바다와 장거리 특수 원정에 쓸 연료를 생산합니다.',
  },
  {
    id: METAL_WORKSHOP_TYPE_ID,
    name: 'Steelworks',
    nameKo: '제철소',
    category: BuildingCategory.PRODUCTION,
    maxLevel: 1,
    constructionTime: 180,
    baseStats: { capacity: 0, revenue: 0, maintenanceCost: 0, space: 4 },
    size: SIZE.M,
    unlockCondition: {
      parkLevel: 5,
      requiresFirstHero: true,
      cost: { gold: 4000, materials: { wood: 20, stone: 20 } },
    },
    description: '건설과 연구에 쓸 금속을 자동으로 모읍니다. 쌓인 금속은 눌러서 수확할 수 있어요.',
  },
  {
    id: FEED_FACTORY_TYPE_ID,
    name: 'Feed Factory',
    nameKo: '사료 공장',
    category: BuildingCategory.PRODUCTION,
    maxLevel: FEED_FACTORY_MAX_LEVEL,
    constructionTime: FEED_FACTORY_CONSTRUCTION.seconds,
    baseStats: {
      capacity: 0,
      revenue: 0,
      maintenanceCost: 0,
      space: 4,
    },
    size: SIZE.M,
    unlockCondition: {
      parkLevel: FEED_FACTORY_UNLOCK_LEVELS[0],
      cost: { gold: FEED_FACTORY_CONSTRUCTION.gold },
    },
    description: '공용 사료를 자동 생산해요. 강화하면 더 빨리 만들고 더 많이 보관해요.',
  },
  {
    id: 'production-meat-storage',
    name: 'Meat Storage',
    nameKo: '육류 저장소',
    category: BuildingCategory.PRODUCTION,
    maxLevel: 20,
    baseStats: {
      capacity: 0,
      revenue: 0,
      maintenanceCost: 80,
      space: 4,
    },
    size: SIZE.M,
    unlockCondition: {
      parkLevel: 12,
      cost: { gold: 20000 },
    },
    description: '냉장 장치가 있는 육류 보관 시설. 철제 구조입니다.',
  },
  {
    id: 'production-fish-farm',
    name: 'Fish Farm',
    nameKo: '어류 양식장',
    category: BuildingCategory.PRODUCTION,
    maxLevel: 20,
    baseStats: {
      capacity: 0,
      revenue: 0,
      maintenanceCost: 70,
      space: 4,
    },
    size: SIZE.M,
    unlockCondition: {
      parkLevel: 18,
      cost: { gold: 25000 },
    },
    description: '어류 탱크와 여과 시스템이 있는 양식 시설입니다.',
  },
  {
    id: 'production-power-plant',
    name: 'Power Plant',
    nameKo: '발전소',
    category: BuildingCategory.PRODUCTION,
    maxLevel: 25,
    baseStats: {
      capacity: 0,
      revenue: 0,
      maintenanceCost: 150,
      space: 9,
    },
    size: SIZE.L,
    unlockCondition: {
      parkLevel: 10,
      cost: { gold: 30000 },
    },
    description: '전력선과 발전기가 있는 전기 시설. 노란색 경고 표시가 있습니다.',
  },
  {
    id: 'production-water-reservoir',
    name: 'Water Reservoir',
    nameKo: '저수지',
    category: BuildingCategory.PRODUCTION,
    maxLevel: 20,
    baseStats: {
      capacity: 0,
      revenue: 0,
      maintenanceCost: 60,
      space: 9,
    },
    size: SIZE.L,
    unlockCondition: {
      parkLevel: 8,
      cost: { gold: 18000 },
    },
    description: '대형 물탱크와 펌프장, 배관 네트워크가 있는 시설입니다.',
  },
  {
    id: RESEARCH_STORAGE_ID,
    name: 'Warehouse',
    nameKo: '창고',
    category: BuildingCategory.PRODUCTION,
    maxLevel: warehouseLevels.length,
    baseStats: {
      capacity: 0,
      revenue: 0,
      maintenanceCost: warehouseLevels[0].upkeep,
      space: 4,
    },
    size: SIZE.M,
    constructionTime: warehouseLevels[0].durationSeconds,
    unlockCondition: {
      parkLevel: warehouseLevels[0].parkLevel,
      cost: {
        gold: warehouseLevels[0].costs.gold,
        materials: { wood: warehouseLevels[0].costs.wood, stone: warehouseLevels[0].costs.stone },
      },
    },
    description: '적재대와 상자가 있는 대형 저장 건물입니다.',
  },
];

// === 운영 시설 ===
const OPERATION_FACILITIES: BuildingType[] = [
  {
    id: GOLD_VAULT_ID,
    name: 'Park Vault',
    nameKo: '파크 금고',
    category: BuildingCategory.OPERATION,
    maxLevel: vaultLevels.length,
    baseStats: {
      capacity: 0,
      revenue: 0,
      maintenanceCost: vaultLevels[0].upkeep,
      space: 1,
    },
    size: SIZE.S,
    constructionTime: vaultLevels[0].durationSeconds,
    unlockCondition: {
      parkLevel: vaultLevels[0].parkLevel,
      cost: { gold: vaultLevels[0].costs.gold },
    },
    description: '입장료로 번 골드를 보관합니다. 강화하면 보유 골드 한도가 늘어납니다.',
  },
  {
    id: 'operation-admin-office',
    name: 'Admin Office',
    nameKo: '관리사무소',
    category: BuildingCategory.OPERATION,
    maxLevel: 15,
    baseStats: {
      capacity: 0,
      revenue: 0,
      maintenanceCost: 40,
      space: 4,
    },
    size: SIZE.M,
    unlockCondition: {
      parkLevel: 3,
      cost: { gold: 8000 },
    },
    description: '전문적인 디자인의 사무실 건물. STAFF 표지판이 있습니다.',
  },
  {
    id: SECURITY_CENTER_TYPE_ID,
    name: 'Security Center',
    nameKo: '보안센터',
    category: BuildingCategory.OPERATION,
    maxLevel: 25,
    baseStats: {
      capacity: 0,
      revenue: 0,
      maintenanceCost: SECURITY_CENTER_LEVEL_ONE_STATS.maintenanceCost,
      space: 4,
    },
    size: SIZE.M,
    constructionTime: 180,
    unlockCondition: {
      parkLevel: 4,
      cost: { gold: 8000, materials: { wood: 20, stone: 40 } },
    },
    description: '보안 카메라와 경비실이 있는 모니터링 시설. 경고등이 있습니다.',
  },
  {
    id: 'operation-vet-hospital',
    name: 'Veterinary Hospital',
    nameKo: '동물병원',
    category: BuildingCategory.OPERATION,
    maxLevel: 25,
    baseStats: {
      capacity: 5,
      revenue: 0,
      maintenanceCost: 100,
      space: 4,
    },
    size: SIZE.M,
    unlockCondition: {
      parkLevel: 5,
      cost: { gold: 15000 },
    },
    description: '공룡용 대형 입구와 의료 장비가 있는 의료 시설입니다.',
  },
  {
    id: 'operation-staff-quarters',
    name: 'Staff Quarters',
    nameKo: '직원 숙소',
    category: BuildingCategory.OPERATION,
    maxLevel: 15,
    baseStats: {
      capacity: 0,
      revenue: 0,
      maintenanceCost: 50,
      space: 4,
    },
    size: SIZE.M,
    unlockCondition: {
      parkLevel: 10,
      cost: { gold: 18000 },
    },
    description: '여러 방이 있는 기숙사 건물. 편안한 외관입니다.',
  },
  {
    id: PARK_ADMISSION.entranceTypeId,
    name: 'Entrance Gate',
    nameKo: '입구 게이트',
    category: BuildingCategory.OPERATION,
    maxLevel: PARK_ENTRANCE_LEVELS.length,
    baseStats: {
      ...getParkEntranceStats(1),
      revenue: 0,
      space: 16,
    },
    size: SIZE.XL,
    unlockCondition: {
      parkLevel: 1,
      cost: { gold: 10000 },
    },
    description: 'DINO PARK 문구가 있는 대형 석조 아치. 나무 문과 공룡 해골 장식이 있습니다.',
  },
  {
    id: 'operation-parking-lot',
    name: 'Parking Lot',
    nameKo: '주차장',
    category: BuildingCategory.OPERATION,
    maxLevel: 10,
    baseStats: {
      capacity: 100,
      revenue: 100,
      maintenanceCost: 40,
      space: 9,
    },
    size: SIZE.L,
    unlockCondition: {
      parkLevel: 2,
      cost: { gold: 8000 },
    },
    description: '주차 구역과 입구 부스가 있는 포장 주차장입니다.',
  },
];

// === 장식물 (6종) ===
const DECORATIONS: BuildingType[] = [
  {
    id: 'decoration-dino-statue',
    name: 'Dinosaur Statue',
    nameKo: '공룡 동상',
    category: BuildingCategory.DECORATION,
    maxLevel: 5,
    baseStats: {
      capacity: 0,
      revenue: 50,
      maintenanceCost: 10,
      space: 1,
    },
    size: SIZE.S,
    unlockCondition: {
      parkLevel: 3,
      cost: { gold: 5000 },
    },
    description: '청동 또는 석재 공룡 조각품. 장식 받침대 위에 있습니다.',
  },
  {
    id: 'decoration-fountain',
    name: 'Fountain',
    nameKo: '분수대',
    category: BuildingCategory.DECORATION,
    maxLevel: 10,
    baseStats: {
      capacity: 0,
      revenue: 100,
      maintenanceCost: 20,
      space: 4,
    },
    size: SIZE.M,
    unlockCondition: {
      parkLevel: 8,
      cost: { gold: 15000 },
    },
    description: '공룡 또는 선사시대 테마의 장식용 분수. 물 분사와 원형 풀이 있습니다.',
  },
  {
    id: 'decoration-flower-bed',
    name: 'Flower Bed',
    nameKo: '화단',
    category: BuildingCategory.DECORATION,
    maxLevel: 3,
    baseStats: {
      capacity: 0,
      revenue: 20,
      maintenanceCost: 5,
      space: 1,
    },
    size: SIZE.XS,
    unlockCondition: {
      parkLevel: 1,
      cost: { gold: 500 },
    },
    description: '선사시대 양치류와 다채로운 꽃이 있는 화단. 돌 테두리가 있습니다.',
  },
  {
    id: 'decoration-street-lamp',
    name: 'Street Lamp',
    nameKo: '가로등',
    category: BuildingCategory.DECORATION,
    maxLevel: 3,
    baseStats: {
      capacity: 0,
      revenue: 10,
      maintenanceCost: 3,
      space: 1,
    },
    size: SIZE.XS,
    unlockCondition: {
      parkLevel: 1,
      cost: { gold: 300 },
    },
    description: '공룡 테마 디자인의 장식용 가로등. 따뜻한 빛이 납니다.',
  },
  {
    id: 'decoration-fence',
    name: 'Fence',
    nameKo: '울타리',
    category: BuildingCategory.DECORATION,
    maxLevel: 3,
    baseStats: {
      capacity: 0,
      revenue: 5,
      maintenanceCost: 2,
      space: 1,
    },
    size: SIZE.XS,
    unlockCondition: {
      parkLevel: 1,
      cost: { gold: 200 },
    },
    description: '나무 또는 돌 재질의 장식용 울타리. 경로 경계용입니다.',
  },
  {
    id: 'decoration-path',
    name: 'Path',
    nameKo: '길',
    category: BuildingCategory.DECORATION,
    maxLevel: 5,
    baseStats: {
      capacity: 0,
      revenue: 0,
      maintenanceCost: 1,
      space: 1,
    },
    size: SIZE.XS,
    unlockCondition: {
      parkLevel: 1,
      cost: { gold: 100 },
    },
    description: '돌 또는 나무 산책로 타일. 자연스러운 통합 디자인입니다.',
  },
];

// === 전체 건물 데이터 ===
export const BUILDING_DATA: BuildingType[] = [
  ...DINOSAUR_HABITATS,
  ...RESEARCH_FACILITIES,
  ...VISITOR_FACILITIES,
  ...AMENITY_FACILITIES,
  ...PRODUCTION_FACILITIES,
  ...OPERATION_FACILITIES,
  ...DECORATIONS,
];

// === 헬퍼 함수 ===
export const DINOSAUR_RIDE_BUILDING: BuildingType = {
  id: PARK_DINOSAUR_RIDES.buildingTypeId,
  name: 'Dinosaur Ride Station',
  nameKo: '공룡 체험관',
  category: BuildingCategory.VISITOR,
  maxLevel: 1,
  baseCost: PARK_DINOSAUR_RIDES.constructionGold,
  constructionTime: PARK_DINOSAUR_RIDES.constructionSeconds,
  baseStats: { capacity: 1, revenue: 0, maintenanceCost: 0, space: 4 },
  size: SIZE.M,
  unlockCondition: {
    parkLevel: PARK_DINOSAUR_RIDES.venueLevels[0],
    cost: { gold: PARK_DINOSAUR_RIDES.constructionGold },
  },
  description: '연결된 전시 공룡을 배정해 별도 유료 탑승을 운영합니다.',
};

export function getBuildingById(id: string): BuildingType | undefined {
  if (id === DINOSAUR_RIDE_BUILDING.id) return DINOSAUR_RIDE_BUILDING;
  return BUILDING_DATA.find((b) => b.id === id);
}

export function isMiraBuildingEligible(typeId: string): boolean {
  const category = getBuildingById(typeId)?.category;
  return (
    (category === BuildingCategory.VISITOR || category === BuildingCategory.PRODUCTION) &&
    typeId !== RESEARCH_STORAGE_ID &&
    typeId !== PARK_DINOSAUR_RIDES.buildingTypeId
  );
}

export function calculateMiraBuildingGold(
  typeId: string,
  leaderId: string | null | undefined,
  baseGold: number,
): number {
  return leaderId === 'mira' && isMiraBuildingEligible(typeId)
    ? leaderDiscountedAmount(baseGold, PARK_LEADER_BENEFITS.miraBuildingGoldPercent)
    : baseGold;
}

export function calculateMiraBuildingSeconds(
  typeId: string,
  park: { leaderId?: string | null; level?: number },
  seconds: number,
  minimum = 0,
): number {
  return park.leaderId === 'mira' &&
    (park.level ?? 0) >= PARK_LEADER_BENEFITS.miraDurationLevel &&
    isMiraBuildingEligible(typeId)
    ? Math.max(minimum, leaderDiscountedAmount(seconds, PARK_LEADER_BENEFITS.miraDurationPercent))
    : seconds;
}

export function hasEditableHabitatFence(typeId: string) {
  return (
    getBuildingById(typeId)?.category === BuildingCategory.DINOSAUR &&
    typeId !== 'habitat-pterosaur-dome' &&
    typeId !== 'habitat-marine-aquarium'
  );
}

export function getGenericBuildingUpgradeQuote(typeId: string, targetLevel: number) {
  const feed = typeId === FEED_FACTORY_TYPE_ID && getFeedFactoryUpgrade(targetLevel);
  if (feed) return { gold: feed.gold, seconds: feed.seconds };
  const entrance = typeId === PARK_ADMISSION.entranceTypeId && getParkEntranceUpgrade(targetLevel);
  if (entrance) return { gold: entrance.gold, seconds: entrance.seconds };
  const type = getBuildingById(typeId);
  const originalUpgradeBase = targetLevel > 1 ? ORIGINAL_CONSTRUCTION_GOLD[typeId] : undefined;
  const baseCost = originalUpgradeBase ?? type?.baseCost ?? type?.unlockCondition.cost.gold ?? 1000;
  const baseTime = type?.constructionTime ?? 60;
  return {
    gold: Math.floor(baseCost * Math.pow(1.5, targetLevel - 1)),
    seconds: baseTime * targetLevel,
  };
}

export function getBuildingsByCategory(category: BuildingCategory): BuildingType[] {
  return BUILDING_DATA.filter((b) => b.category === category);
}

export function getBuildingsUnlockedAtLevel(parkLevel: number): BuildingType[] {
  return BUILDING_DATA.filter((b) => b.unlockCondition.parkLevel <= parkLevel);
}

// === 통계 ===
export const BUILDING_STATS = {
  total: BUILDING_DATA.length,
  byCategory: {
    [BuildingCategory.DINOSAUR]: DINOSAUR_HABITATS.length,
    [BuildingCategory.RESEARCH]: RESEARCH_FACILITIES.length,
    [BuildingCategory.VISITOR]: VISITOR_FACILITIES.length,
    [BuildingCategory.AMENITY]: AMENITY_FACILITIES.length,
    [BuildingCategory.PRODUCTION]: PRODUCTION_FACILITIES.length,
    [BuildingCategory.OPERATION]: OPERATION_FACILITIES.length,
    [BuildingCategory.DECORATION]: DECORATIONS.length,
  },
};
