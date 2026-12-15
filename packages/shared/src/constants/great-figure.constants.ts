import {
  GreatFigureJob,
  type GreatFigureCareerTrack,
  type GreatFigureNewPointTrack,
  type GreatFigurePointTrack,
} from '../types/great-figure.types';

export const GREAT_FIGURE_GP_TRACK_LABELS: Record<GreatFigurePointTrack, string> = {
  general: '공용 GP',
  research: '연구 GP',
  construction: '건설 GP',
  management: '경영 GP',
  exploration: '탐험 GP',
  husbandry: '사육 GP',
  medical: '의료 GP',
  security: '보안 GP',
  legacy: '유산 GP',
};

export const GREAT_FIGURE_NEW_POINT_TRACKS = [
  'management',
  'exploration',
  'husbandry',
  'medical',
  'security',
  'legacy',
] as const satisfies readonly GreatFigureNewPointTrack[];

export const GREAT_FIGURE_CAREER_GP_REWARDS = {
  management: {
    visitorInterval: 100,
    visitorPoints: 10,
    earlyVisitors: 3000,
    laterInterval: 250,
    firstTheme: 100,
  },
  exploration: { secondsPerPoint: 120, minimumPoints: 1, firstSpotByStars: [15, 25, 35, 50, 70] },
  husbandry: { firstFeed: 100, firstInteraction: 50 },
  medical: { firstStressFree: 100 },
  security: {
    firstSafetyCheck: 200,
    firstThreeSafeSpecies: 300,
    firstSafeSpecies: 150,
    centerMilestones: [
      { minimumLevel: 1, points: 100 },
      { minimumLevel: 2, points: 150 },
      { minimumLevel: 5, points: 250 },
      { minimumLevel: 10, points: 400 },
    ],
  },
  legacy: { prologue: 100, chapter: 500, epilogue: 1_000, followup: 1_000, bothSeasons: 500 },
} as const;

export const GREAT_FIGURE_WORK_POINTS = {
  research: [
    { minimumLevel: 1, points: 25 },
    { minimumLevel: 5, points: 75 },
    { minimumLevel: 10, points: 200 },
    { minimumLevel: 15, points: 300 },
    { minimumLevel: 20, points: 450 },
  ],
  construction: [
    { minimumLevel: 1, points: 25 },
    { minimumLevel: 2, points: 20 },
    { minimumLevel: 5, points: 35 },
    { minimumLevel: 10, points: 65 },
    { minimumLevel: 15, points: 95 },
    { minimumLevel: 20, points: 125 },
  ],
} as const;

const trackByJob: Record<GreatFigureJob, GreatFigureCareerTrack> = {
  [GreatFigureJob.SCIENTIST]: 'research',
  [GreatFigureJob.ARCHITECT]: 'construction',
  [GreatFigureJob.MANAGER]: 'management',
  [GreatFigureJob.EXPLORER]: 'exploration',
  [GreatFigureJob.TRAINER]: 'husbandry',
  [GreatFigureJob.VET]: 'medical',
  [GreatFigureJob.SECURITY]: 'security',
  [GreatFigureJob.SPECIAL]: 'legacy',
};

export function getGreatFigurePointTrack(job: GreatFigureJob): GreatFigureCareerTrack {
  return trackByJob[job];
}

export function getGreatFigureWorkPoints(
  track: keyof typeof GREAT_FIGURE_WORK_POINTS,
  level: number,
): number {
  let result = 0;
  for (const { minimumLevel, points } of GREAT_FIGURE_WORK_POINTS[track]) {
    if (level < minimumLevel) break;
    result = points;
  }
  return result;
}

export function visitorCareerProgress(visitors: number) {
  const { earlyVisitors, visitorInterval, visitorPoints, laterInterval } =
    GREAT_FIGURE_CAREER_GP_REWARDS.management;
  const early = Math.floor(Math.min(visitors, earlyVisitors) / visitorInterval) * visitorPoints;
  const later = Math.max(0, visitors - earlyVisitors);
  return {
    points: early + Math.floor(later / laterInterval),
    nextIn:
      visitors < earlyVisitors
        ? visitorInterval - (visitors % visitorInterval)
        : laterInterval - (later % laterInterval),
  };
}
