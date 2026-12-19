import type { Observation } from './staff-advice';
import type { StaffJob, ParkStaffTeam } from '@dino-park/shared';

export const specialistJobs = ['maintenance', 'vet', 'security'] as const;
type Specialist = (typeof specialistJobs)[number];
export const wages: Record<Specialist, number> = { maintenance: 6, vet: 8, security: 6 };
const titles = { maintenance: '시설관리원', vet: '수의사', security: '보안요원' };
const span = { maintenance: 10, vet: 20, security: 3 };

export type Workforce = {
  counts?: Partial<Record<Specialist, number>>;
  revisions?: Partial<Record<StaffJob, number>>;
  pending?: Observation;
  dismissed?: string[];
  quietUntil?: number;
};

export function employees(value: unknown) {
  const saved = (value as { staff?: Workforce } | null)?.staff?.counts;
  const count = (job: Specialist) => {
    const n = saved?.[job] ?? 0;
    return Number.isSafeInteger(n) && n > 0 ? n : 0;
  };
  return { maintenance: count('maintenance'), vet: count('vet'), security: count('security') };
}

export function vetRelief(animals: number, vets: number) {
  return animals > 0 ? 0.5 * Math.min(1, (vets * span.vet) / animals) : 0;
}

export type StaffWork = {
  facilities: number;
  facilityGold: number;
  animals: number;
  unhappy: number;
  risk: number;
  hazardousGold: number;
};
export function jobSaving(job: 'security' | 'maintenance', work: StaffWork, count: number) {
  const security = job === 'security';
  const demand = security ? work.risk : work.facilities;
  if (!demand || !count) return 0;
  const budget = security ? work.hazardousGold * 0.12 : work.facilityGold * 0.05;
  const covered = Math.min(demand, count * span[job]);
  return Math.max(
    0,
    Math.min((covered * (security ? 8 : 9)) / span[job], (budget * covered) / demand),
  );
}

export function specialistTeam(
  job: Specialist,
  count: number,
  revision: number,
  work: StaffWork,
): ParkStaffTeam {
  const hourlyGold = wages[job];
  const demand = job === 'maintenance' ? work.facilities : job === 'vet' ? work.animals : work.risk;
  const limit = Math.ceil(demand / span[job]);
  const display = (value: number) => Number(value.toFixed(2));
  const description = (n: number) => {
    if (job === 'vet')
      return '행복 저하에 따른 관람 감점 ' + display(100 * vetRelief(work.animals, n)) + '% 완화';
    const saved = jobSaving(job, work, n);
    const area =
      job === 'security'
        ? '위험도 ' + Math.min(n * span.security, demand) + '점 순찰'
        : '시설 ' + Math.min(demand, n * span.maintenance) + '곳 점검';
    return area + ' · 시간당 ' + display(saved) + '골드 절약';
  };
  const preview = (n: number) => {
    if (job === 'vet') return description(n) + ' · 허기는 급식으로 해결해요.';
    const delta =
      (n - count) * hourlyGold - (jobSaving(job, work, n) - jobSaving(job, work, count));
    return (
      description(n) +
      ' · 급여 포함 총유지비 ' +
      (delta > 0 ? '+' : '') +
      display(delta) +
      '골드/시간'
    );
  };
  // Only recommend an economic hire when its marginal saving pays its wage.
  const pays = (n: number) =>
    job !== 'vet' && n > 0 && jobSaving(job, work, n) - jobSaving(job, work, n - 1) >= hourlyGold;
  const recommended =
    job === 'vet'
      ? work.unhappy
        ? limit
        : Math.min(count, limit)
      : pays(limit)
        ? limit
        : pays(limit - 1)
          ? limit - 1
          : 0;
  const reason =
    job === 'maintenance'
      ? '유지비가 드는 시설 ' + work.facilities + '곳 중 한 명이 10곳까지 점검해요.'
      : job === 'security'
        ? '위험도 합계 ' +
          work.risk +
          '점이에요. 한 명당 3점까지 순찰하며 보안센터의 한도는 그대로예요.'
        : '전시 공룡 ' +
          work.animals +
          '마리 중 행복이 낮은 공룡은 ' +
          work.unhappy +
          '마리예요. 한 명이 20마리까지 돌봐요.';
  return {
    job,
    label: titles[job],
    hourlyGold,
    revision,
    prepaidCount: 0,
    staffing: {
      count,
      recommended,
      reason,
      currentEffect: description(count),
      addEffect: count < limit ? preview(count + 1) : null,
      removeEffect: count ? preview(count - 1) : null,
      priority: count === recommended ? 0 : count > recommended ? 25 : job === 'vet' ? 49 : 30,
    },
  };
}
