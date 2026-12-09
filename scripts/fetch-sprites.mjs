// Downloads the PMD Collab sprites used by the test into public/sprites/
// and writes public/sprites/manifest.json + CREDITS.md.
// Run: npm run sprites
import { mkdir, writeFile } from 'node:fs/promises';
import { stepFrames } from './step-frames.mjs';

const BASE = 'https://raw.githubusercontent.com/PMDCollab/SpriteCollab/master';
const SPECIES = [
  { key: 'eevee', name: 'Eevee', id: '0133' },
  { key: 'zigzagoon', name: 'Zigzagoon', id: '0263' },
  { key: 'snorlax', name: 'Snorlax', id: '0143' },
  { key: 'munchlax', name: 'Munchlax', id: '0446' },
  { key: 'porygon', name: 'Porygon', id: '0137' },
  { key: 'rattata', name: 'Rattata', id: '0019' },
  { key: 'bidoof', name: 'Bidoof', id: '0399' },
  { key: 'kangaskhan', name: 'Kangaskhan', id: '0115' },
];
const WANT = ['Walk', 'Idle', 'Attack'];
// used when they exist (Faint is missing for some species; the game then plays Hurt instead)
const OPTIONAL = ['Hurt', 'Faint'];
// extra animations only some species use (Porygon's ranged attack plays Shoot: owner, 2026-12-07)
const EXTRA = { porygon: ['Shoot'] };

async function get(url, binary = false) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return binary ? Buffer.from(await r.arrayBuffer()) : r.text();
}

function parseAnims(xml) {
  const anims = {};
  for (const m of xml.matchAll(/<Anim>([\s\S]*?)<\/Anim>/g)) {
    const b = m[1];
    const tag = (t) => (b.match(new RegExp(`<${t}>([^<]*)</${t}>`)) || [])[1];
    const name = tag('Name');
    anims[name] = {
      copyOf: tag('CopyOf'),
      fw: +tag('FrameWidth') || 0,
      fh: +tag('FrameHeight') || 0,
      hit: tag('HitFrame') !== undefined ? +tag('HitFrame') : undefined,
      durations: [...b.matchAll(/<Duration>(\d+)<\/Duration>/g)].map((d) => +d[1]),
    };
  }
  return anims;
}

const names = {};
for (const line of (await get(`${BASE}/credit_names.txt`)).split('\n')) {
  const [name, id, contact] = line.split('\t');
  if (id) names[id.trim()] = { name: name.trim(), contact: (contact || '').trim() };
}

const manifest = {};
const credits = [];
for (const s of SPECIES) {
  const dir = `public/sprites/${s.key}`;
  await mkdir(dir, { recursive: true });
  const xml = await get(`${BASE}/sprite/${s.id}/AnimData.xml`);
  const shadow = +(xml.match(/<ShadowSize>(\d+)<\/ShadowSize>/) || [0, 1])[1];
  const all = parseAnims(xml);
  const entry = { name: s.name, id: s.id, shadow, anims: {} };
  for (const want of [...WANT, ...OPTIONAL, ...(EXTRA[s.key] ?? [])]) {
    let a = all[want];
    let src = want;
    while (a && a.copyOf) { src = a.copyOf; a = all[src]; }
    if (!a && !WANT.includes(want)) continue;
    if (!a) throw new Error(`${s.name} has no ${want}`);
    const file = `${src}-Anim.png`;
    await writeFile(`${dir}/${file}`, await get(`${BASE}/sprite/${s.id}/${file}`, true));
    // the Shadow sheet marks where the Pokémon stands in every frame (the game anchors frames on it)
    const shadowFile = `${src}-Shadow.png`;
    await writeFile(`${dir}/${shadowFile}`, await get(`${BASE}/sprite/${s.id}/${shadowFile}`, true));
    entry.anims[want.toLowerCase()] = { file, shadowFile, fw: a.fw, fh: a.fh, hit: a.hit, durations: a.durations };
  }
  // portrait (the HUD's selection panel): Normal emotion, 40×40
  await writeFile(`${dir}/portrait.png`, await get(`${BASE}/portrait/${s.id}/Normal.png`, true));
  entry.portrait = 'portrait.png';
  manifest[s.key] = entry;
  const prow = (await get(`${BASE}/portrait/${s.id}/credits.txt`)).trim().split('\n').map((l) => l.split('\t'));
  let portrait = { author: 'unknown', license: 'unknown' };
  for (const r of prow) if (r[2] === 'CUR' && (r[4] || '').split(',').includes('Normal')) portrait = { author: r[1], license: r[3] };
  // credits.txt: date \t author \t CUR|OLD \t license \t anims
  const rows = (await get(`${BASE}/sprite/${s.id}/credits.txt`)).trim().split('\n').map((l) => l.split('\t'));
  const used = {};
  for (const r of rows) {
    if (r[2] !== 'CUR') continue;
    const anims = (r[4] || '').split(',');
    for (const w of [...WANT, ...OPTIONAL, ...(EXTRA[s.key] ?? [])]) if (anims.includes(w)) used[w] = { author: r[1], license: r[3] };
  }
  credits.push({ s, used, rows, portrait, prow });
}
await writeFile('public/sprites/manifest.json', JSON.stringify(manifest, null, 1));
// attack timings for the simulation (it can't read sprites): seconds to the hit frame and the whole animation
const anim = { _source: 'Written by scripts/fetch-sprites.mjs from the PMD AnimData (frame durations are 1/60 s).' };
const secs = (a, upTo) => a.durations.slice(0, upTo).reduce((x, y) => x + y, 0) / 60;
for (const [key, e] of Object.entries(manifest)) {
  anim[key] = {};
  for (const name of ['attack', 'shoot']) {
    const a = e.anims[name];
    // hitEndSec: when the hit frame ends (Porygon's Shoot marks its hit before a long charge-up frame)
    if (a) anim[key][name] = { hitSec: secs(a, a.hit ?? 0), hitEndSec: secs(a, (a.hit ?? 0) + 1), totalSec: secs(a, a.durations.length) };
  }
}
await writeFile('src/data/anim.json', JSON.stringify(anim, null, 2) + '\n');
// walk step frames, estimated from the Walk sheets (owner, 2026-12-08)
stepFrames();

const who = (id) => {
  if (id === 'CHUNSOFT') return 'Spike Chunsoft';
  const n = names[id];
  return n ? `${n.name}${n.contact ? ` (${n.contact})` : ''}` : id;
};
const lic = (l) => ({
  Unspecified: 'Official game sprite (see note)',
  CC_BY_NC_4: 'CC BY-NC 4.0',
  PMDCollab_1: 'PMD Collab license (CC BY-NC 4.0 terms: credit, non-commercial)',
  PMDCollab_2: 'PMD Collab license (CC BY-NC 4.0 terms: credit, non-commercial)',
}[l] || l);

let md = `# Credits\n\nPokémon sprites come from the [PMD Collab SpriteCollab](https://github.com/PMDCollab/SpriteCollab) repository ([sprites.pmdcollab.org](https://sprites.pmdcollab.org/)). The PMD Collab asks that every artist is credited. Fan-made sprites there are shared under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) (credit required, non-commercial only). Sprites marked as official are ripped from the Pokémon Mystery Dungeon games and belong to their owners.\n\nPokémon and all related names and characters belong to Nintendo, The Pokémon Company and GAME FREAK. This is a personal, non-commercial fan test.\n\n## Sprites used\n\nEach animation also has a \`-Shadow.png\` sheet from the same set (it marks where the Pokémon stands in each frame); it has the same artist and license as its animation.\n\n| Pokémon | SpriteCollab ID | Animation | Artist | License |\n| --- | --- | --- | --- | --- |\n`;
for (const { s, used, portrait } of credits) {
  for (const w of [...WANT, ...OPTIONAL, ...(EXTRA[s.key] ?? [])]) {
    if (!manifest[s.key].anims[w.toLowerCase()]) continue;
    const u = used[w] || { author: 'unknown', license: 'unknown' };
    md += `| ${s.name} | ${s.id} | ${w} | ${who(u.author)} | ${lic(u.license)} |\n`;
  }
  md += `| ${s.name} | ${s.id} | Portrait (Normal) | ${who(portrait.author)} | ${lic(portrait.license)} |\n`;
}
md += `\n**Note on official sprites:** animations credited to Spike Chunsoft are original Pokémon Mystery Dungeon sprites (credited in SpriteCollab to CHUNSOFT, license "Unspecified"). These are © Nintendo / Creatures / GAME FREAK / Spike Chunsoft, not CC-licensed, and are used here only for a personal, non-commercial fan project. Every fan-made animation and portrait used is named with its artist in the table above; fan-made animations on the same sheets that the game does not use are listed below with their artists.\n`;
md += `\n## Full credit history of each sprite sheet\n\nCopied from each sprite's \`credits.txt\` in SpriteCollab (date, artist, current/old, license, animations).\n`;
for (const { s, rows, prow } of credits) {
  md += `\n### ${s.name} (${s.id})\n\n`;
  for (const r of rows) md += `- ${r[0].slice(0, 10)}: ${who(r[1])}, ${r[2]}, ${lic(r[3])}: ${r[4]}\n`;
  md += `\nPortraits:\n\n`;
  for (const r of prow) md += `- ${r[0].slice(0, 10)}: ${who(r[1])}, ${r[2]}, ${lic(r[3])}: ${r[4]}\n`;
}
md += `\n## Other art\n\nAll terrain, props, buildings and UI art is original and generated in code for this test (\`src/packs/\`, \`src/gpu/\`, \`src/models/\`, \`src/render/\`). No outside tile sets or images are used. The buildings are original designs in a rustic fantasy village style. The two altars are simplified original models based on screenshots of the Temple of Sinnoh / Spear Pillar and the Snowpoint Temple (*Pokémon Legends: Arceus*, BDSP); no game assets are copied.\n\nSome buildings carry a Poké Ball emblem (flags, the Pokémon Center door sign, banners, the gate plaques) at the owner's request. The Poké Ball is a trademark of Nintendo / The Pokémon Company, fine for a personal fan project; swap it before any public release (see the IP note in the wiki's Open Questions).\n`;
md += `\n## Fonts\n\n- **Galmuri 9** (Korean text): by Lee Minseo (quiple), [github.com/quiple/galmuri](https://github.com/quiple/galmuri), SIL Open Font License 1.1. Bundled in \`public/fonts/galmuri/\` with its license (\`OFL.txt\`).\n- **Pixelify Sans** and **Jersey 15** (English text): Google Fonts, SIL Open Font License 1.1, loaded from fonts.google.com.\n`;
await writeFile('CREDITS.md', md);
console.log('ok', Object.keys(manifest).join(', '));
