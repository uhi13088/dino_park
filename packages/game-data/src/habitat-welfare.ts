import {
  DinosaurCategory,
  DinosaurOrigin,
  DinosaurSize,
  type DinosaurSpecies,
  type DinosaurWelfareAssessment,
  type DinosaurWelfareEnvironment,
  type DinosaurWelfareIssue,
  type DinosaurWelfareProfile,
  type DinosaurWelfareTraits,
  type ExperimentalHybridIdentity,
} from '@dino-park/shared';
import { experimentalHybridEnvironment, hybridAffinityStress } from './experimental-habitat';
import { getDinosaurById } from './dinosaurs';
import { surveyCareTraits } from './dinosaurs/free-survey-species';
import data from './habitat-welfare.generated.json';

const speciesTraits: Readonly<Partial<Record<string, Partial<DinosaurWelfareTraits>>>> =
  data.traits as Readonly<Partial<Record<string, Partial<DinosaurWelfareTraits>>>>;
const sizes = [
  'tiny',
  DinosaurSize.SMALL,
  DinosaurSize.MEDIUM,
  DinosaurSize.LARGE,
  DinosaurSize.GIANT,
];
const sensitivities = ['adaptive', 'normal', 'sensitive'];

function welfareGroup(species: DinosaurSpecies): DinosaurWelfareTraits['group'] {
  if (species.habitat.includes('hybrid-zone')) return 'managed-herbivore';
  if (species.origin === DinosaurOrigin.HYBRID || species.category === DinosaurCategory.HYBRID)
    return 'hybrid-carnivore';
  return species.category;
}

function catalogueWelfareTraits(species: DinosaurSpecies): DinosaurWelfareTraits {
  const overrides =
    species.unlockCondition.value === 'free-survey'
      ? surveyCareTraits(species)
      : speciesTraits[species.id];
  const group = welfareGroup(species);
  const size = overrides?.size ?? species.size;
  const solitary =
    group === 'hybrid-carnivore' ||
    (size === DinosaurSize.GIANT && (group === 'carnivore' || group === 'marine'));
  return {
    size,
    group,
    policy: solitary ? 'solitary' : group === 'carnivore' ? 'same-species' : 'group',
    companions: 0,
    sensitivity: 'normal',
    ...overrides,
  };
}

export function experimentalHybridWelfareTraits(
  first: DinosaurSpecies,
  second: DinosaurSpecies,
): DinosaurWelfareTraits {
  const left = catalogueWelfareTraits(first);
  const right = catalogueWelfareTraits(second);
  const size = sizes.indexOf(left.size) >= sizes.indexOf(right.size) ? left.size : right.size;
  const environments = new Set([
    experimentalHybridEnvironment(first),
    experimentalHybridEnvironment(second),
  ]);
  const group = environments.has('land')
    ? left.group === 'herbivore' && right.group === 'herbivore'
      ? 'managed-herbivore'
      : 'hybrid-carnivore'
    : environments.has('flight')
      ? 'pterosaur'
      : 'marine';
  const solitary =
    group === 'hybrid-carnivore' ||
    left.policy === 'solitary' ||
    right.policy === 'solitary' ||
    (environments.has('water') && size === DinosaurSize.GIANT);
  return {
    size,
    group,
    policy: solitary
      ? 'solitary'
      : left.policy === 'same-species' || right.policy === 'same-species'
        ? 'same-species'
        : 'group',
    companions: 0,
    sensitivity:
      sensitivities.indexOf(left.sensitivity) >= sensitivities.indexOf(right.sensitivity)
        ? left.sensitivity
        : right.sensitivity,
  };
}

export function dinosaurWelfareProfile(
  species: DinosaurSpecies,
  hybrid?: ExperimentalHybridIdentity | null,
  environment?: DinosaurWelfareEnvironment,
  dinosaurId?: string,
): DinosaurWelfareProfile {
  // Registered lineages keep their inherited traits. Older lineages have parent IDs but no snapshot.
  const parents =
    !species.welfare && hybrid?.species.id === species.id && Array.isArray(hybrid.parentSpeciesIds)
      ? hybrid.parentSpeciesIds.map(getDinosaurById)
      : undefined;
  const [first, second] = parents ?? [];
  const traits =
    species.welfare ??
    (first && second
      ? experimentalHybridWelfareTraits(first, second)
      : catalogueWelfareTraits(species));
  const profile: DinosaurWelfareProfile = {
    speciesId: species.id,
    speciesName: species.nameKo,
    ...traits,
  };
  if (hybrid?.species.id === species.id && environment && species.habitat?.length > 1) {
    profile.group =
      environment === 'flight'
        ? 'pterosaur'
        : environment === 'water'
          ? 'marine'
          : 'hybrid-carnivore';
    profile.affinityStress = hybridAffinityStress(hybrid, environment);
    if (dinosaurId) profile.dinosaurId = dinosaurId;
  }
  return profile;
}

export function getDinosaurWelfareFlightTier(width: number, height: number) {
  return data.aviary.find((tier) => tier.width === width && tier.height === height);
}

export function getDinosaurWelfareSpace(
  size: DinosaurWelfareTraits['size'],
  environment: DinosaurWelfareEnvironment,
) {
  const measurements = data.space[environment];
  if (size === 'tiny') return 'tiny' in measurements ? measurements.tiny : measurements.small;
  return measurements[size];
}

interface DinosaurCohabitationInput {
  candidate: DinosaurWelfareProfile;
  residents: readonly DinosaurWelfareProfile[];
  environment: DinosaurWelfareEnvironment;
  availableSpace: number;
  occupantLimit?: number;
  hasGiantArea?: boolean;
  giantLimit?: number;
}

function blocked(issue: DinosaurWelfareIssue): DinosaurWelfareAssessment {
  return { status: 'blocked', issues: [issue], occupants: [] };
}

export function assessDinosaurCohabitation({
  candidate,
  residents,
  environment,
  availableSpace,
  occupantLimit,
  hasGiantArea,
  giantLimit,
}: DinosaurCohabitationInput): DinosaurWelfareAssessment {
  for (const resident of residents) {
    const { speciesId, speciesName } = resident;
    const affected = { speciesId, speciesName };
    if (candidate.policy === 'solitary' || resident.policy === 'solitary')
      return blocked({ code: 'solitary', ...affected });
    if (candidate.group !== resident.group) return blocked({ code: 'group', ...affected });
    if (
      candidate.speciesId !== speciesId &&
      (candidate.policy === 'same-species' || resident.policy === 'same-species')
    )
      return blocked({ code: 'same-species', ...affected });
  }

  const population = [...residents, candidate];
  const giants = population.filter(({ size }) => size === DinosaurSize.GIANT).length;
  if (environment === 'land' && giants && !hasGiantArea) return blocked({ code: 'giant-area' });
  if (giantLimit !== undefined && giants > giantLimit)
    return blocked({ code: 'giant-limit', amount: giantLimit, environment });
  if (occupantLimit !== undefined && population.length > occupantLimit)
    return blocked({ code: 'occupant-limit', amount: occupantLimit });

  const speciesCounts = new Map<string, number>();
  const profiles: DinosaurWelfareProfile[] = [];
  let minimum = 0;
  let adequate = 0;
  for (const profile of population) {
    const space = getDinosaurWelfareSpace(profile.size, environment);
    minimum += space.minimum;
    adequate += space.adequate;
    const count = speciesCounts.get(profile.speciesId) ?? 0;
    // Companions are counted by species, but mixed offspring can differ within one lineage.
    if (!count || profile.affinityStress !== undefined) profiles.push(profile);
    speciesCounts.set(profile.speciesId, count + 1);
  }
  if (minimum > availableSpace)
    return blocked({ code: 'minimum-space', amount: minimum - availableSpace, environment });

  const issues: DinosaurWelfareIssue[] = [];
  const shortfall = Math.max(0, adequate - availableSpace);
  if (shortfall) issues.push({ code: 'adequate-space', amount: shortfall, environment });
  const spaceStress = Math.ceil((60 * shortfall) / adequate);
  const occupants = profiles.map((profile) => {
    const count = speciesCounts.get(profile.speciesId)!;
    const affinityStress = profile.affinityStress ?? 0;
    if (affinityStress)
      issues.push({
        code: 'affinity',
        speciesId: profile.speciesId,
        dinosaurId: profile.dinosaurId,
        speciesName: profile.speciesName,
        amount: affinityStress,
        environment,
      });
    const { speciesId, speciesName, sensitivity } = profile;
    const missingCompanions = Math.max(0, profile.companions - (count - 1));
    if (missingCompanions)
      issues.push({
        code: 'missing-companions',
        speciesId,
        speciesName,
        amount: missingCompanions,
      });
    return {
      speciesId,
      speciesName,
      missingCompanions,
      ...(profile.affinityStress !== undefined
        ? { dinosaurId: profile.dinosaurId, affinityStress }
        : {}),
      targetStress: Math.min(
        100,
        affinityStress + spaceStress + Math.min(30, 15 * missingCompanions),
      ),
      sensitivity,
    };
  });
  return { status: issues.length ? 'warning' : 'allowed', issues, occupants };
}

export function dinosaurWelfareIssueMessage(issue: DinosaurWelfareIssue): string {
  const amount = issue.amount ?? 0;
  const space =
    issue.environment === 'flight'
      ? `비행 공간 ${amount}`
      : issue.environment === 'water'
        ? `수면 ${amount}칸`
        : `${amount}칸`;
  switch (issue.code) {
    case 'affinity':
      return `${issue.speciesName ?? '이 공룡'}의 ${issue.environment === 'water' ? '해양' : issue.environment === 'flight' ? '비행' : '육상'} 적응도가 낮아 스트레스가 ${amount}점 높아져요.`;
    case 'group':
      return '이미 사는 공룡과 사육 그룹이 달라요.';
    case 'solitary':
      return '단독으로 사육하는 공룡은 별도의 서식지가 필요해요.';
    case 'same-species':
      return '이 조합에서는 같은 종끼리만 함께 살 수 있어요.';
    case 'minimum-space':
      return `배치에 필요한 최소 공간이 ${space} 부족해요.`;
    case 'adequate-space':
      return `적정 사육 공간까지 ${space} 부족해요.`;
    case 'missing-companions':
      return `${issue.speciesName ?? '이 공룡'}에게 같은 종 동료가 ${amount}마리 더 필요해요.`;
    case 'occupant-limit':
      return `이 서식지에는 ${amount}마리까지 배치할 수 있어요.`;
    case 'giant-area':
      return '특대형 공룡이 다닐 수 있는 넓은 서식지가 필요해요.';
    case 'giant-limit':
      return amount
        ? `이 익룡 돔에는 특대형 익룡을 ${amount}마리까지 둘 수 있어요.`
        : '거대 익룡은 5단계 돔에 한 마리만 배치할 수 있어요.';
    case 'placement':
      return issue.message ?? '이 위치에는 공룡을 배치할 수 없어요.';
  }
}
