// The benchmark results box: the numbers as text, with Copy (to paste into a message) and Close.
import { el, shield } from './dom';
import { TEXT } from './strings';

export function showBenchResults(text: string) {
  const back = el('div', 'modal');
  back.style.display = 'flex';
  const win = el('div', 'box settings bench-box');
  win.appendChild(el('div', 'win-title', TEXT.benchTitle));
  win.appendChild(el('div', 'about-line', TEXT.benchNote));
  const pre = el('pre', 'bench-text', text);
  win.appendChild(pre);
  const foot = el('div', 'win-foot');
  const copy = el('button', 'box btn', TEXT.copy);
  copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(text); copy.textContent = TEXT.copied; } catch { window.getSelection()?.selectAllChildren(pre); }
  });
  const close = el('button', 'box btn', TEXT.close);
  close.addEventListener('click', () => back.remove());
  foot.append(copy, close);
  win.appendChild(foot);
  back.appendChild(win);
  back.addEventListener('pointerdown', (e) => { if (e.target === back) back.remove(); });
  shield(back);
  document.body.appendChild(back);
}
