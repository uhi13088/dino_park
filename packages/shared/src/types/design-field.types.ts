import type { RepeatSynthesisFocus } from './repeat-synthesis.types';

export type FieldProgram = FieldChoice & { other?: FieldChoice };
export type FieldChoice =
  | {
      kind: 'leo';
      target: string;
      found: string;
      missed: string;
      reports: string[];
      regions: string[];
      goal: 'species' | 'material';
    }
  | {
      kind: 'ines';
      parents: string[];
      focus: RepeatSynthesisFocus;
      samples: string[];
      method: 'explore' | 'restore';
    }
  | {
      kind: 'nadia';
      jobs: string[];
      finish?: 'wood' | 'stone';
      plant?: string;
      priority: 'ready' | 'protect';
    }
  | {
      kind: 'yujin';
      stops: string[];
      full?: string;
      travel: 'walk' | 'shuttle';
      trips?: { id: string; depart: number; end: number; distance: number }[];
    };

export type FieldOption = { id: string; name: string; detail?: string };
export type FieldJourney = FieldOption & { gold: number; fuel: number; region: string };
export type FieldReport = {
  zones: {
    id: string;
    notes: string[];
    title: string;
    marks?: { id: string; text: string }[];
    next?: string[];
  }[];
  species?: FieldOption[];
  reports?: FieldOption[];
  scouts?: (FieldOption & {
    after: string;
    targets: string[];
    routes: FieldJourney[];
    hold?: string;
  })[];
  funds?: {
    balance: number;
    available: number;
    protectedGold: number;
    committed: number;
    target?: string;
    fuel?: number;
    refund?: number;
    fuelRefund?: number;
  };
  samples?: FieldOption[];
  jobs?: FieldOption[];
  plants?: FieldOption[];
  stops?: FieldOption[];
  spare?: number;
};
