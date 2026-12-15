import { type GreatFigureCareerTrack, GREAT_FIGURE_NEW_POINT_TRACKS } from '@dino-park/shared';

export const pointCareers = ['research', 'construction', ...GREAT_FIGURE_NEW_POINT_TRACKS] as const;

export const careerDetails: Record<
  GreatFigureCareerTrack,
  { label: string; description: string; href: string; action: string }
> = {
  research: {
    label: '과학자',
    description: '기술 연구를 완료하면 그 단계에 요구되는 연구소 레벨을 기준으로 점수를 얻어요.',
    href: '/research',
    action: '기술 연구 보기',
  },
  construction: {
    label: '건축가·기술자',
    description: '시설 유형별 첫 완공과 그 유형의 새 강화 단계 완공으로 점수를 얻어요.',
    href: '/park?panel=build',
    action: '건설 메뉴 보기',
  },
  management: {
    label: '경영인',
    description:
      '유료 입장객을 맞이하고 운영 중인 테마 전시에 첫 유료 관람객을 들이면 점수를 얻어요.',
    href: '/park?panel=operations',
    action: '파크 운영 보기',
  },
  exploration: {
    label: '탐험가',
    description: '파견 보고서를 수령하면 조사 시간과 장소의 첫 조사 여부에 따라 점수를 얻어요.',
    href: '/exploration',
    action: '탐험가 파견 보기',
  },
  husbandry: {
    label: '조련·사육',
    description: '공룡 종마다 처음으로 상태가 좋아지는 급식과 교감을 하면 점수를 얻어요.',
    href: '/park?panel=dinosaurs',
    action: '내 공룡 보기',
  },
  medical: {
    label: '의료진',
    description: '공룡 종마다 목표 스트레스가 0인 첫 배치를 완료하면 점수를 얻어요.',
    href: '/park?panel=dinosaurs',
    action: '내 공룡 보기',
  },
  security: {
    label: '보안·경비',
    description: '안전 점검을 마치고 위험 공룡을 안전하게 전시해 유료 관람을 받으면 점수를 얻어요.',
    href: '/park?panel=build',
    action: '시설·보안센터 보기',
  },
  legacy: {
    label: '특수 인물',
    description: '프롤로그, 본편, 에필로그와 후일담을 처음 완료하면 기여 점수를 얻어요.',
    href: '/story',
    action: '스토리 보기',
  },
};

export const pointNumber = new Intl.NumberFormat('ko-KR');
