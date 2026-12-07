// The text of the current language. Code reads TEXT.<key>; the words themselves are in src/i18n/<lang>.ts.
// TEXT is a live binding: after setLanguage() every module that imported it sees the new language.
import { en, type Strings } from '../i18n/en';
import { ko } from '../i18n/ko';

export type Lang = 'en' | 'ko';
export const LANGS: Lang[] = ['en', 'ko'];
const ALL: Record<Lang, Strings> = { en, ko };
const KEY = 'pokemon-factions.lang';

/** The saved choice, else the browser's language (Korean browser → Korean), else English. */
export function initialLanguage(): Lang {
  const q = new URLSearchParams(location.search).get('lang');
  if (q === 'en' || q === 'ko') return q;
  try { const s = localStorage.getItem(KEY); if (s === 'en' || s === 'ko') return s; } catch { /* storage blocked */ }
  const nav = (navigator.languages?.[0] ?? navigator.language ?? 'en').toLowerCase();
  return nav.startsWith('ko') ? 'ko' : 'en';
}

export let TEXT: Strings = en;
let current: Lang = 'en';
export const language = () => current;

/** Switch the text language (`remember`: save it as the player's choice). */
export function setLanguage(l: Lang, remember = false) {
  current = l;
  TEXT = ALL[l];
  document.documentElement.lang = l;
  if (remember) try { localStorage.setItem(KEY, l); } catch { /* storage blocked */ }
}

/** A Pokémon's name in the current language. */
export const pokeName = (species: string) => TEXT.pokeNames[species] ?? species;
