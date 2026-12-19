import type { GuestProgram, GuestReport } from './design-guest.types';
import type { FieldProgram, FieldReport } from './design-field.types';
import type { DesignWorkshopData, WorkshopReport } from './design-workshop.types';

export type DesignZone = {
  id: string;
  name: string;
  emblem?: string;
  buildings: string[];
  program?: GuestProgram | FieldProgram;
  sign?: string;
  pair?: string[];
  lookout?: string;
  festival?: string;
  future?: { home: string; report: string };
};
export type DesignBuilding = { id: string; typeId: string; name: string; x: number; y: number };
export type DesignRecord = {
  id: string;
  name: string;
  detail: string;
  home?: string;
  region?: string;
  warning?: boolean;
  parents?: string[];
  species?: string;
};
export type DesignPicture = {
  at: number;
  buildings: DesignBuilding[];
  stars: string[];
  births: string[];
};
export type DesignCount = { n: number; miss: number; first: number; served: number; seen: number };
export type DesignComparison = {
  zone: string;
  buildings: string[];
  at: number;
  counts: Record<string, DesignCount>;
};
export type DesignLayout = {
  zones: DesignZone[];
  spotlight?: string;
  link?: string[];
  notes?: string[];
  family?: string[];
  origins?: string[];
  plan?: string;
};
export type ParkDesign = DesignLayout & {
  revision: number;
  workshop?: DesignWorkshopData;
  comparison?: DesignComparison;
  album?: DesignPicture[];
  presets?: { name: string; layout: DesignLayout; policy: number[] }[];
};
export type DesignState = {
  design: ParkDesign;
  level: number;
  leader: string;
  guest?: GuestReport;
  field?: FieldReport;
  workshop: WorkshopReport;
  buildings: DesignBuilding[];
  records: DesignRecord[];
  picture: DesignPicture;
  counts: Record<string, DesignCount>;
  policy: number[];
};
export type DesignCommand = { kind: string; zone: string; value: unknown };
