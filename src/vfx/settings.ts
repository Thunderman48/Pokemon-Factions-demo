// VFX settings the player picks in Settings → Display (owner, 2026-12-08), remembered on this device:
// the VFX style (PMD by default) and the damage-number size (Medium by default).
import type { VfxStyleId } from './styles';

const STYLE_KEY = 'pokemon-factions.vfxStyle';
const SIZE_KEY = 'pokemon-factions.damageNumberSize';
export const VFX_STYLE_IDS: VfxStyleId[] = ['pmd', 'hd2d', 'smooth', 'toon', 'lowres', 'dither'];
export type DmgSize = 'small' | 'medium';

const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } };

let style: VfxStyleId = (VFX_STYLE_IDS as string[]).includes(read(STYLE_KEY) ?? '') ? (read(STYLE_KEY) as VfxStyleId) : 'pmd';
let size: DmgSize = read(SIZE_KEY) === 'small' ? 'small' : 'medium';

export const vfxStyleId = () => style;
export function setVfxStyleId(v: VfxStyleId) { style = v; write(STYLE_KEY, v); }
export const dmgSize = () => size;
export function setDmgSize(v: DmgSize) { size = v; write(SIZE_KEY, v); }
