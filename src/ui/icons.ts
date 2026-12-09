// Small pixel icons for the HUD, drawn in code (no image files): command card, padlock, resources.
// Each icon is a grid of palette letters; '.' is clear. Rendered once to a data URL, shown pixelated.
const PAL: Record<string, string> = {
  K: '#303040', W: '#f8f8f8', R: '#e04848', r: '#a02830', B: '#5088e8', b: '#2850a0', G: '#b0b0b8', g: '#6c6c78',
  Y: '#f8d038', y: '#c08818', N: '#a06830', P: '#b058d8', L: '#58c048', l: '#308828', O: '#f89030',
};

const ICONS: Record<string, string[]> = {
  wrench: [
    '........KKK.', '.......KGGK.', '......KGWK..', '..K...KGK.KK', '.KGK..KGGKGK', '..KGKKGGGGK.',
    '...KGGGGKK..', '..KGGGGK....', '.KGGGKK.....', 'KGGGK.......', 'KGGK........', '.KK.........',
  ],
  move: [
    '....KKKKKKK.', '....KLLLLLK.', '.....KKLLLK.', '....KKLLLLK.', '...KKLLLKLK.', '..KKLLLK.KK.',
    '.KKLLLK.....', 'KKLLLK......', 'KLLLK.......', 'KLLK........', 'KKKK........', '............',
  ],
  // Move only (G): the move arrow in blue
  moveOnly: [
    '....KKKKKKK.', '....KBBBBBK.', '.....KKBBBK.', '....KKBBBBK.', '...KKBBBKBK.', '..KKBBBK.KK.',
    '.KKBBBK.....', 'KKBBBK......', 'KBBBK.......', 'KBBK........', 'KKKK........', '............',
  ],
  stop: [
    '............', '...KKKKKK...', '..KRRRRRRK..', '.KRRRRRRRRK.', 'KRRRRRRRRRRK', 'KRWWWWWWWWRK',
    'KRWWWWWWWWRK', 'KRRRRRRRRRRK', '.KRRRRRRRRK.', '..KRRRRRRK..', '...KKKKKK...', '............',
  ],
  attack: [
    '..........KK', '.........KWK', '........KWGK', '.......KWGK.', '..K...KWGK..', '..KK.KWGK...',
    '...KKWGK....', '...KYKK.....', '..KNKKK.....', '.KNK..KK....', 'KNK.........', 'KK..........',
  ],
  hold: [
    '.KKKKKKKKKK.', 'KBBBBBBBBBBK', 'KBWWBBBBbbBK', 'KBWBBBBBbbBK', 'KBBBBBBBbbBK', 'KBBBBBBBbbBK',
    '.KBBBBBBbBK.', '.KBBBBBbbBK.', '..KBBBBbBK..', '...KBBbBK...', '....KBBK....', '.....KK.....',
  ],
  patrol: [
    '...KKKKK....', '..KYYYYYK...', '.KYKKKKKYK..', '.KYK...KYKK.', '.KYK..KYYYYK', '.KYK...KYYK.',
    '.KYK....KK..', 'KYYYYK..KYK.', '.KYYK...KYK.', '..KK.KKKKYK.', '....KYYYYK..', '.....KKKK...',
  ],
  lock: [
    '....KKKK....', '...KGGGGK...', '..KGK..KGK..', '..KGK..KGK..', '.KKKKKKKKKK.', '.KYYYYYYYYK.',
    '.KYYYKKYYYK.', '.KYYYKKYYYK.', '.KYYYYKYYYK.', '.KyyyyyyyyK.', '.KKKKKKKKKK.', '............',
  ],
  berry: [
    '......LL....', '.....LLK....', '....KKK.....', '..KKBBBKK...', '.KBWBBBBBK..', '.KBWBBBBBK..',
    'KBBBBBBBBbK.', 'KBBBBBBBbbK.', '.KBBBBBbbK..', '.KBbbbbbbK..', '..KKbbbKK...', '....KKK.....',
  ],
  stone: [
    '............', '....KKKK....', '...KGGWGKK..', '..KGGWWGGGK.', '.KGGGGGGGgK.', '.KGGGGGGggK.',
    'KGGGGGGgggK.', 'KgGGGGGgggK.', 'KggGGGggggK.', '.KgggggggK..', '..KKKKKKK...', '............',
  ],
  mega: [
    '....KKKK....', '..KKPPPPKK..', '.KPWWPPPPPK.', '.KPWPPYYPPK.', 'KPPPPYPPYPPK', 'KPPPYPPPPYPK',
    'KPPYPPPPYPPK', 'KPPPYYPYPPPK', '.KPPPPYPPPK.', '.KPPPPPPPPK.', '..KKPPPPKK..', '....KKKK....',
  ],
  // ---------- command card (2.1) ----------
  gather: [
    '.....LL.....', '....KBBK....', '...KBWBBK...', '..KKKKKKKK..', '.KNyNyNyNyK.', '.KyNyNyNyNK.',
    '.KNyNyNyNyK.', '..KyNyNyNK..', '..KNyNyNyK..', '...KKKKKK...', '............', '............',
  ],
  returnCargo: [
    '....KYYK....', '....KYYK....', '..KKKYYKKK..', '...KYYYYK...', '....KYYK....', '.....KK.....',
    '.KKKKKKKKKK.', '.KNNNNNNNNK.', '.KNyyyyyyNK.', '.KNNNNNNNNK.', '.KKKKKKKKKK.', '............',
  ],
  release: [
    '.....KK.....', '....KYYK....', '...KYYYYK...', '..KKKYYKKK..', '....KYYK....', '....KYYK....',
    '.KKKKKKKKKK.', '.KNNNNNNNNK.', '.KNyyyyyyNK.', '.KNNNNNNNNK.', '.KKKKKKKKKK.', '............',
  ],
  reinforce: [
    '............', '....KKKK....', '....KLLK....', '....KLLK....', '.KKKKLLKKKK.', '.KLLLLLLLLK.',
    '.KlllLLlllK.', '.KKKKLLKKKK.', '....KLLK....', '....KllK....', '....KKKK....', '............',
  ],
  heal: [
    '...KKKKKK...', '..KWWWWWWK..', '.KWWWRRWWWK.', 'KWWWWRRWWWWK', 'KWRRRRRRRRWK', 'KWRRRRRRRRWK',
    'KWWWWRRWWWWK', 'KWWWWRRWWWWK', '.KWWWRRWWWK.', '..KWWWWWWK..', '...KKKKKK...', '............',
  ],
  evolve: [
    '.....KK.....', '....KWWK....', '...KWYYWK...', '..KWYKKYWK..', '..KKK..KKK..', '.....KK.....',
    '....KWWK....', '...KWYYWK...', '..KWYKKYWK..', '..KKK..KKK..', '............', '............',
  ],
  build: [
    '............', '.KKKKKK.....', 'KGGGGGGK....', 'KGWWGGGGK...', '.KKKKNNKK...', '.....KNNK...',
    '......KNNK..', '.......KNNK.', '........KNNK', '.........KNK', '..........K.', '............',
  ],
  shelter: [
    '.....KK.....', '....KRRK....', '...KRRRRK...', '..KRRRRRRK..', '.KRRRRRRRRK.', 'KKKKKKKKKKKK',
    '.KWWWWWWWWK.', '.KWWKKKWWWK.', '.KWWKNKWWWK.', '.KWWKNKWWWK.', '.KKKKKKKKKK.', '............',
  ],
  house: [
    '.....KK.....', '....KccK....', '...KccccK...', '..KccccccK..', '.KccccccccK.', 'KKddddddddKK',
    '.KWWWWWWWWK.', '.KWKKWWKKWK.', '.KWKBWWKBWK.', '.KWWWWWWWWK.', '.KKKKKKKKKK.', '............',
  ],
  skill: [
    '.....KK.....', '.....KcK....', '....KccK....', 'KKKKccccKKKK', 'KccccWWccccK', '.KcccWWcccK.',
    '..KccccccK..', '..KccKKccK..', '.KccK..KccK.', '.KKK....KKK.', '............', '............',
  ],
  tierUp: [
    '.....KK.....', '....KLLK....', '...KLLLLK...', '..KLLLLLLK..', '.KKKKLLKKKK.', '....KLLK....',
    '....KLLK....', '....KllK....', '.KKKKKKKKKK.', '.KYYYYYYYYK.', '.KKKKKKKKKK.', '............',
  ],
  rally: [
    '.KK.........', '.KWKKKK.....', '.KWKRRRKKK..', '.KWKRRRRRRK.', '.KWKRRRRRRK.', '.KWKrRRRRRK.',
    '.KWKKKrrrKK.', '.KWK...KKK..', '.KWK........', '.KWK........', 'KKKKK.......', '............',
  ],
  research: [
    '....KKKK....', '....KWGK....', '....KWGK....', '....KWGK....', '...KWWGGK...', '..KWWWGGGK..',
    '.KBBBBBBBbK.', '.KBWBBBBBbK.', '.KBBBBBBbbK.', '..KbbbbbbK..', '...KKKKKK...', '............',
  ],
  classUp: [
    '.KKKKKKKKKK.', '.KOOOOOOOOK.', '.KOOOKKOOOK.', '.KOOKYYKOOK.', '.KOKYYYYKOK.', '.KKYYKKYYKK.',
    '.KOKKOOKKOK.', '..KOOOOOOK..', '..KOOOOOOK..', '...KOOOOK...', '....KOOK....', '.....KK.....',
  ],
  shard: [
    '.....K......', '....KWK.....', '....KWcK....', '...KWccK....', '...KWccdK...', '..KWcccdK...',
    '..KWcccddK..', '..KccccddK..', '...KccddK...', '....KcdK....', '.....KK.....', '............',
  ],
  gem: [
    '............', '...KKKKKK...', '..KWWccccK..', '.KWWccccccK.', '.KWcccccccK.', 'KccccccccdcK',
    'KcccccccddcK', '.KcccccdddK.', '.KccccdddK..', '..KKddddK...', '....KKKK....', '............',
  ],
  hero: [
    '............', '............', '.K...KK...K.', 'KYK.KYYK.KYK', 'KYYKYYYYKYYK', 'KYYYYRYYYYYK',
    'KYYYRRRYYYYK', 'KYYYYRYYYYYK', 'KyyyyyyyyyyK', 'KKKKKKKKKKKK', '............', '............',
  ],
  plate: [
    '............', '.KKKKKKKKKK.', 'KWWWWWWWWWWK', 'KWccccccccdK', 'KWcWWccccddK', 'KWcWcccccddK',
    'KWccccccccdK', 'KWcccccccddK', 'KWccccccdddK', 'KdddddddddK.', '.KKKKKKKKK..', '............',
  ],
  convert: [
    '...KKKKK....', '..KPPPPPK.K.', '.KPKKKKKPKPK', '.KPK...KPPPK', '.KK....KPPPK', '.......KKKKK',
    'KKKKK.......', 'KGGGK...KK..', 'KGGGK..KGK..', 'KGKKGKKKGK..', '.K.KGGGGK...', '....KKKK....',
  ],
  back: [
    '............', '....KK......', '...KWK......', '..KWWKKKKKK.', '.KWWWWWWWWK.', 'KWWWWWWWWWK.',
    '.KWWWWWWWWK.', '..KWWKKKKKK.', '...KWK......', '....KK......', '............', '............',
  ],
  more: [
    '............', '............', '............', '............', '.KKK.KKK.KKK', '.KWK.KWK.KWK',
    '.KKK.KKK.KKK', '............', '............', '............', '............', '............',
  ],
  clock: [
    '...KKKKKK...', '..KWWWWWWK..', '.KWWWKWWWWK.', 'KWWWWKWWWWWK', 'KWWWWKWWWWWK', 'KWWWWKKKKWWK',
    'KWWWWWWWWWWK', 'KWWWWWWWWWWK', '.KWWWWWWWWK.', '..KWWWWWWK..', '...KKKKKK...', '............',
  ],
  upkeep: [
    '............', '....LL......', '...KKK......', '.KKBBBKK....', 'KBWBBBBBK...', 'KBWBBBBBK...',
    'KBBBBBBbK...', '.KBBBBbK....', '..KKKKK.....', '......KKKKKK', '......KRRRRK', '......KKKKKK',
  ],
  point: [
    '.KK.........', '.KWKKKKKK...', '.KWKBBBBBK..', '.KWKBBWBBBK.', '.KWKBBBBBBK.', '.KWKKbBBBKK.',
    '.KWK.KKKK...', '.KWK........', '.KWK........', 'KKKKKK......', 'KGGGGGK.....', 'KKKKKKK.....',
  ],
};

// Pokémon type colours (the games' type-label colours), for tinted icons: Plates, evolution stones.
const TYPE: Record<string, string> = {
  normal: '#a8a878', fire: '#f08030', water: '#6890f0', electric: '#f8d030', grass: '#78c850', ice: '#98d8d8',
  fighting: '#c03028', poison: '#a040a0', ground: '#e0c068', flying: '#a890f0', psychic: '#f85888', bug: '#a8b820',
  rock: '#b8a038', ghost: '#705898', dragon: '#7038f8', dark: '#705848', steel: '#b8b8d0', fairy: '#ee99ac',
};
const PLATE_TYPE: Record<string, string> = {
  flame: 'fire', splash: 'water', zap: 'electric', meadow: 'grass', icicle: 'ice', fist: 'fighting', toxic: 'poison',
  earth: 'ground', sky: 'flying', mind: 'psychic', insect: 'bug', stone: 'rock', spooky: 'ghost', draco: 'dragon',
  dread: 'dark', iron: 'steel', pixie: 'fairy', blank: 'normal',
};
const EVO_TYPE: Record<string, string> = {
  vaporeon: 'water', jolteon: 'electric', flareon: 'fire', espeon: 'psychic', umbreon: 'dark', leafeon: 'grass',
  glaceon: 'ice', sylveon: 'fairy', linoone: 'normal', bibarel: 'water', raticate: 'normal',
};
// roof colour per building kind, so the Build menu's buttons tell apart at a glance
const ROOF: Record<string, string> = {
  command: '#e04848', center: '#f85888', storehouse: '#a06830', training: '#f08030', lab: '#5088e8', altar0: '#b8a038',
  altar1: '#f8d038', mine: '#705898', watchtower: '#8890a0', safehouse: '#308828', campfire: '#f8a030', converter: '#b058d8',
};
const SKILL = ['#f8d038', '#58b8f8', '#f878b8'];

/** `base:arg` names pick a shape and a tint colour ('c' pixels; 'd' is a darker shade). */
function resolve(name: string): [string[] | undefined, string | null] {
  const [base, arg] = name.split(':');
  if (base === 'plate' && arg) return [ICONS.plate, TYPE[PLATE_TYPE[arg]] ?? TYPE.normal];
  if (base === 'type' && arg) return [ICONS.gem, TYPE[EVO_TYPE[arg]] ?? TYPE.normal];
  if (base === 'b' && arg) return [ICONS.house, ROOF[arg] ?? '#e04848'];
  const sk = /^skill([123])$/.exec(name);
  if (sk) return [ICONS.skill, SKILL[+sk[1] - 1]];
  if (base === 'shard') return [ICONS.shard, '#b8b8d0'];
  return [ICONS[name], null];
}

function darker(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.round(v * 0.68).toString(16).padStart(2, '0');
  return `#${f(n >> 16)}${f((n >> 8) & 255)}${f(n & 255)}`;
}

const cache = new Map<string, string>();

/** Data URL of a pixel icon (12×12 art pixels). Unknown names show the padlock. */
export function icon(name: keyof typeof ICONS | string): string {
  let url = cache.get(name);
  if (url) return url;
  const [shape, tint] = resolve(name);
  const rows = shape ?? ICONS.lock;
  const c = document.createElement('canvas');
  c.width = 12; c.height = 12;
  const g = c.getContext('2d')!;
  const pal: Record<string, string> = { ...PAL, c: tint ?? '#a8a878', d: darker(tint ?? '#a8a878') };
  rows.forEach((row, j) => {
    for (let i = 0; i < 12; i++) {
      const col = pal[row[i] ?? '.'];
      if (!col) continue;
      g.fillStyle = col;
      g.fillRect(i, j, 1, 1);
    }
  });
  url = c.toDataURL();
  cache.set(name, url);
  return url;
}
