import type { DesignState, DesignCommand } from '@dino-park/shared';
import { api } from '@/api/client';

export const getParkDesign = () => api.get<DesignState>('/park/design');
export const updateParkDesign = (revision: number, command: DesignCommand) =>
  api.put<DesignState>('/park/design', { revision, ...command });
export const perks = [
  '내 파크에 구역 만들기',
  '공룡 소개판',
  '두 가지 배치안',
  '미래 전시 부지 표시',
  '관람길 답사',
  '정문에 오늘의 전시 걸기',
  '이어 보는 두 전시',
  '멀리서 볼 자리',
  '야외 연구 노트',
  '전시 교대 미리보기',
  '두 구역 따로 운영하기',
  '공사 세 건 견적',
  '풍경 복사',
  '계보 전시',
  '쉬어 가는 길',
  '두 구역 공동 일정',
  '알을 찾은 곳',
  '위인 배정과 공사 일정',
  '길고 짧은 관람길',
  '관람 전후 비교',
  '리더의 두 번째 운영안',
  '축제 거리',
  '구역 설계도',
  '붐비는 날 예행연습',
  '우리 파크 사진첩',
  '내 운영안 세 벌',
];
export function perkPurpose(level: number) {
  if (level % 5 === 0) return '운영';
  if ([26, 31, 33, 38, 41, 46, 49].includes(level)) return '전시·기록';
  return '점검';
}

export const symbols: Record<string, string> = { leaf: '잎', sun: '해', wave: '물결', peak: '산' };
export const leaderPlaces: Record<string, string> = {
  alex: '무리 돌봄소',
  mira: '모형 공방',
  leo: '현장 탐사본부',
  ines: '형질 연구동',
  sora: '관람 기획실',
  nadia: '자재 가공소',
  yujin: '교통 설계소',
  mateo: '공룡 체험관',
};
