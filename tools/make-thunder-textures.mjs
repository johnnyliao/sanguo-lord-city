// Blue-white lightning textures for the 雷霆 (thunder) mutation look, src/client/mutationLooks.ts.
// Re-runs tools/make-lightning-textures.mjs (the violet lightning general's textures) with a cyan/blue outer glow instead of
// violet and another seed, writing to art-src/mutation/thunder/. The original tool and its output are left untouched.
// Usage: node tools/make-thunder-textures.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(here, '../art-src/mutation/thunder');
mkdirSync(outDir, { recursive: true });
let src = readFileSync(resolve(here, 'make-lightning-textures.mjs'), 'utf8');
const swap = (a, b) => {
  if (!src.includes(a)) throw new Error('pattern not found: ' + a);
  src = src.replace(a, b);
};
swap("const outDir = resolve(repoRoot, 'art-src/lightning');", `const outDir = ${JSON.stringify(outDir)};`);
swap('const SEED = 20261130;', 'const SEED = 20261218;');
swap('const MID_C = [170, 210, 255];', 'const MID_C = [150, 225, 255];');
swap('const OUTER_C = [150, 80, 255];', 'const OUTER_C = [40, 120, 255];');
const tmp = resolve(outDir, '_gen.mjs');
writeFileSync(tmp, src);
await import(pathToFileURL(tmp).href);
