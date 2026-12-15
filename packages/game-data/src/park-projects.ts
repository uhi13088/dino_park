export const PARK_PROJECT_FIELDS = {
  operations: '기념 개장일',
  care: '두 환경의 공존',
  field: '섬에서 바다까지',
  genetics: '우리 파크의 새 계통',
} as const;
export const PARK_PROJECT_SUPPLIES = [
  { material: 'wood', quality: 0, amount: 12, label: '목재' },
  { material: 'stone', quality: 0, amount: 8, label: '석재' },
  { material: 'metal', quality: 0, amount: 3, label: '금속' },
  { material: 'dna', quality: 2, amount: 4, label: '중급 DNA' },
  { material: 'culture', quality: 2, amount: 2, label: '중급 배양액' },
  { material: 'catalyst', quality: 2, amount: 1, label: '중급 촉매' },
] as const;
export const PARK_PROJECT_THEMES = [
  ['손님이 지나치는 전시', '한산한 전시로 손님을 안내하고 관람객이 어떻게 나뉘는지 살펴보세요.'],
  ['바닷가의 흔적', '해안의 알을 찾아보거나 해양관의 공룡을 돌보세요.'],
  ['같은 부모, 다른 성향', '직접 만든 계통을 공개하거나 새 합성 결과를 받아 보세요.'],
  ['거인의 발자국', '가장 큰 공룡의 여유 공간을 확인하고 편안한 전시를 유지하세요.'],
] as const;
