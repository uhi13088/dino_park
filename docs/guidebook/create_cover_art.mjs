// The archived print tools use the same current cover as the web edition.
import { copyFileSync, mkdirSync } from 'node:fs';
const dir = new URL('./artwork/', import.meta.url);
mkdirSync(dir, { recursive: true });
copyFileSync(
  new URL('../playbook/guide/crescent-bay.png', import.meta.url),
  new URL('park-cover.png', dir),
);
