// expo-file-system. Normally nothing on the simulator's path may use it (it throws, like unavailable.mjs).
// The restore check (SIM_FILES_DIR set) gets a small real version: restore.ts copies the database to
// File(Paths.document, 'before-restore.db') before replacing it, so File needs uri / exists / delete.
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { Directory as NoDirectory } from './unavailable.mjs';

const dir = process.env.SIM_FILES_DIR;
const fail = (what) => {
  throw new Error(`${what} is not available in the simulator (phone files). Add a fake for the code that reached it.`);
};

export class File {
  constructor(parent, name) {
    if (!dir) fail('new File');
    if (parent?.uri !== `file://${dir}`) fail(`File outside Paths.document (${parent?.uri})`);
    this.path = join(dir, name);
  }
  get uri() {
    return `file://${this.path}`;
  }
  get exists() {
    return existsSync(this.path);
  }
  delete() {
    rmSync(this.path);
  }
}

export const Paths = new Proxy({}, {
  get: (_t, prop) => {
    if (prop === 'then' || typeof prop === 'symbol') return undefined;
    if (prop === 'document' && dir) return { uri: `file://${dir}` };
    return fail(`Paths.${String(prop)}`);
  },
});
export const Directory = NoDirectory;
export default { File, Paths, Directory };
