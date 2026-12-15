import { SEASON_1 } from '@dino-park/game-data';
import type { ScoutMission, StoryChapter, StoryScene } from '@dino-park/shared';

export const GLACIER_STORY_CHAPTER_ID = 's3-1';
export const GLACIER_STORY_MISSION_ID = 'story.glacier-cave.v1';
export const GLACIER_STORY_SPOT_ID = 'glacier-cave-entrance';
export const REX_STORY_CHAPTER_ID = 'side-rex-secret';
export const REX_REPORT_MISSION_ID = 'mission.abandoned-lab.repeat-wall-store-survey.v1';
export const LEWIS_STORY_CHAPTER_ID = 'side-lewis-accountability';
export const LEGACY_STORY_CHAPTER_ID = 'side-true-successor';

export const GLACIER_STORY_MISSION: ScoutMission = {
  id: GLACIER_STORY_MISSION_ID,
  title: '빙하 동굴 입구',
  gold: 2_000,
  seconds: 7_200,
  reward: { type: 'report', title: '빙하 동굴 조사 보고서' },
};

type PersonalChapter = StoryChapter &
  ({ group: 'side'; season?: never } | { group: 'season'; season: number });

const scene = (id: string, title: string, lines: [string, string][]): StoryScene => ({
  id,
  title,
  dialogues: lines.map(([speaker, text]) => ({ speaker, text })),
});

const seasonTwo = [
  {
    title: '발견',
    english: 'Discovery',
    dialogues: [
      ['jin', '헨리가 봉인해 둔 연구실이에요. 남아 있는 것은 표본이 아니라 복원 계획입니다.'],
      ['player', '어떤 환경에 돌려보낼 생각이었는지부터 확인하죠.'],
    ],
  },
  {
    title: '일지',
    english: 'The Journal',
    dialogues: [
      [
        'narrator',
        '일지에는 키메라 실험의 결과와 무너진 생태계를 되살리려던 계획이 함께 기록돼 있다.',
      ],
      ['jin', '실험을 완성하는 것과 생명을 돌볼 곳을 마련하는 건 다른 일이었어요.'],
    ],
  },
  {
    title: '제자',
    english: 'The Student',
    dialogues: [
      ['elizabeth', '진, 여전히 기록을 처음부터 끝까지 읽는구나.'],
      ['jin', '스승님. 헨리가 왜 이 계획을 봉인했는지 함께 봐주실래요?'],
    ],
  },
  {
    title: '진실',
    english: 'The Truth',
    dialogues: [
      ['elizabeth', '자연으로 돌려보내겠다는 목표가 통제 없이 실험할 이유가 되진 않아.'],
      ['jin', '성과와 피해를 모두 공개해야 같은 일을 반복하지 않겠죠.'],
    ],
  },
  {
    title: '화해',
    english: 'Reconciliation',
    dialogues: [
      ['jin', '실패한 절차도 지우지 않고 보존할게요.'],
      ['elizabeth', '좋아. 기록과 원칙을 공개하고, 돌볼 수 있는 환경부터 복원하자.'],
      [
        'narrator',
        '두 연구자가 복원 기록을 정리했다. 이제 위인 도감에서 엘리자베스를 영입할 수 있다.',
      ],
    ],
  },
] satisfies { title: string; english: string; dialogues: [string, string][] }[];

export const PERSONAL_STORY_CHAPTERS: PersonalChapter[] = [
  {
    id: LEWIS_STORY_CHAPTER_ID,
    title: 'Return of the Records',
    titleKo: '루이스의 자료 반환',
    group: 'side',
    order: 8,
    unlockCondition: { type: 'chapter', value: 'epilogue' },
    rewards: [],
    scenes: [
      {
        ...scene('side-lewis-return', '자료 반환', [
          ['lewis', '접근 기록에 남아 있는 자료 사본을 돌려주겠소. 그때 한 일은 내 책임이오.'],
          ['player', '반환한 자료와 경위부터 확인하겠습니다.'],
        ]),
        choices: [
          {
            id: 'lewis-cooperate',
            text: '공개 원칙 아래 제한적으로 협력한다',
            effect: {},
            nextSceneId: 'side-lewis-finish',
          },
          {
            id: 'lewis-step-back',
            text: '자료를 받고 거리를 둔다',
            effect: {},
            nextSceneId: 'side-lewis-finish',
          },
        ],
      },
      scene('side-lewis-finish', '확인', [
        [
          'narrator',
          '반환과 책임 인정의 경위가 기록됐다. 루이스의 영입 여부는 파크의 선택으로 남는다.',
        ],
      ]),
    ],
  },
  {
    id: REX_STORY_CHAPTER_ID,
    title: 'Rex’s Secret',
    titleKo: '렉스의 비밀',
    group: 'side',
    order: 9,
    unlockCondition: { type: 'chapter', value: 'chapter-3' },
    rewards: [],
    scenes: [
      scene('side-rex-bridge', '프로젝트 브릿지', [
        ['rex', '이것이 프로젝트 브릿지의 기록이야. 우리가 공룡의 신호를 알아듣기 시작한 곳이지.'],
        ['player', '기록의 아담이 당신이었군요.'],
      ]),
      scene('side-rex-finish', '중재자', [
        ['rex', '그래. 이제는 양쪽이 서로 알아들을 수 있게 돕고 싶어.'],
      ]),
    ],
  },
  {
    id: LEGACY_STORY_CHAPTER_ID,
    title: 'The True Successor',
    titleKo: '진정한 계승자',
    group: 'side',
    order: 10,
    unlockCondition: { type: 'chapter', value: 'epilogue' },
    rewards: [],
    scenes: [
      scene('side-true-successor-exhibit', '유산 계승 전시', [
        [
          'john',
          '손님 앞에 공개한 전시를 같이 둘러봅시다. 우리가 지켜 온 것이 무엇인지 보고 싶어요.',
        ],
      ]),
      scene('side-true-successor-finish', '진정한 계승자', [
        [
          'john',
          '파크에 스스로 걸어 들어온 사람들에게 이곳을 보여줬군요. 그 운영을 이어갈 수 있도록 돕겠습니다.',
        ],
      ]),
    ],
  },
  ...SEASON_1.chapters.map(
    (chapter, index): PersonalChapter => ({
      ...chapter,
      group: 'season',
      season: 1,
      order: 11 + index,
      unlockCondition: {
        type: 'chapter',
        value: index ? SEASON_1.chapters[index - 1].id : 'epilogue',
      },
      rewards: [],
      scenes: chapter.scenes.map((item) => ({
        ...item,
        choices: item.choices?.map((choice) => ({ ...choice, effect: {} })),
      })),
    }),
  ),
  ...seasonTwo.map(
    ({ title, english, dialogues }, index): PersonalChapter => ({
      id: `s2-${index + 1}`,
      title: english,
      titleKo: title,
      order: 16 + index,
      group: 'season',
      season: 2,
      unlockCondition: { type: 'chapter', value: index ? `s2-${index}` : 's1-ch5' },
      rewards: [],
      scenes: [scene(`s2-${index + 1}-scene`, title, dialogues)],
    }),
  ),
  {
    id: GLACIER_STORY_CHAPTER_ID,
    title: 'Abnormal Temperatures',
    titleKo: '이상 기온',
    group: 'season',
    season: 3,
    order: 21,
    unlockCondition: { type: 'chapter', value: 's2-5' },
    rewards: [],
    scenes: [
      scene('s3-1-dispatch', '빙하 동굴 입구', [
        [
          'daniel',
          '북부에서 이상 기온이 관측됐어요. 빙하 동굴 입구에 탐험가를 보내고 보고서를 확인합시다.',
        ],
      ]),
      scene('s3-1-discovery', '동굴 속 흔적', [
        ['daniel', '동굴에 빙하기 생물의 흔적이 있어요. 먼저 직접 건드리지 않고 기록했습니다.'],
        ['player', '다음 조사는 현장을 아는 사람과 함께 준비하죠.'],
      ]),
    ],
  },
];

export function getPersonalStoryChapter(chapterId: string) {
  return PERSONAL_STORY_CHAPTERS.find(({ id }) => id === chapterId);
}

export function legacySeasonFlagId(chapterId: string) {
  return `season-chapter-season-1-${chapterId}`;
}
