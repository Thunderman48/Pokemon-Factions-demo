// What the command card shows for each selection, from the wiki (Buildings and Tiers, Research and
// Upgrades, Heroes, Units and Skills, the Normal kits). Warcraft III's 4 × 3 grid: Pokémon squads need
// room for orders, three skills, Reinforce and Evolve. Only Move, Stop and Attack work in this test; every
// other button shows its tooltip. No costs or numbers: the wiki only says which resource pays.
import { DATA } from '../data';
import type { Building } from '../sim/map';
import type { Squad } from '../sim/world';
import { pokeName, TEXT } from './strings';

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
  wired?: 'move' | 'moveOnly' | 'attack' | 'stop' | 'patrol' | 'hold' | 'reinforce';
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
  const kit = DATA.species[species]?.kit;
  if (!kit) return [null, null, null];
  return kit.skills.map((id, k) => {
    const t = TEXT.skillNames[id] ?? [id, ''];
    const lock = k >= kit.stageCap ? TEXT.locks.stage(kit.stageCap) : k > 0 ? TEXT.locks.research : undefined;
    return { id: `skill${k + 1}`, name: t[0], tip: t[1], icon: `skill${k + 1}`, lock };
  });
}

function evolveBtn(species: string): Cmd {
  const kit = DATA.species[species];
  if (!kit || !kit.evolves.length) return c('evolve', 'evolve', { lock: TEXT.locks.final });
  if (kit.evolves.length > 1) return c('evolveMenu', 'evolve', { sub: `evolve:${species}` });
  const to = pokeName(kit.evolves[0]);
  return { ...c('evolve', 'evolve', { cost: ['berries', 'mega'] }), name: TEXT.evolveTo(to) };
}

function squadCard(sq: Squad): Card {
  const kit = DATA.species[sq.species];
  const megaBtn = c('mega', 'mega', { cost: ['mega'], lock: kit?.mega ? undefined : TEXT.locks.megaItem });
  if (kit?.class === 'worker') {
    // workers can't fight (wiki: Normal workers can't attack): Gather and Return in Attack's place
    return pad([
      c('move', 'move', { key: 'M', wired: 'move' }), c('stop', 'stop', { key: 'S', wired: 'stop' }), c('gather', 'gather'), c('returnCargo', 'returnCargo'),
      c('hold', 'hold', { key: 'H', wired: 'hold' }), c('reinforce', 'reinforce', { cost: ['berries'], wired: 'reinforce' }), evolveBtn(sq.species), c('build', 'build', { sub: 'build' }),
      ...skills(sq.species), c('shelter', 'shelter', { lock: TEXT.locks.research }),
    ]);
  }
  return pad([
    c('move', 'move', { key: 'M', wired: 'move' }), c('stop', 'stop', { key: 'S', wired: 'stop' }), c('attack', 'attack', { key: 'A', wired: 'attack' }), c('patrol', 'patrol', { key: 'P', wired: 'patrol' }),
    c('hold', 'hold', { key: 'H', wired: 'hold' }), c('reinforce', 'reinforce', { cost: ['berries'], wired: 'reinforce' }), evolveBtn(sq.species), megaBtn,
    // Move only (owner, 2026-12-08): walks past enemies; a plain Move now fights on the way
    ...skills(sq.species), c('moveOnly', 'moveOnly', { key: 'G', wired: 'moveOnly' }),
  ]);
}

const trainPoke = (species: string | null, tier: number, ccTier: number): Cmd | null => {
  if (!species) return { ...c('train', 'lock'), name: TEXT.partyEmpty, tip: '', lock: TEXT.locks.party };
  return { ...c('train', `poke:${species}`, { cost: ['berries'] }), id: `train:${species}`, name: TEXT.trainName(pokeName(species)), lock: ccTier < tier ? TEXT.locks.tier(tier) : undefined };
};

function buildingCard(b: Building, ccTier: number, player: boolean): Card {
  if (!player) return pad([]); // enemy buildings: information only (StarCraft)
  const kind = b.kind === 'altar' ? `altar${b.variant}` : b.kind;
  switch (kind) {
    case 'command': {
      const worker = DATA.party.find((p) => p.kind === 'worker')!;
      return pad([
        { ...c('trainWorker', `poke:${worker.species}`, { cost: ['berries'] }) },
        c('tierUp', 'tierUp', { lock: b.tier >= 6 ? TEXT.locks.maxTier : undefined }),
        c('rally', 'rally'),
        c('shelter', 'shelter', { lock: TEXT.locks.research }),
      ]);
    }
    case 'training': {
      const fighters = DATA.party.filter((p) => p.kind === 'free');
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

const RESEARCH = DATA.research.lines;
const CLASS_LINES = DATA.research.classLines;
const PLATES = DATA.research.plates;
const BUILD_LIST = DATA.buildings.buildMenu;

/** Sub-cards: Build menu, Evolve branches, research lines, Plates (two pages). */
function subCard(id: string): Card {
  const [kind, arg] = id.split(':');
  if (kind === 'build') {
    return pad(BUILD_LIST.map((k) => ({ id: `build:${k}`, name: TEXT.buildings[k], tip: TEXT.buildingDesc[k], icon: `b:${k}`, cost: ['stones'] as Cost[] })), true);
  }
  if (kind === 'evolve') {
    return pad((DATA.species[arg]?.evolves ?? []).map((e) => ({ ...c('evolve', `type:${e}`, { cost: ['berries', 'mega'] }), id: `evolve:${e}`, name: TEXT.evolveTo(pokeName(e)) })), true);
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
