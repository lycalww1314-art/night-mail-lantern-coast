// Night Mail — Lantern Coast, handed in (Node 22, standard library only).
// The game is this directory's game/ folder: plain static files a desktop
// browser loads offline — a hand-written WebGL night coast, a cream-and-red
// mail plane, three sorties (lantern ring route, parcel drops, crosswind
// landing) plus free flight, a glass-cockpit HUD and procedural audio,
// with no library and no network request. This program copies game/ and
// screenshots/ to /output and writes /output/dossier.json, the summary
// the judge reads, with the vendored make.fun library.
//
// Serve it locally with `node serve.ts`, then open http://localhost:8080.
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { closeSync, lstatSync, openSync, readdirSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';
import { DOSSIER_MAX_BYTES, DOSSIER_MAX_IMAGES, DossierError, GAME_PATH_MAX_BYTES, INDEX_HTML_MAX_BYTES, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });

// The scorer's own caps: only text_max_bytes shapes the bytes; the others
// refuse an entry the scorer would refuse (more than 4 screenshots or one
// over 256 KiB; more than 993 files in game/ or 48 MiB of game files).
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};
try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
  const shots = readdirSync(join(out, 'screenshots')).filter((n) => !n.startsWith('.'));
  console.log(`Night Mail: dossier written with ${shots.length} screenshots (${shots.join(', ')})`);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(refusalReport(out, 'game', caps, err));
  process.exitCode = 1;
}

// ---- dossier refusals: this block is the same in every make.fun game kit ----

/** Every refusal buildDossier would make of `dir` under `caps`, one line each. */
function refusalReport(dir: string, root: string, caps: DossierCaps, first: DossierError): string {
  const lines = [`dossier refused: ${first.message}`];
  const seen = new Set<string>([first.message]);
  const push = (line: string) => { if (!seen.has(line)) { seen.add(line); lines.push(line); } };
  const cap = (what: string, measured: number, limit: number, unit: string) => {
    if (measured > limit) push(`dossier cap: ${what} is ${measured} ${unit}, over the cap of ${limit} ${unit}`);
  };
  const walk = (rel: string): { files: number; bytes: number } => {
    let files = 0, bytes = 0;
    let names: string[] = [];
    try { names = readdirSync(join(dir, rel)); } catch { return { files, bytes }; }
    for (const name of names) {
      if (name.startsWith('.')) continue;
      const child = rel ? `${rel}/${name}` : name;
      let st;
      try { st = lstatSync(join(dir, child)); } catch { continue; }
      if (st.isDirectory()) {
        const sub = walk(child);
        files += sub.files; bytes += sub.bytes;
      } else if (st.isFile()) {
        files++; bytes += st.size;
        if (rel === root || child.startsWith(`${root}/`)) {
          cap(`path ${child}`, Buffer.byteLength(child), caps.game_path_max_bytes, 'bytes');
        }
        if (child === `${root}/index.html`) {
          cap('index.html', st.size, INDEX_HTML_MAX_BYTES, 'bytes');
        }
      }
    }
    return { files, bytes };
  };
  const game = walk(root);
  cap(`${root}/ file count`, game.files, caps.game_max_files, 'files');
  cap(`${root}/ total size`, game.bytes, caps.game_max_bytes, 'bytes');
  let shots: string[] = [];
  try { shots = readdirSync(join(dir, 'screenshots')).filter((n) => !n.startsWith('.')); } catch { /* none */ }
  cap('screenshot count', shots.length, caps.screenshots.max, 'images');
  for (const name of shots) {
    const path = join(dir, 'screenshots', name);
    let size = 0;
    try { size = lstatSync(path).size; } catch { continue; }
    cap(`screenshots/${name}`, size, caps.screenshots.max_bytes, 'bytes');
    const fd = openSync(path, 'r');
    const head = Buffer.alloc(8);
    readSync(fd, head, 0, 8, 0);
    closeSync(fd);
    const isPng = head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const isJpeg = head[0] === 0xff && head[1] === 0xd8;
    if (!isPng && !isJpeg) push(`dossier: screenshots/${name} is not a PNG or JPEG image`);
  }
  cap('dossier.json', DOSSIER_MAX_BYTES, DOSSIER_MAX_BYTES, 'bytes');
  if (shots.length > DOSSIER_MAX_IMAGES) {
    push(`dossier cap: ${shots.length} screenshots, over the cap of ${DOSSIER_MAX_IMAGES} images`);
  }
  return lines.join('\n');
}
