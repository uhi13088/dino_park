import type { DesignState, DesignZone, DesignCommand } from '@dino-park/shared';
export type DesignToolProps = {
  state: DesignState;
  zone: DesignZone;
  feature: number;
  save: (cmd: DesignCommand) => void;
  busy: boolean;
  go: (action: string, id?: string) => void;
  reload: () => void;
};
