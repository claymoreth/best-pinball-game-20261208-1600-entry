// NEON ABYSS — The Last Light. Entry builder (Stage 2).
// Node 22, standard library only, erasable TypeScript: run as
// `node main.ts` with no flags, no build, no install.
//
// Copies game/ and screenshots/ into the output directory, then writes
// /output/dossier.json with buildDossier from the kit's vendor copy.
// On a gate refusal (DossierError) it prints the refusal and exits 1.

import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError } from './vendor/makefun-game.ts';

// The gate caps the scorer passes to buildDossier (gate.json keys).
const CAPS = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
};

const HERE = dirname(fileURLToPath(import.meta.url));
const OUTPUT = resolve(process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

// Copy one tree (files + directories) into the output directory.
// A symbolic link is refused: the gate refuses one in game/ too.
function copyTree(src, dst) {
  let files = 0;
  let bytes = 0;
  for (const name of readdirSync(src)) {
    const from = join(src, name);
    const to = join(dst, name);
    const st = lstatSync(from);
    if (st.isSymbolicLink()) {
      throw new Error(`refusing symbolic link: ${from}`);
    }
    if (st.isDirectory()) {
      mkdirSync(to, { recursive: true });
      const sub = copyTree(from, to);
      files += sub.files;
      bytes += sub.bytes;
    } else if (st.isFile()) {
      copyFileSync(from, to);
      files += 1;
      bytes += st.size;
    }
  }
  return { files, bytes };
}

function main() {
  const gameDir = join(HERE, 'game');
  const shotsDir = join(HERE, 'screenshots');
  if (!existsSync(gameDir)) throw new Error(`missing game/ directory: ${gameDir}`);
  if (!existsSync(shotsDir)) throw new Error(`missing screenshots/ directory: ${shotsDir}`);

  mkdirSync(join(OUTPUT, 'game'), { recursive: true });
  mkdirSync(join(OUTPUT, 'screenshots'), { recursive: true });

  const game = copyTree(gameDir, join(OUTPUT, 'game'));
  const shots = copyTree(shotsDir, join(OUTPUT, 'screenshots'));

  const dossier = buildDossier(OUTPUT, CAPS);
  writeFileSync(join(OUTPUT, 'dossier.json'), dossier);
  const sha = createHash('sha256').update(dossier).digest('hex');

  console.log(`NEON ABYSS build complete.`);
  console.log(`output: ${OUTPUT}`);
  console.log(`game: ${game.files} files, ${game.bytes} bytes`);
  console.log(`screenshots: ${shots.files} files, ${shots.bytes} bytes`);
  console.log(`dossier.json: ${dossier.length} bytes, sha256 ${sha}`);
}

try {
  main();
} catch (err) {
  if (err instanceof DossierError) {
    console.error(`DossierError [${err.limit ?? 'unknown'}]: ${err.message}`);
  } else {
    console.error(`build failed: ${err instanceof Error ? err.message : err}`);
  }
  process.exit(1);
}
