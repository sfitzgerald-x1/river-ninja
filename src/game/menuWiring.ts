// The page's own buttons and lines over the game's end screen and pause sheet: what they are, and when they show.
// main.ts decides what the run does and hands in the facts of each frame; nothing here knows of the store or the save.
import type { SoundSettings } from '../audio';
import type { HudView } from '../core/contract';
import { pauseLayout } from '../ui/controls';
import { AscendingCount, counterUrl, type CounterSocket } from './ascending';
import { ascendingLine } from './ascendingLine';
import { newRunCard } from './newRunCard';

/** The two links of the end screen. Call it before `pauseMenu`: the order on the page is the order Tab goes through. */
export function endLinks(o: { playAgain: () => void }): {
  /** `shareUrl`: undefined on a practice start. */
  frame(s: { runEnded: boolean; shareVisible: boolean; shareUrl: string | undefined }): void;
} {
  // Play again (user: "when you finish the game, it should offer you the option to play again"): shown on the end screen
  // with the share link; a fresh run (the finished run's save is already closed by store.finish()).
  const againBtn = document.createElement('button');
  againBtn.className = 'rn-again';
  againBtn.type = 'button';
  againBtn.textContent = 'Play again';
  againBtn.hidden = true;
  againBtn.addEventListener('click', () => o.playAgain());
  document.body.appendChild(againBtn);
  const shareLink = document.createElement('a');
  shareLink.className = 'rn-share';
  shareLink.target = '_blank';
  shareLink.rel = 'noopener noreferrer';
  // X logo (inline SVG, no external asset) + label
  shareLink.innerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18.9 2H22l-6.8 7.8L23 22h-6.2l-4.9-6.4L6.3 22H3.2l7.3-8.3L1 2h6.4l4.4 5.8L18.9 2Zm-1.1 18.1h1.7L6.3 3.8H4.5l13.3 16.3Z"/></svg><span>Share your run</span>';
  shareLink.setAttribute('aria-label', 'Share your run on X');
  shareLink.hidden = true;
  document.body.appendChild(shareLink);

  return {
    frame({ runEnded, shareVisible, shareUrl }) {
      if (shareUrl) {
        if (shareLink.href !== shareUrl) shareLink.href = shareUrl;
        if (shareVisible) shareLink.hidden = false;
      }
      if (runEnded && shareVisible && againBtn.hidden) againBtn.hidden = false; // Play again: practice runs too
    },
  };
}

/** Keys the volume slider and the mute button use themselves, and the game would take (input.ts: Space, the arrows). */
const SOUND_KEYS = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

/** Volume and mute, one paper pill (style.css, .rn-sound). The settings keep themselves across visits (src/audio). */
function soundPill(sound: SoundSettings): HTMLElement {
  const pill = document.createElement('div');
  pill.className = 'rn-sound';
  pill.setAttribute('role', 'group');
  pill.setAttribute('aria-label', 'Sound');
  pill.hidden = true;

  const mute = document.createElement('button');
  mute.type = 'button';
  mute.className = 'rn-sound-mute';
  // inline SVG, no external asset: style.css shows the waves, or the slash when muted
  mute.innerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="rn-sound-body" d="M3.2 9.3 7 9l5-4.4.4 14.8L7 15.1l-3.9-.3Z"/>' +
    '<path class="rn-sound-waves" d="M15.4 9.1c1.5 1.7 1.5 4.1 0 5.8M18 6.4c3 3.2 3 8 0 11.2"/>' +
    '<path class="rn-sound-slash" d="M4.2 20.2 20 3.8"/></svg>';
  mute.addEventListener('click', () => { sound.muted = !sound.muted; });

  const slider = document.createElement('input');
  slider.type = 'range';
  slider.className = 'rn-sound-slider';
  slider.min = '0';
  slider.max = '100';
  slider.step = '1';
  slider.setAttribute('aria-label', 'Volume');
  slider.addEventListener('input', () => {
    const v = Number(slider.value) / 100;
    sound.volume = v;
    if (v > 0 && sound.muted) sound.muted = false; // turning it up asks to hear it
  });
  pill.append(mute, slider);

  // The game cancels its own keys at the window, and with them the slider's arrows and the button's Space: here those
  // stay with the control. A key already down when the control got the focus still comes up in the game.
  const ours = new Set<string>();
  pill.addEventListener('keydown', (e) => {
    if (!SOUND_KEYS.has(e.code)) return;
    if (!e.repeat) ours.add(e.code);
    e.stopPropagation();
  });
  pill.addEventListener('keyup', (e) => {
    if (ours.delete(e.code)) e.stopPropagation();
  });
  pill.addEventListener('focusout', () => ours.clear());

  const sync = () => {
    const { muted } = sound;
    const value = String(Math.min(100, Math.max(0, Math.round(sound.volume * 100))));
    pill.classList.toggle('muted', muted);
    mute.setAttribute('aria-pressed', String(muted));
    mute.setAttribute('aria-label', muted ? 'Unmute sound' : 'Mute sound');
    if (slider.value !== value) slider.value = value;
    slider.style.setProperty('--fill', `${value}%`);
  };
  sound.onChange(sync); // (for as long as the page: the pill is never taken down)
  sync();
  return pill;
}

/** What lies over the pause sheet, and the cue for it. `sound`: its volume and mute (none given, no control). `newRun` forgets the saved run and starts over. */
export function pauseMenu(o: { newRun: () => void; sound?: SoundSettings }): {
  /** New run's question is up, and keeps its keys. */
  readonly asking: boolean;
  /** The live count joins (where this build has a counter). */
  startCount(): void;
  /** `cue`: the menu cue shows; `canStartNew`: there is a save to forget; `touch`: the touch layer is up. */
  frame(s: {
    cue: boolean; paused: boolean; runEnded: boolean; canStartNew: boolean; touch: boolean; width: number; height: number;
    secrets: HudView['secrets'];
  }): void;
} {
  // New run (pause screen): forget the saved run and start over. Practice starts have no save, so no button.
  const newRunBtn = document.createElement('button');
  newRunBtn.className = 'rn-newrun';
  newRunBtn.type = 'button';
  // user: "make this button more stylized": an ink pill with a red seal, styled in style.css (.rn-newrun)
  newRunBtn.setAttribute('aria-label', 'New run (forget this run)');
  newRunBtn.innerHTML =
    '<span class="rn-newrun-seal" aria-hidden="true">新</span><span class="rn-newrun-label">New run</span>' +
    '<span class="rn-newrun-note" aria-hidden="true">forget this run</span>';
  newRunBtn.hidden = true;
  document.body.appendChild(newRunBtn);
  // It asks first (newRunCard.ts): one press used to forget the run at once.
  const newRunQuestion = newRunCard(document, newRunBtn, () => o.newRun());
  newRunBtn.addEventListener('click', (e) => newRunQuestion.ask(e.detail === 0)); // (no `detail`: Enter or Space, not a pointer)

  // More games (pause screen, user: "I want to have a link back to my site's play directory here - can we add a 'More
  // games' button on the top left or right which maps to: https://play.scottfitzgerald.ai/"). Same tab: the run is saved
  // on pagehide, so coming back resumes it.
  const MORE_GAMES_URL = 'https://play.scottfitzgerald.ai/';
  const moreGamesLink = document.createElement('a');
  moreGamesLink.className = 'rn-moregames';
  moreGamesLink.href = MORE_GAMES_URL;
  moreGamesLink.innerHTML = '<span class="rn-moregames-arrow" aria-hidden="true">←</span>More games';
  moreGamesLink.hidden = true;
  document.body.appendChild(moreGamesLink);

  // The live count (pause screen, top right): "12 ninjas ascending", the pages that have the game open and in view right
  // now, this one included (ascending.ts). Only a build told where a counter is (VITE_ASCENDING_URL, an address relative
  // to the page) asks for it; any other build opens no socket and shows no line. Plain ink text, not a pill: it is no button.
  const ascendingUrl = counterUrl(import.meta.env.VITE_ASCENDING_URL as string | undefined, location.href);
  const ascending = ascendingUrl && typeof WebSocket === 'function'
    ? new AscendingCount(ascendingUrl, {
        open: (url) => new WebSocket(url) as unknown as CounterSocket,
        visible: () => document.visibilityState === 'visible',
        now: () => performance.now(),
        setTimeout: (fn, ms) => window.setTimeout(fn, ms),
        clearTimeout: (h) => window.clearTimeout(h as number),
        random: () => Math.random(),
      })
    : null;
  const ascendingWords = ascendingLine(document);
  document.body.appendChild(ascendingWords.el);
  if (ascending) {
    document.addEventListener('visibilitychange', () => ascending.visibilityChanged());
    window.addEventListener('pagehide', () => ascending.stop());
  }

  // Volume and mute (pause screen, bottom left, where the menu cue is while the sheet is closed).
  const sound = o.sound ? soundPill(o.sound) : null;
  if (sound) document.body.appendChild(sound);

  // The cue itself: a quiet ink line, bottom left, desktop only, while a run is live and the sheet is closed. Touch
  // players open the menu with the pause button under the dials (labelled by the touch layer), so no key cue there.
  const menuCue = document.createElement('div');
  menuCue.className = 'rn-menucue';
  menuCue.innerHTML = '<span class="rn-menucue-key">Esc</span><span class="rn-menucue-sep" aria-hidden="true">·</span>Menu';
  menuCue.hidden = true;
  document.body.appendChild(menuCue);

  return {
    get asking() {
      return newRunQuestion.open;
    },
    startCount() {
      ascending?.start();
    },
    frame({ cue: showMenuCue, paused, runEnded, canStartNew, touch, width, height, secrets }) {
      if (menuCue.hidden === showMenuCue) menuCue.hidden = !showMenuCue;
      const showMoreGames = paused && !runEnded;
      if (moreGamesLink.hidden === showMoreGames) moreGamesLink.hidden = !showMoreGames;
      if (sound && sound.hidden === showMoreGames) sound.hidden = !showMoreGames;
      // the live count, beside it on the same screen: shown only while a count is known; its words are written, and set
      // level with the touch layer's resume button, only when it appears or the number changes (ascendingLine.ts)
      ascendingWords.show(showMoreGames && ascending ? ascending.count : null, touch);
      const showNewRun = paused && canStartNew && !runEnded;
      if (newRunBtn.hidden === showNewRun) newRunBtn.hidden = !showNewRun;
      if (!showNewRun) newRunQuestion.dismiss(); // its question does not outlive the pause sheet
      if (showNewRun) {
        // Where the pause sheet leaves room for it: centred in its gap with keys; on a phone under the title's row, or
        // with the phone on its side under the powers in the left column.
        // Whole px, so the strings compare equal: written only on change.
        const place = pauseLayout(width, height, touch, secrets);
        const top = `${Math.round(place.newRunY)}px`, left = `${Math.round(place.newRunX)}px`;
        if (newRunBtn.style.top !== top) newRunBtn.style.top = top;
        if (newRunBtn.style.left !== left) newRunBtn.style.left = left;
      }
    },
  };
}
