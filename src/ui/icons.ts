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
};

const cache = new Map<string, string>();

/** Data URL of a pixel icon (12×12 art pixels). */
export function icon(name: keyof typeof ICONS | string): string {
  let url = cache.get(name);
  if (url) return url;
  const rows = ICONS[name] ?? ICONS.lock;
  const c = document.createElement('canvas');
  c.width = 12; c.height = 12;
  const g = c.getContext('2d')!;
  rows.forEach((row, j) => {
    for (let i = 0; i < 12; i++) {
      const col = PAL[row[i] ?? '.'];
      if (!col) continue;
      g.fillStyle = col;
      g.fillRect(i, j, 1, 1);
    }
  });
  url = c.toDataURL();
  cache.set(name, url);
  return url;
}
