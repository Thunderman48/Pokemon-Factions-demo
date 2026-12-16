// Movement lab bar (Dev Mode; owner 2026-12-13): floats at the top centre of the map, under the resource bar, so
// pause / step / speed / restart stay in reach whatever side-panel tab is open. Shown while the Lab map is in use.
import { el, shield } from './dom';
import { TEXT } from './strings';
import { devChoice } from '../dev/devChoices';

export interface LabControl {
  /** Starts (or restarts) a lab scene on a fresh match with the lab's fixed seed; `lab2`: with the LAB2 movement model
   *  (started from the LAB2 tab). */
  run(id: string, lab2?: boolean): void;
  /** The scene last started, or null, and whether it was started from the LAB2 tab. */
  readonly scene: string | null;
  readonly lab2: boolean;
  paused: boolean;
  /** Game-clock share while the lab is in use (1, 0.5 or 0.25). */
  speed: number;
  /** Runs one tick while paused. */
  stepOnce(): void;
}

export const LAB_SPEEDS = [0.25, 0.5, 1] as const;

export class LabBar {
  readonly el: HTMLDivElement;
  private wrap: HTMLDivElement;
  private pauseBtn: HTMLButtonElement;
  private stepBtn: HTMLButtonElement;
  private speedBtns: HTMLButtonElement[] = [];
  private name: HTMLSpanElement;
  private restartBtn: HTMLButtonElement;

  constructor(private lab: LabControl) {
    this.wrap = el('div', 'lab-wrap');
    this.el = el('div', 'box lab-bar');
    this.pauseBtn = el('button', 'lab-btn lab-pause');
    this.pauseBtn.addEventListener('click', () => { lab.paused = !lab.paused; this.refresh(); });
    this.stepBtn = el('button', 'lab-btn lab-step', '⏭');
    this.stepBtn.title = TEXT.lab.step;
    this.stepBtn.addEventListener('click', () => { if (lab.paused) lab.stepOnce(); });
    const speeds = el('span', 'lab-speeds');
    for (const s of LAB_SPEEDS) {
      const b = el('button', 'opt lab-speed', `×${s}`);
      b.title = TEXT.lab.speed;
      b.addEventListener('click', () => { lab.speed = s; this.refresh(); });
      this.speedBtns.push(b);
      speeds.appendChild(b);
    }
    this.restartBtn = el('button', 'lab-btn lab-restart', '↺');
    this.restartBtn.title = TEXT.lab.restart;
    this.restartBtn.addEventListener('click', () => { if (lab.scene) lab.run(lab.scene, lab.lab2); });
    this.name = el('span', 'lab-name');
    this.el.append(this.pauseBtn, this.stepBtn, speeds, this.restartBtn, this.name);
    this.wrap.appendChild(this.el);
    shield(this.el);
    document.body.appendChild(this.wrap);
    this.refresh();
  }

  setVisible(on: boolean) { this.wrap.style.display = on ? '' : 'none'; }

  refresh() {
    const l = this.lab;
    this.pauseBtn.textContent = l.paused ? '▶' : '⏸';
    this.pauseBtn.title = l.paused ? TEXT.lab.play : TEXT.lab.pause;
    this.stepBtn.disabled = !l.paused;
    LAB_SPEEDS.forEach((s, k) => this.speedBtns[k].classList.toggle('active', l.speed === s));
    this.restartBtn.disabled = !l.scene;
    this.name.textContent = l.scene ? (l.lab2 ? TEXT.lab2.bar(Number(devChoice('lab2Version')) || 2) : '') + (TEXT.lab.scenes[l.scene] ?? l.scene) : TEXT.lab.noScene;
  }

  dispose() { this.wrap.remove(); }
}
