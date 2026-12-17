import { getGreatFigureById } from '@dino-park/game-data';
import type { UserGreatFigure } from '@prisma/client';

export const teamInclude = { user: { select: { greatFigures: true } } } as const;
export type TeamMember = Readonly<
  Pick<UserGreatFigure, 'figureId' | 'level' | 'assignedBuildingId'>
>;
export type Team = readonly TeamMember[];
export type SupportWorld = { user?: { greatFigures?: Team } };
export const teamOf = (park: SupportWorld) => park?.user?.greatFigures ?? [];
export const XP_STEPS = [0, 100, 300, 600, 1000, 1500, 2100, 2800, 3600, 4500];

const labels = {
  study: '기술 연구 시간 단축',
  dna: '반복·실험 합성 시간 단축',
  hatch: '알 부화 시간 단축',
  build: '건설·강화 시간 단축',
  scout: '파견 시간 단축',
  upkeep: '시설 유지비 절감',
  safety: '위험 전시 개체 유지비 절감',
  demand: '관람 수요 증가',
  stress: '전시 스트레스 완화',
  feed: '급식 행복 회복 증가',
  bond: '교감 친밀도 증가',
  medical: '행복 50 이하 급식 회복 증가',
};
export type Benefit = keyof typeof labels;
const targets = {
  lab: ['DNA 연구소', 'research-dna-lab'],
  hatch: ['부화장', 'research-hatchery'],
  office: ['관리 사무소', 'operation-admin-office'],
  hospital: ['동물병원', 'operation-vet-hospital'],
  security: ['보안센터', 'operation-security-center'],
  gate: ['정문', 'operation-entrance-gate'],
  operations: ['운영 시설', 'operation-'],
  view: ['관람 시설', 'visitor-'],
  amenity: ['편의 시설', 'amenity-'],
  enriched: ['꾸민 초원 서식지', 'habitat-grassland'],
  habitat: ['서식지', 'habitat-'],
  grass: [
    '초식 서식지',
    'habitat-grassland',
    'habitat-forest',
    'habitat-hybrid-zone',
    'habitat-desert',
    'habitat-glacier',
  ],
  meat: ['육식 서식지', 'habitat-carnivore', 'habitat-volcanic'],
  marine: ['해양관', 'habitat-marine-aquarium'],
  air: ['익룡 돔', 'habitat-pterosaur-dome'],
  record: ['유산 기록'],
};
type Target = keyof typeof targets;
type Profile = { held: Benefit; assigned: Benefit; target: Target; scope?: string };
const role = (
  held: Benefit,
  target: Target,
  scope?: string,
  assigned: Benefit = held,
): Profile => ({ held, assigned, target, scope });
const profiles: Record<string, Profile> = {
  'gf-001': role('study', 'lab', undefined, 'dna'),
  'gf-002': role('study', 'lab', '화석 계곡', 'scout'),
  'gf-003': role('hatch', 'hatch'),
  'gf-004': role('study', 'lab'),
  'gf-005': role('safety', 'security'),
  'gf-006': role('stress', 'enriched', '초원 환경'),
  'gf-007': role('upkeep', 'lab', 'DNA 연구소'),
  'gf-008': role('study', 'lab'),
  'gf-009': role('feed', 'grass', '초식'),
  'gf-010': role('dna', 'lab'),
  'gf-011': role('build', 'office'),
  'gf-012': role('upkeep', 'office'),
  'gf-013': role('upkeep', 'operations', '운영·생산'),
  'gf-014': role('demand', 'office', '조경'),
  'gf-015': role('feed', 'marine', '해양'),
  'gf-016': role('safety', 'air', '익룡'),
  'gf-017': role('build', 'office'),
  'gf-018': role('demand', 'gate'),
  'gf-019': role('feed', 'habitat'),
  'gf-020': role('demand', 'view', '테마'),
  'gf-021': role('upkeep', 'office'),
  'gf-022': role('demand', 'gate'),
  'gf-023': role('demand', 'amenity'),
  'gf-024': role('demand', 'office'),
  'gf-025': role('scout', 'office'),
  'gf-026': role('scout', 'office', '해안·심해'),
  'gf-027': role('scout', 'office', '절벽'),
  'gf-028': role('scout', 'office', '광물 동굴'),
  'gf-029': role('scout', 'office', '원시 습지'),
  'gf-030': role('scout', 'office', '변이 분화구'),
  'gf-031': role('bond', 'habitat'),
  'gf-032': role('feed', 'grass', '초식'),
  'gf-033': role('bond', 'meat', '육식', 'safety'),
  'gf-034': role('bond', 'marine', '해양'),
  'gf-035': role('bond', 'air', '익룡'),
  'gf-036': role('hatch', 'hatch'),
  'gf-037': role('demand', 'view', '테마'),
  'gf-038': role('medical', 'hospital'),
  'gf-039': role('medical', 'hospital'),
  'gf-040': role('feed', 'habitat'),
  'gf-041': role('medical', 'hospital'),
  'gf-042': role('stress', 'enriched', '초원 환경'),
  'gf-043': role('safety', 'security'),
  'gf-044': role('upkeep', 'security', '서식지'),
  'gf-045': role('safety', 'security'),
  'gf-046': role('safety', 'security'),
  'gf-047': role('demand', 'record'),
  'gf-048': role('study', 'lab'),
  'gf-049': role('bond', 'habitat', undefined, 'safety'),
  'gf-050': role('demand', 'office'),
};
export function accepts(figureId: string, typeId: string) {
  const profile = profiles[figureId];
  return (
    !!profile &&
    targets[profile.target]
      .slice(1)
      .some((t) => (t.endsWith('-') ? typeId.startsWith(t) : typeId === t))
  );
}
const curves = {
  common: [
    [0.3, 0.4, 0.5, 0.6, 0.8, 0.9, 1, 1.2, 1.3, 1.5],
    [2, 2.5, 3, 3.5, 5, 6, 7, 8, 9, 10],
  ],
  rare: [
    [0.4, 0.5, 0.6, 0.7, 1, 1.2, 1.4, 1.6, 1.8, 2],
    [3, 3.5, 4, 4.5, 6, 7, 8, 9, 10, 12],
  ],
  epic: [
    [0.5, 0.7, 0.9, 1.1, 1.5, 1.7, 1.9, 2.1, 2.3, 2.5],
    [4, 4.5, 5, 5.5, 8, 9, 10, 11, 13, 15],
  ],
  legendary: [
    [0.6, 0.8, 1, 1.2, 1.8, 2, 2.2, 2.5, 2.7, 3],
    [5, 5.5, 6, 6.5, 10, 11, 12, 14, 16, 18],
  ],
};
const reducedStudy = {
  epic: [4, 4.5, 5, 5.5, 7, 8, 9, 10, 11, 12],
  legendary: [5, 5.5, 6, 6.5, 8, 9, 10, 11, 12, 13],
};
export const benefitCap = (key: Benefit) =>
  key === 'upkeep' || key === 'safety'
    ? 5
    : ['feed', 'medical', 'stress', 'bond'].includes(key)
      ? 25
      : 20;
function power(m: TeamMember, key: Benefit, assigned: boolean) {
  const rarity = getGreatFigureById(m.figureId)!.rarity;
  const grade = rarity === 'uncommon' ? 'common' : rarity;
  let curve = curves[grade][Number(assigned)];
  if (assigned && key === 'study' && (grade === 'epic' || grade === 'legendary'))
    curve = reducedStudy[grade];
  if (assigned && key === 'scout' && m.figureId === 'gf-025') curve = curves.common[1];
  const scale = benefitCap(key) === 5 ? 0.25 : 1;
  return Math.round(curve[m.level - 1] * scale * 100) / 100;
}
type Relation = { name: string; ids: string[]; key: Benefit; group?: boolean };
const pairs: Relation[] = [
  { name: '스승과 제자', ids: ['gf-001', 'gf-004'], key: 'study' },
  { name: '천재들의 경쟁', ids: ['gf-001', 'gf-010'], key: 'dna' },
  { name: '고생물학의 거장들', ids: ['gf-002', 'gf-008'], key: 'study' },
  { name: '라이벌 의식', ids: ['gf-001', 'gf-003'], key: 'hatch' },
  { name: '쥬라기의 생존자들', ids: ['gf-005', 'gf-008'], key: 'safety' },
  { name: '쥬라기의 생존자들', ids: ['gf-005', 'gf-009'], key: 'safety' },
  { name: '현장 연구팀', ids: ['gf-005', 'gf-006'], key: 'stress' },
  { name: '발굴의 파트너', ids: ['gf-008', 'gf-009'], key: 'feed' },
  { name: '완벽한 설계', ids: ['gf-011', 'gf-012'], key: 'build' },
  { name: '바다의 전문가들', ids: ['gf-015', 'gf-034'], key: 'bond' },
  { name: '하늘의 마스터', ids: ['gf-016', 'gf-035'], key: 'bond' },
  { name: '퍼펙트 마케팅', ids: ['gf-018', 'gf-022'], key: 'demand' },
  { name: '쇼 비즈니스', ids: ['gf-020', 'gf-037'], key: 'demand' },
  { name: '탐험 듀오', ids: ['gf-025', 'gf-029'], key: 'scout' },
  { name: '해양 연구팀', ids: ['gf-015', 'gf-026'], key: 'scout' },
  { name: '하늘의 개척자들', ids: ['gf-016', 'gf-027'], key: 'scout' },
  { name: '최강 조련팀', ids: ['gf-031', 'gf-033'], key: 'bond' },
  { name: '의료 드림팀', ids: ['gf-038', 'gf-039'], key: 'medical' },
  { name: '철벽 보안', ids: ['gf-043', 'gf-045'], key: 'safety' },
  { name: '해먼드의 유산', ids: ['gf-047', 'gf-050'], key: 'demand' },
  { name: '연구의 전승', ids: ['gf-001', 'gf-048'], key: 'study' },
  { name: '세계 탐사 기록', ids: ['gf-025', 'gf-026', 'gf-030'], key: 'scout' },
];
const groups: Record<string, Benefit> = {
  scientist: 'study',
  architect: 'build',
  manager: 'demand',
  explorer: 'scout',
  trainer: 'bond',
  vet: 'medical',
  security: 'safety',
  special: 'demand',
};
// A read-only Prisma snapshot can serve many buildings and visitor ticks.
// New reads and training previews have their own roster array.
const activeRelations = new WeakMap<Team, ReturnType<typeof resolveRelationships>>();
export function relationships(team: Team) {
  const prior = activeRelations.get(team);
  if (prior) return prior;
  const current = resolveRelationships(team);
  activeRelations.set(team, current);
  return current;
}
function resolveRelationships(team: Team) {
  const trained = team.filter((f) => f.level >= 5);
  const bonuses = Object.entries(groups).flatMap(([job, key]) => {
    const ids = trained
      .filter((f) => getGreatFigureById(f.figureId)?.job === job)
      .map((f) => f.figureId);
    return ids.length >= 3 ? [{ ids, key, name: labels[key] + ' 분야 수집', group: true }] : [];
  });
  return [...pairs, ...bonuses]
    .filter((p) => p.ids.every((id) => trained.some((f) => f.figureId === id)))
    .map((p) => ({
      ...p,
      label: labels[p.key],
      percent:
        (!p.group && p.ids.every((id) => trained.some((f) => f.figureId === id && f.level >= 10))
          ? 4
          : 2) * (benefitCap(p.key) === 5 ? 0.25 : 1),
    }));
}
export type SupportSubject = {
  typeId?: string;
  habitatId?: string;
  region?: string;
  theme?: boolean;
  landscaped?: boolean;
};
function applies(p: Profile, key: Benefit, s: SupportSubject) {
  if (!p.scope || (p.held !== key && p.assigned !== key)) return true;
  if (key === 'scout')
    return p.scope === '변이 분화구'
      ? s.region === 'mutation-crater'
      : !!s.region &&
          (
            {
              '화석 계곡': ['fossil-valley'],
              '해안·심해': ['coast', 'deep-sea'],
              절벽: ['cliffs'],
              '광물 동굴': ['mineral-cave'],
              '원시 습지': ['primal-swamp'],
            } as Record<string, string[]>
          )[p.scope]?.includes(s.region);
  if (key === 'demand') return p.scope === '테마' ? s.theme : s.landscaped;
  if (key === 'upkeep')
    return p.scope === '운영·생산'
      ? /^(operation|production)-/.test(s.typeId ?? '')
      : p.scope === '서식지'
        ? s.typeId?.startsWith('habitat-')
        : s.typeId === 'research-dna-lab';
  return p.target === 'lab' || targets[p.target].slice(1).includes(s.typeId ?? '');
}
export function support(team: Team, key: Benefit, s: SupportSubject = {}) {
  let owned = 0,
    assigned = 0,
    figureId: string | undefined,
    relation = 0;
  for (const f of team) {
    const p = profiles[f.figureId];
    if (!p || !applies(p, key, s)) continue;
    if (p.held === key) owned = Math.max(owned, power(f, key, false));
    if (p.assigned !== key || p.target === 'record' || !f.assignedBuildingId) continue;
    if (
      ['enriched', 'habitat', 'air', 'marine', 'grass', 'meat'].includes(p.target) &&
      s.habitatId !== f.assignedBuildingId
    )
      continue;
    const pct = power(f, key, true);
    if (pct > assigned || (pct === assigned && figureId && f.figureId < figureId)) {
      assigned = pct;
      figureId = f.figureId;
    }
  }
  if (team.length >= 2)
    for (const bonus of relationships(team))
      if (bonus.key === key) relation = Math.max(relation, bonus.percent);
  return {
    owned,
    assigned,
    relation,
    figureId,
    percent: Math.min(benefitCap(key), Math.round((owned + assigned + relation) * 100) / 100),
  };
}
export type Support = ReturnType<typeof support>;
/** Only an active DNA specialist can guide an embryo. Collection and pair effects remain time bonuses. */
export function assignedGeneticistLevel(team: Team, labIds: ReadonlySet<string>) {
  return team.reduce(
    (best, member) =>
      profiles[member.figureId]?.assigned === 'dna' &&
      member.assignedBuildingId &&
      labIds.has(member.assignedBuildingId)
        ? Math.max(best, member.level)
        : best,
    0,
  );
}
export function shortened(seconds: number, benefit: Support, minimum = 1) {
  return seconds > 0
    ? Math.max(
        Math.min(seconds, minimum),
        Math.ceil((seconds * (10000 - Math.round(benefit.percent * 100))) / 10000),
      )
    : seconds;
}
export function profileAt(m: TeamMember) {
  const p = profiles[m.figureId];
  const scope = p.scope ? p.scope + ' ' : '';
  return {
    held: (p.held === p.assigned || p.target !== 'lab' ? scope : '') + labels[p.held],
    heldPercent: power(m, p.held, false),
    assigned: p.target === 'record' ? null : scope + labels[p.assigned],
    assignedPercent: p.target === 'record' ? 0 : power(m, p.assigned, true),
    target: targets[p.target][0],
    key: p.assigned,
    cap: benefitCap(p.assigned),
  };
}

// Compare the same standard task with all active caps and relationships, including a
// stronger specialist who may already supply this bonus.
export function trainingPreview(team: Team, member: TeamMember, typeId?: string) {
  if (member.level >= 10) return;
  const p = profiles[member.figureId];
  const key = member.assignedBuildingId ? p.assigned : p.held;
  const subject = {
    habitatId: member.assignedBuildingId ?? undefined,
    typeId:
      key === 'upkeep' && p.scope === '서식지'
        ? 'habitat-grassland'
        : (typeId ?? targets[p.target][1]),
    theme: true,
    landscaped: true,
    region:
      (
        {
          '화석 계곡': 'fossil-valley',
          '해안·심해': 'coast',
          절벽: 'cliffs',
          '광물 동굴': 'mineral-cave',
          '원시 습지': 'primal-swamp',
          '변이 분화구': 'mutation-crater',
        } as Record<string, string>
      )[p.scope ?? ''] ?? 'fossil-valley',
  };
  const before = support(team, key, subject);
  const after = support(
    team.map((f) => (f.figureId === member.figureId ? { ...f, level: f.level + 1 } : f)),
    key,
    subject,
  );
  const label =
    (p.scope && (p.held === p.assigned || member.assignedBuildingId) ? p.scope + ' ' : '') +
    labels[key];
  const duration = (b: Support) => {
    const s = shortened(3600, b);
    return Math.floor(s / 60) + '분' + (s % 60 ? ' ' + (s % 60) + '초' : '');
  };
  const example = ['study', 'build', 'hatch', 'dna', 'scout'].includes(key)
    ? ' · 기본 60분 작업 ' + duration(before) + ' → ' + duration(after)
    : '';
  return (
    label +
    ' 합계 ' +
    before.percent +
    '% → ' +
    after.percent +
    '%' +
    (before.percent === after.percent ? ' · 현재 조합에서는 변화 없음' : example)
  );
}
