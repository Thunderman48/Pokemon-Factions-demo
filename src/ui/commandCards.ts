// What the command card shows for each selection, from the wiki (Buildings and Tiers, Research and
// Upgrades, Heroes, Units and Skills, the Normal kits). Warcraft III's 4 × 3 grid: Pokémon squads need
// room for orders, three skills, Reinforce and Evolve. Only Move, Stop and Attack work in this test; every
// other button shows its tooltip. No costs or numbers: the wiki only says which resource pays.
import { KITS, TEST_PARTY } from '../data/kits';
import type { Building } from '../sim/map';
import type { Squad } from '../sim/world';
import { TEXT } from './strings';

export type Cost = 'berries' | 'stones' | 'mega';

export interface Cmd {
  /** Tooltip name and text come from TEXT.cmds / research / skillNames / passiveNames by `text`. */
  id: string;
  name: string;
  tip: string;
  /** icons.ts id, or `poke:<species>` for a PMD portrait. */
  icon: string;
  key?: string;
  /** The orders that work in this test. */
  wired?: 'move' | 'attack' | 'stop';
  /** Opens another card. */
  sub?: string;
  /** Why it can't be used (padlock on the button). */
  lock?: string;
  cost?: Cost[];
}
export type Card = (Cmd | null)[];

export const CARD_SLOTS = 12;

const c = (id: string, icon: string, extra: Partial<Cmd> = {}): Cmd => {
  const t = TEXT.cmds[id] ?? TEXT.research[id] ?? [id, ''];
  return { id, name: t[0], tip: t[1], icon, ...extra };
};
const back = () => c('back', 'back', { key: 'Esc' });

function pad(card: Card, withBack = false): Card {
  const out = card.slice(0, CARD_SLOTS);
  while (out.length < CARD_SLOTS) out.push(null);
  if (withBack) out[CARD_SLOTS - 1] = back();
  return out;
}

/** The three skill buttons: skill 1 from the start, 2–3 by research, capped by the evolution stage. */
function skills(species: string): Card {
  const kit = KITS[species];
  if (!kit) return [null, null, null];
  return kit.skills.map((id, k) => {
    const t = TEXT.skillNames[id] ?? [id, ''];
    const lock = k >= kit.stageCap ? TEXT.locks.stage(kit.stageCap) : k > 0 ? TEXT.locks.research : undefined;
    return { id: `skill${k + 1}`, name: t[0], tip: t[1], icon: `skill${k + 1}`, lock };
  });
}

function evolveBtn(species: string): Cmd {
  const kit = KITS[species];
  if (!kit || !kit.evolves.length) return c('evolve', 'evolve', { lock: TEXT.locks.final });
  if (kit.evolves.length > 1) return c('evolveMenu', 'evolve', { sub: `evolve:${species}` });
  const to = TEXT.pokeNames[kit.evolves[0]] ?? kit.evolves[0];
  return { ...c('evolve', 'evolve', { cost: ['berries', 'mega'] }), name: TEXT.evolveTo(to) };
}

function squadCard(sq: Squad): Card {
  const kit = KITS[sq.species];
  const megaBtn = c('mega', 'mega', { cost: ['mega'], lock: kit?.mega ? undefined : TEXT.locks.megaItem });
  if (kit?.cls === 'worker') {
    // workers can't fight (wiki: Normal workers can't attack): Gather and Return in Attack's place
    return pad([
      c('move', 'move', { key: 'M', wired: 'move' }), c('stop', 'stop', { key: 'S', wired: 'stop' }), c('gather', 'gather'), c('returnCargo', 'returnCargo'),
      c('hold', 'hold'), c('reinforce', 'reinforce', { cost: ['berries'] }), evolveBtn(sq.species), c('build', 'build', { sub: 'build' }),
      ...skills(sq.species), c('shelter', 'shelter', { lock: TEXT.locks.research }),
    ]);
  }
  return pad([
    c('move', 'move', { key: 'M', wired: 'move' }), c('stop', 'stop', { key: 'S', wired: 'stop' }), c('attack', 'attack', { key: 'A', wired: 'attack' }), c('patrol', 'patrol'),
    c('hold', 'hold'), c('reinforce', 'reinforce', { cost: ['berries'] }), evolveBtn(sq.species), megaBtn,
    ...skills(sq.species), null,
  ]);
}

const trainPoke = (species: string | null, tier: number, ccTier: number): Cmd | null => {
  if (!species) return { ...c('train', 'lock'), name: TEXT.partyEmpty, tip: '', lock: TEXT.locks.party };
  const name = TEXT.pokeNames[species] ?? species[0].toUpperCase() + species.slice(1);
  return { ...c('train', `poke:${species}`, { cost: ['berries'] }), id: `train:${species}`, name: `${TEXT.cmds.train[0]} ${name}`, lock: ccTier < tier ? TEXT.locks.tier(tier) : undefined };
};

function buildingCard(b: Building, ccTier: number, player: boolean): Card {
  if (!player) return pad([]); // enemy buildings: information only (StarCraft)
  const kind = b.kind === 'altar' ? `altar${b.variant}` : b.kind;
  switch (kind) {
    case 'command': {
      const worker = TEST_PARTY.find((p) => p.kind === 'worker')!;
      return pad([
        { ...c('trainWorker', `poke:${worker.species}`, { cost: ['berries'] }) },
        c('tierUp', 'tierUp', { lock: b.tier >= 6 ? TEXT.locks.maxTier : undefined }),
        c('rally', 'rally'),
        c('shelter', 'shelter', { lock: TEXT.locks.research }),
      ]);
    }
    case 'training': {
      const fighters = TEST_PARTY.filter((p) => p.kind === 'free');
      return pad([...fighters.map((p) => trainPoke(p.species, p.tier, ccTier)), c('rally', 'rally')]);
    }
    case 'lab':
      return pad([
        c('resEconomy', 'research', { sub: 'res:economy' }), c('resDefense', 'research', { sub: 'res:defense' }), c('resWar', 'research', { sub: 'res:war' }), null,
        c('resClass', 'classUp', { sub: 'res:class' }),
      ]);
    case 'altar0':
      return pad([
        c('regirock', 'shard', { cost: ['stones', 'mega'] }), c('regice', 'shard', { cost: ['stones', 'mega'] }), c('registeel', 'shard', { cost: ['stones', 'mega'] }),
        c('trainRegigigas', 'hero', { cost: ['berries', 'stones', 'mega'], lock: ccTier < 4 ? TEXT.locks.tier(4) : undefined }),
      ]);
    case 'altar1':
      return pad([
        c('makePlate', 'plate', { sub: 'plates:1' }),
        c('trainArceus', 'hero', { cost: ['berries', 'stones', 'mega'], lock: ccTier < 5 ? TEXT.locks.tier(5) : undefined }),
      ]);
    case 'center': return pad([c('heal', 'heal'), c('release', 'release'), c('rally', 'rally')]);
    case 'campfire': return pad([c('heal', 'heal'), c('release', 'release')]);
    case 'safehouse': return pad([c('release', 'release')]);
    case 'watchtower': return pad([c('towerAttack', 'attack'), c('stop', 'stop')]);
    case 'converter': return pad([c('convert', 'convert', { cost: ['stones'] })]);
    default: return pad([]); // Storehouse, Mega Stone Mine: no buttons
  }
}

const RESEARCH: Record<string, [string, Cost][]> = {
  economy: [['biggerBaskets', 'stones'], ['trailPaths', 'stones'], ['quickConstruction', 'stones'], ['orchardCare', 'stones'], ['lighterUpkeep', 'stones'], ['prospecting', 'mega'], ['betterConverter', 'mega']],
  defense: [['reinforcedWalls', 'stones'], ['longRangeTowers', 'stones'], ['backupRepair', 'mega'], ['lookoutTraining', 'mega'], ['fortifiedPoints', 'mega']],
  war: [['rapidReinforcement', 'stones'], ['fieldHospital', 'mega'], ['homeGround', 'mega'], ['veteranSquads', 'mega']],
};
const CLASS_LINES = ['clsWorker', 'clsTank', 'clsBruiser', 'clsRanged', 'clsSupporter', 'clsAssassin'];
const PLATES = ['flame', 'splash', 'zap', 'meadow', 'icicle', 'fist', 'toxic', 'earth', 'sky', 'mind', 'insect', 'stone', 'spooky', 'draco', 'dread', 'iron', 'pixie', 'blank'];
const BUILD_LIST = ['command', 'center', 'storehouse', 'training', 'lab', 'altar0', 'altar1', 'watchtower', 'safehouse', 'campfire', 'converter'];

/** Sub-cards: Build menu, Evolve branches, research lines, Plates (two pages). */
function subCard(id: string): Card {
  const [kind, arg] = id.split(':');
  if (kind === 'build') {
    return pad(BUILD_LIST.map((k) => ({ id: `build:${k}`, name: TEXT.buildings[k], tip: TEXT.buildingDesc[k], icon: `b:${k}`, cost: ['stones'] as Cost[] })), true);
  }
  if (kind === 'evolve') {
    return pad((KITS[arg]?.evolves ?? []).map((e) => ({ ...c('evolve', `type:${e}`, { cost: ['berries', 'mega'] }), id: `evolve:${e}`, name: TEXT.evolveTo(TEXT.pokeNames[e] ?? e) })), true);
  }
  if (kind === 'res') {
    if (arg === 'class') return pad(CLASS_LINES.map((k) => c(k, 'classUp', { cost: ['stones', 'mega'] })), true);
    return pad((RESEARCH[arg] ?? []).map(([k, cost]) => c(k, 'research', { cost: [cost] })), true);
  }
  if (kind === 'plates') {
    const page = arg === '2' ? PLATES.slice(10) : PLATES.slice(0, 10);
    const card: Card = page.map((p) => ({
      id: `plate:${p}`, name: TEXT.plates[p], tip: p === 'blank' ? `${TEXT.plateDesc} ${TEXT.blankPlateDesc}` : TEXT.plateDesc,
      icon: `plate:${p}`, cost: ['stones', 'mega'] as Cost[], lock: p === 'blank' ? TEXT.locks.blank : undefined,
    }));
    if (arg !== '2') { while (card.length < 10) card.push(null); card.push(c('morePlates', 'more', { sub: 'plates:2' })); }
    return pad(card, true);
  }
  return pad([], true);
}

export type Selection =
  | { kind: 'none' }
  | { kind: 'squads'; squads: Squad[] }
  | { kind: 'building'; building: Building; player: boolean };

/** The card for a selection, or for the open sub-card. */
export function cardFor(sel: Selection, sub: string | null, ccTier: number): Card {
  if (sub) return subCard(sub);
  if (sel.kind === 'squads') return squadCard(sel.squads[0]);
  if (sel.kind === 'building') return buildingCard(sel.building, ccTier, sel.player);
  return pad([]);
}

export type ProdTab = 'pokemon' | 'buildings' | 'research';
export const PROD_TABS: ProdTab[] = ['pokemon', 'buildings', 'research'];

/** Command & Conquer side bar: everything you can train, build or research, without selecting a building first. */
export function productionTab(tab: ProdTab, ccTier: number): Cmd[] {
  if (tab === 'pokemon') {
    const worker = TEST_PARTY.find((p) => p.kind === 'worker')!;
    const out: Cmd[] = [{ ...c('trainWorker', `poke:${worker.species}`, { cost: ['berries'] }) }];
    for (const p of TEST_PARTY.filter((q) => q.kind === 'free')) { const t = trainPoke(p.species, p.tier, ccTier); if (t) out.push(t); }
    out.push(c('trainRegigigas', 'hero', { cost: ['berries', 'stones', 'mega'], lock: ccTier < 4 ? TEXT.locks.tier(4) : undefined }));
    out.push(c('trainArceus', 'hero', { cost: ['berries', 'stones', 'mega'], lock: ccTier < 5 ? TEXT.locks.tier(5) : undefined }));
    return out;
  }
  if (tab === 'buildings') return BUILD_LIST.map((k) => ({ id: `build:${k}`, name: TEXT.buildings[k], tip: TEXT.buildingDesc[k], icon: `b:${k}`, cost: ['stones'] as Cost[] }));
  return [
    ...Object.values(RESEARCH).flatMap((line) => line.map(([k, cost]) => c(k, 'research', { cost: [cost] }))),
    ...CLASS_LINES.map((k) => c(k, 'classUp', { cost: ['stones', 'mega'] })),
  ];
}

/** Mobile (Pokémon Unite) placement: the main button in the corner, skills on the inner arc, the rest outside. */
export function arcRole(c: Cmd): 'main' | 'inner' | 'outer' {
  if (c.id === 'attack' || c.id === 'gather' || c.id === 'towerAttack') return 'main';
  if (/^skill\d$/.test(c.id) || c.id === 'evolve' || c.id === 'evolveMenu' || c.id === 'mega') return 'inner';
  return 'outer';
}
