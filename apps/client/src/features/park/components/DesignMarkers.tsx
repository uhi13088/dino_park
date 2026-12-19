import type { RefObject } from 'react';
import type { DesignState, DesignZone } from '@dino-park/shared';
import type { GameEngine } from '@/game/engine/GameEngine';
import { gridToScreen } from '@/game/engine/IsometricGrid';
import { leaderPlaces } from '../design-api';
import { useDesign } from './ParkDesign';
import { useParkMapPin } from './useParkMapPin';

type Props = {
  engine: GameEngine;
  mapRef: RefObject<HTMLDivElement>;
  open: (id: string, n: number) => void;
};
type Pin = {
  x: number;
  y: number;
  zone: string;
  feature: number;
  lines: string[];
  finish?: string;
};
function Marker({ pin, engine, mapRef, open }: Props & { pin: Pin }) {
  const p = gridToScreen(pin.x, pin.y);
  const ref = useParkMapPin<HTMLButtonElement>(engine, mapRef, p.x, p.y, 84, 0.46);
  return (
    <button
      type="button"
      className="design-marker"
      data-finish={pin.finish}
      title={pin.lines.join('\n')}
      ref={ref}
      onClick={() => open(pin.zone, pin.feature)}
      hidden
    >
      {pin.lines[0]}
      {pin.lines.length > 1 ? ' +' + (pin.lines.length - 1) : ''}
    </button>
  );
}
export function festival(s: DesignState, z: DesignZone) {
  const record = (id?: string) => s.records.find((r) => r.id === id);
  if (z.festival === 'species') return record(z.sign)?.name;
  if (z.festival === 'origin') return record(s.design.origins?.[0])?.region;
  if (z.festival === 'lineage') return s.design.family?.map((id) => record(id)?.name).join(' · ');
}
export function designSigns(s: DesignState) {
  const d = s.design;
  const pins = new Map<string, Pin>();
  if (!d.revision) return [];
  const rec = (id?: string) => s.records.find((r) => r.id === id);
  const gate = s.buildings.find((b) => b.typeId === 'operation-entrance-gate');
  for (const z of d.zones) {
    const mark = (
      home: string | undefined,
      line: string,
      feature: number,
      finish?: string,
      point?: string,
    ) => {
      const b = s.buildings.find((i) => i.id === home);
      if (!b || !line) return;
      const road = s.workshop.roads;
      const dist = (p: { x: number; y: number }) => Math.hypot(p.x - b.x, p.y - b.y);
      const pos = point?.split(',').map(Number);
      const target = pos
        ? { x: pos[0], y: pos[1] }
        : b === gate || finish
          ? b
          : road.reduce((a, p) => (dist(p) < dist(a) ? p : a), road[0] ?? b);
      if (!point && dist(target) > 8) return;
      const key = target.x + ',' + target.y;
      const pin = pins.get(key) ?? {
        x: target.x,
        y: target.y,
        zone: z.id,
        lines: [],
        feature,
        finish,
      };
      if (!pin.lines.includes(line)) pin.lines.push(line);
      pins.set(key, pin);
    };
    const sign = rec(z.sign);
    const theme = festival(s, z);
    if (d.spotlight === z.id || theme)
      mark(
        gate?.id,
        theme ? '축제 · ' + theme : z.name + ' · ' + (sign?.name ?? leaderPlaces[s.leader]),
        theme ? 46 : 30,
      );
    if (theme) mark(sign?.home ?? z.buildings[0], '축제 · ' + theme, 46);
    if (sign) mark(sign.home, sign.name, 26);
    if (z.future) mark(z.future.home, '계획 · ' + (rec(z.future.report)?.name ?? ''), 41);
    if (z.lookout)
      mark(rec(z.lookout)?.home, '조용히 관찰', 32, undefined, z.lookout.split('_').at(-1));
    if (z.pair?.length === 2)
      z.pair.forEach((id, i) => {
        const a = rec(id),
          b = rec(z.pair?.[1 - i]);
        const face =
          z.pair?.[0] === z.pair?.[1]
            ? s.records
                .filter((r) => r.home === a?.home && r.id.startsWith('f_'))
                [i]?.id.split('_')
                .at(-1)
            : undefined;
        if (b) mark(a?.home, (i ? '이전 · ' : '다음 · ') + b.name, 31, undefined, face);
      });
    if (z.program?.kind === 'nadia' && z.program.plant)
      mark(
        z.program.plant,
        z.program.finish === 'wood' ? '목재 가공' : '석재 가공',
        1,
        z.program.finish,
      );
    for (const m of s.field?.zones.find((o) => o.id === z.id)?.marks ?? []) mark(m.id, m.text, 1);
    for (const p of s.workshop.previews.filter(
      (p) => p.zone === z.id && p.feature === 43 && !p.issue && p.path?.length,
    )) {
      const a = p.path![0];
      mark(
        z.buildings.find((id) => s.workshop.plots.some((b) => b.habitat && b.id === id)),
        p.slot ? '긴 길' : '짧은 길',
        43,
        undefined,
        a.x + ',' + a.y,
      );
    }
    if (z.program || z.emblem)
      mark(
        sign?.home ??
          z.buildings.find((id) => s.workshop.plots.some((b) => b.habitat && b.id === id)),
        z.name,
        25,
      );
  }
  for (const [n, list] of [
    [33, d.notes],
    [38, d.family],
    [41, d.origins],
  ] as const) {
    for (const id of list ?? []) {
      const r = rec(id);
      if (!r) continue;
      const entry = recHome(r.species, r.home);
      const b = s.buildings.find((b) => b.id === entry?.home) ?? gate;
      if (!b) continue;
      const key = b.x + ',' + b.y;
      const zone = d.zones.find((z) => z.buildings.includes(b.id)) ?? d.zones[0];
      const pin = pins.get(key) ?? {
        x: b.x,
        y: b.y,
        zone: zone.id,
        lines: [] as string[],
        feature: n,
      };
      pin.lines.push(
        (n === 41 ? r.region + ' → ' : n === 38 ? '계보 · ' : '노트 · ') + (entry?.name ?? r.name),
      );
      pins.set(key, pin);
    }
  }
  function recHome(species?: string, home?: string) {
    return s.records.find(
      (a) => species && a.species === species && a.home && (!home || home === a.home),
    );
  }
  return [...pins.values()];
}
export function DesignMarkers(props: Props) {
  const { data } = useDesign(true);
  return (
    <>{data && designSigns(data).map((p) => <Marker key={p.x + ',' + p.y} pin={p} {...props} />)}</>
  );
}
export function DesignCover() {
  const { data } = useDesign(true);
  const themes = data?.design.zones.map((z) => festival(data, z)).filter(Boolean);
  return themes?.length ? (
    <strong className="design-cover">축제 특별전 · {themes.join(' / ')}</strong>
  ) : null;
}
