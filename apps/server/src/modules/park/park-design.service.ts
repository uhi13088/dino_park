import {
  Injectable,
  Body,
  Get,
  Put,
  Controller,
  UseGuards,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { linkedStops } from './design-journey';
import { randomUUID } from 'node:crypto';
import {
  type ParkDesign,
  type DesignState,
  type DesignCommand,
  type DesignZone,
  type DesignLayout,
  isParkLeaderId,
} from '@dino-park/shared';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';
import { ParkOperationsService } from './park-operations.service';
import { journal, asJournalJson } from './park-outcomes';
import { policyInclude, policyPlan, policyState, type PolicyContext } from './policy-types';
import { designEvidence, countTours, relation } from './park-design-evidence';
import { validateGuestProgram, guestReport } from './park-design-guest';
import { validateFieldProgram, fieldReport } from './park-design-field';
import { changeWorkshop, workshopReport } from './park-design-workshop';
import { assertNormalParkOperation } from './park-recovery.state';

function invalid(message = '지금 선택할 수 있는 항목을 다시 확인해 주세요.'): never {
  throw new BadRequestException(message);
}
function label(v: unknown, max = 16) {
  if (
    typeof v !== 'string' ||
    !v.trim() ||
    v.trim().length > max ||
    Array.from(v).some((c) => c.charCodeAt(0) < 32) ||
    /[\u202a-\u202e\u2066-\u2069]/.test(v)
  )
    return invalid('이름은 1~' + max + '자로 적어 주세요.');
  return v.trim();
}
export function designLimits(level: number) {
  return {
    zones: level >= 50 ? 4 : level >= 35 ? 3 : level >= 25 ? 2 : 0,
    programs: level >= 50 ? 4 : level >= 35 ? 2 : level >= 25 ? 1 : 0,
  };
}
function list(v: unknown, n: number, repeat = false): string[] {
  if (
    !Array.isArray(v) ||
    v.length > n ||
    v.some((x) => typeof x !== 'string') ||
    (!repeat && new Set(v).size !== v.length)
  )
    return invalid();
  return v;
}
type Evidence = Awaited<ReturnType<typeof designEvidence>>;
function layout({
  zones,
  link,
  notes,
  origins,
  family,
  plan,
  spotlight,
}: ParkDesign): DesignLayout {
  return structuredClone({ zones, link, notes, origins, family, plan, spotlight });
}
function prune(d: ParkDesign, e: Evidence) {
  const live = new Set(e.buildings.map((b) => b.id));
  const has = (id: string) => e.records.some((r) => r.id === id);
  for (const z of d.zones) {
    z.buildings = z.buildings.filter((id) => live.has(id));
    const inZone = (id: string) =>
      e.records.some((r) => r.id === id && r.home && z.buildings.includes(r.home));
    if (z.sign && !inZone(z.sign)) delete z.sign;
    if (z.lookout && !inZone(z.lookout)) delete z.lookout;
    if (z.pair && !z.pair.every(inZone)) delete z.pair;
    if (
      z.program &&
      'plans' in z.program &&
      !z.buildings.includes(z.program.plans[z.program.slot].primary)
    )
      delete z.program;
  }
  if (d.family && !relation(e.records, d.family)) delete d.family;
  if (d.notes) d.notes = d.notes.filter(has);
  if (d.origins) d.origins = d.origins.filter((id) => has(id) || live.has(id));
  for (const z of d.zones) {
    if (
      (z.festival === 'species' && !z.sign) ||
      (z.festival === 'origin' && !d.origins?.length) ||
      (z.festival === 'lineage' && !d.family?.length)
    )
      delete z.festival;
    if (
      z.future &&
      (!z.buildings.includes(z.future.home) ||
        !has(z.future.report) ||
        e.records.some((a) => a.home === z.future?.home && a.species))
    )
      delete z.future;
    const p = z.program;
    if (p?.kind === 'yujin') {
      const allowed = linkedStops(d, z.id);
      if (
        !z.buildings.includes(p.stops[0]) ||
        p.stops.some((id) => !allowed.has(id)) ||
        (p.full && !allowed.has(p.full))
      )
        delete z.program;
    }
    if (p?.kind === 'nadia' && p.plant && !z.buildings.includes(p.plant)) {
      delete p.finish;
      delete p.plant;
    }
  }
  if (
    d.comparison &&
    !d.zones.some(
      (z) =>
        z.id === d.comparison!.zone &&
        z.buildings.slice().sort().join() === d.comparison!.buildings.slice().sort().join(),
    )
  )
    delete d.comparison;
}
const guest = (leader: string) => ['alex', 'mira', 'sora', 'mateo'].includes(leader);
type Change = DesignCommand & { revision: number };
export async function editDesign(ctx: PolicyContext, d: ParkDesign, e: Evidence, cmd: Change) {
  const { level, leaderId } = ctx.park;
  const limits = designLimits(level);
  if (!cmd || typeof cmd !== 'object' || JSON.stringify(cmd).length > 32000 || level < 25)
    return invalid();
  if (cmd.revision !== d.revision)
    throw new ConflictException('다른 화면에서 저장했어요. 최신 구역을 확인해 주세요.');
  const z = d.zones.find((o) => o.id === cmd.zone) ?? invalid('내 파크의 구역을 선택하세요.');
  const need = (n: number) => {
    if (n > level) invalid('파크 Lv.' + n + '부터 쓸 수 있어요.');
  };
  const value = cmd.value;
  const raw = value as Record<string, unknown>;
  const record = (id: string) => e.records.find((r) => r.id === id) ?? invalid();
  const local = (id: string) => {
    const r = record(id);
    if (!r.home || !z.buildings.includes(r.home))
      invalid('이 구역에서 전시 중인 공룡을 골라주세요.');
    return r;
  };
  const program = async (v: unknown, zone: DesignZone) => {
    assertNormalParkOperation(ctx.park);
    if (!leaderId) invalid();
    return guest(leaderId)
      ? validateGuestProgram(v, ctx, zone, d)
      : await validateFieldProgram(v, ctx, zone, d);
  };
  const policy = policyState(ctx.park.growthJournal).active;
  switch (cmd.kind) {
    case 'add':
      if (d.zones.length >= limits.zones) invalid('구역 한도에 도달했어요.');
      d.zones.push({ id: randomUUID(), name: label(value), buildings: [] });
      break;
    case 'remove':
      if (d.zones.length === 1) invalid('한 구역은 남겨 주세요.');
      d.zones = d.zones.filter((o) => o !== z);
      if (d.link?.includes(z.id)) delete d.link;
      if (d.spotlight === z.id) delete d.spotlight;
      if (d.workshop) {
        d.workshop.plans = d.workshop.plans.filter((p) => p.zone !== z.id);
        if (d.workshop.outline?.zone === z.id) delete d.workshop.outline;
      }
      break;
    case 'zone': {
      if (
        !raw ||
        typeof raw.emblem !== 'string' ||
        !['leaf', 'sun', 'wave', 'peak'].includes(String(raw.emblem))
      )
        invalid();
      const ids = list(raw.buildings, e.buildings.length);
      if (
        ids.some(
          (id) =>
            !e.buildings.some((b) => b.id === id) ||
            d.zones.some((o) => o !== z && o.buildings.includes(id)),
        )
      )
        invalid('다른 구역에 묶인 시설은 먼저 빼 주세요.');
      z.name = label(raw.name);
      z.emblem = String(raw.emblem);
      z.buildings = ids;
      break;
    }
    case 'program':
      if (value === null) delete z.program;
      else z.program = await program(value, z);
      break;
    case 'workshop':
      d.workshop = await changeWorkshop(value, ctx, z, d);
      break;
    case 'sign':
    case 'lookout': {
      const face = cmd.kind === 'lookout';
      need(face ? 32 : 26);
      if (value === null) delete z[cmd.kind];
      else {
        if (typeof value !== 'string' || !local(value) || value.startsWith('f_') !== face)
          invalid();
        z[cmd.kind] = value;
      }
      break;
    }
    case 'spotlight':
      need(30);
      d.spotlight = value === null ? undefined : z.id;
      break;
    case 'pair': {
      need(31);
      const ids = list(value, 2, true);
      if (ids.length !== 0 && ids.length !== 2) invalid();
      const rows = ids.map(local);
      if (
        rows.length &&
        (rows.some((r) => !r.species) ||
          (ids[0] === ids[1] &&
            e.records.filter((r) => r.id.startsWith('f_') && r.home === rows[0].home).length < 2))
      )
        invalid('다른 개체나 같은 전시에서 보이는 자리 두 곳이 필요해요.');
      z.pair = ids;
      break;
    }
    case 'family':
    case 'notes':
    case 'origins': {
      const k = cmd.kind;
      need(k === 'notes' ? 33 : k === 'family' ? 38 : 41);
      const ids = list(value, 3);
      if (k === 'family' && ids.length && !relation(e.records, ids))
        invalid('부모 종과 자손, 같은 산지에서 알을 찾은 두 종 또는 한 개체를 골라 주세요.');
      if (k === 'notes' && ids.some((id) => !record(id) || id.startsWith('f_'))) invalid();
      if (
        k === 'origins' &&
        (ids.some((id) => !record(id).region || !record(id).species) ||
          new Set(ids.map((id) => record(id).region)).size !== ids.length)
      )
        invalid('한 산지에서 알을 회수한 보고서 하나씩 골라주세요.');
      d[k] = ids;
      break;
    }
    case 'future': {
      need(41);
      if (value === null) {
        delete z.future;
        break;
      }
      if (
        !raw ||
        typeof raw.home !== 'string' ||
        typeof raw.report !== 'string' ||
        !record(raw.report).species ||
        !record(raw.report).region ||
        !z.buildings.includes(raw.home) ||
        !e.buildings.some((b) => b.id === raw.home && b.typeId.startsWith('habitat-')) ||
        e.records.some((a) => a.home === raw.home && a.species)
      )
        invalid('빈 서식지와 알을 회수한 보고서를 골라 주세요.');
      z.future = { home: raw.home, report: raw.report };
      break;
    }
    case 'link': {
      need(40);
      const ids = list(value, 2, true);
      if (ids.length && (ids.length !== 2 || ids.some((id) => !d.zones.some((o) => o.id === id))))
        invalid();
      d.link = ids.length ? ids : undefined;
      break;
    }
    case 'compare':
      need(44);
      d.comparison =
        value === null
          ? undefined
          : {
              zone: z.id,
              buildings: [...z.buildings],
              at: ctx.now,
              counts: countTours(ctx.park.harborService, 0, z.buildings),
            };
      break;
    case 'festival':
      need(46);
      if (value === null) delete z.festival;
      else if (
        (value === 'species' && z.sign) ||
        (value === 'origin' && d.origins?.length) ||
        (value === 'lineage' && d.family?.length)
      )
        z.festival = String(value);
      else invalid('먼저 종 소개판이나 조사 지역, 계보를 정해 주세요.');
      break;
    case 'snapshot': {
      need(49);
      const album = (d.album ??= []);
      if (
        !Number.isInteger(value) ||
        Number(value) < 0 ||
        Number(value) > Math.min(album.length, 2)
      )
        invalid();
      album[Number(value)] = e.picture(d);
      break;
    }
    case 'store': {
      need(50);
      const presets = (d.presets ??= []);
      if (
        !raw ||
        !Number.isInteger(raw.slot) ||
        Number(raw.slot) < 0 ||
        Number(raw.slot) > Math.min(presets.length, 2)
      )
        invalid();
      d.plan = raw.plan ? label(raw.plan, 64) : undefined;
      presets[Number(raw.slot)] = { name: label(raw.name), layout: layout(d), policy: [...policy] };
      break;
    }
    case 'apply': {
      need(50);
      const p = (Number.isInteger(value) && d.presets?.[Number(value)]) || invalid();
      if (p.policy.join() !== policy.join())
        invalid('저장한 정책과 순서가 달라요. 운영 정책에서 변경 조건과 비용을 먼저 확인하세요.');
      if (
        p.layout.zones.some((o) => o.buildings.some((id) => !e.buildings.some((b) => b.id === id)))
      )
        invalid('없어진 시설이 있어요. 현재 시설로 새 운영안을 저장하세요.');
      const previous = new Map(d.zones.map((o) => [o.id, o.program]));
      Object.assign(
        d,
        {
          link: undefined,
          spotlight: undefined,
          family: undefined,
          notes: undefined,
          origins: undefined,
          plan: undefined,
        },
        structuredClone(p.layout),
      );
      for (const o of d.zones)
        if (o.program) {
          const requested = o.program;
          o.program = previous.get(o.id);
          o.program = await program(requested, o);
        }
      break;
    }
    default:
      invalid();
  }
  if (d.zones.filter((o) => o.program).length > limits.programs)
    invalid('지금 동시에 운영할 수 있는 구역은 ' + limits.programs + '곳이에요.');
  if (new Set(d.zones.map((o) => o.name)).size !== d.zones.length)
    invalid('서로 다른 구역 이름을 써 주세요.');
  prune(d, e);
  d.revision++;
}

@Injectable()
export class ParkDesignService {
  constructor(
    private prisma: PrismaService,
    private operations: ParkOperationsService,
  ) {}
  read(userId: string, change?: Change): Promise<DesignState> {
    return this.prisma.$transaction(
      async (tx) => {
        const { settledAt } = await this.operations.settleInTransaction(tx, userId, true);
        const park = await tx.park.findUniqueOrThrow({ where: { userId }, include: policyInclude });
        const leader = park.leaderId;
        if (!isParkLeaderId(leader) || park.level < 25)
          invalid('리더를 선택하고 파크 Lv.25에 도달하면 구역을 편집할 수 있어요.');
        const gold = (
          await tx.currency.findUniqueOrThrow({ where: { userId }, select: { gold: true } })
        ).gold;
        const ctx: PolicyContext = {
          park,
          tx,
          now: settledAt.getTime(),
          gold,
          ...policyPlan(park.growthJournal),
        };
        const j = journal(park.growthJournal);
        const e = await designEvidence(ctx);
        const design: ParkDesign = structuredClone(
          j.design ?? {
            revision: 0,
            zones: [{ id: 'z1', name: '초승달 만', buildings: e.buildings.map((b) => b.id) }],
          },
        );
        prune(design, e);
        if (change !== undefined) {
          await editDesign(ctx, design, e, change);
          j.design = design;
          await tx.park.update({
            where: { id: park.id },
            data: { growthJournal: asJournalJson(j) },
          });
          park.growthJournal = JSON.parse(JSON.stringify(j));
        }
        return {
          level: park.level,
          leader,
          design,
          policy: policyState(j).active,
          guest: guest(leader) ? await guestReport(ctx, design) : undefined,
          field: guest(leader) ? undefined : await fieldReport(ctx, design),
          workshop: await workshopReport(ctx, design),
          buildings: e.buildings,
          records: e.records,
          picture: e.picture(design),
          counts: countTours(
            park.harborService,
            design.comparison?.at ?? 0,
            design.comparison?.buildings,
          ),
        };
      },
      { timeout: 15000 },
    );
  }
}
@Controller('park/design')
@UseGuards(JwtAuthGuard)
export class ParkDesignController {
  constructor(private service: ParkDesignService) {}
  @Get() get(@CurrentUser('id') user: string) {
    return this.service.read(user);
  }
  @Put() update(@CurrentUser('id') user: string, @Body() change: Change) {
    return this.service.read(user, change);
  }
}
