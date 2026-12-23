// The pause screen's line of the live count ("12 ninjas ascending"): its element, its words, and where they sit.
// main.ts says when it shows and what the count is; ascending.ts has the words and the arithmetic.
//
// On a touch screen the line stands to the left of the round resume button. Words beside a round shape are read by
// their letters' bodies, so those are set level with the button's centre by measure (the row's real baseline, and the
// height of its tall letters as a canvas gives it), not by the rows' boxes. A browser that gives no measure keeps the
// boxes' centring.
import { ascendingRows, bodyShift, inkShift } from './ascending';

export interface AscendingLine {
  readonly el: HTMLElement;
  /** Show the count, or hide the line (null). `touch`: the touch layer is up, so the resume button owns the corner. */
  show(count: number | null, touch: boolean): void;
}

const MEASURE_AT = 8; // the tall letters are measured this many times larger, for a finer answer than a small size gives

export function ascendingLine(doc: Document): AscendingLine {
  const el = doc.createElement('div');
  el.className = 'rn-ascending';
  el.hidden = true;
  const words = doc.createElement('span'), first = doc.createElement('span'), last = doc.createElement('span');
  words.append(first, ' ', last); // one row: "12 ninjas ascending"; two rows where the style sheet makes each half a block
  el.appendChild(words);
  let pen: CanvasRenderingContext2D | null | undefined;

  const penFor = (style: CSSStyleDeclaration): CanvasRenderingContext2D | null => {
    if (pen === undefined) pen = doc.createElement('canvas').getContext('2d');
    if (pen) pen.font = `${style.fontStyle} ${style.fontWeight} ${Number.parseFloat(style.fontSize) * MEASURE_AT}px ${style.fontFamily}`;
    return pen;
  };
  /** How far the tallest letter of `text` rises above its baseline, in pixels; NaN if the browser cannot say. */
  const rise = (text: string, style: CSSStyleDeclaration): number =>
    (penFor(style)?.measureText(text).actualBoundingBoxAscent ?? Number.NaN) / MEASURE_AT;
  /** The baseline of the row `row` starts on, in page pixels: an empty box put on it for the moment says where it is. */
  const baseline = (row: HTMLElement): number => {
    const mark = doc.createElement('i');
    mark.style.cssText = 'display:inline-block;width:0;height:0';
    row.prepend(mark);
    const y = mark.getBoundingClientRect().bottom;
    mark.remove();
    return y;
  };
  /** Write a row, its last word in an element of its own: where that word starts is then known exactly. */
  const write = (row: HTMLElement, text: string) => {
    const from = text.lastIndexOf(' ') + 1, word = doc.createElement('span');
    word.textContent = text.slice(from);
    row.replaceChildren(text.slice(0, from), word);
  };
  /** Where the ink of `row`'s last word ends, in page pixels: where the word starts, and how far its ink reaches. */
  const inkEnd = (row: HTMLElement, style: CSSStyleDeclaration): number => {
    const word = row.lastElementChild, text = word?.textContent ?? '', p = penFor(style);
    if (!word || !p) return Number.NaN;
    const spacing = Number.parseFloat(style.letterSpacing) || 0;
    return word.getBoundingClientRect().left + p.measureText(text).actualBoundingBoxRight / MEASURE_AT + spacing * (text.length - 1);
  };
  const plain = () => { words.style.top = words.style.left = first.style.left = last.style.left = ''; };
  const level = () => {
    plain();
    const view = doc.defaultView;
    if (!view || el.hidden || !el.classList.contains('touch')) return;
    // A browser that refuses a measure (a canvas blocked by an extension throws) keeps the plain centring: the line
    // is a courtesy, and setting it must never throw into the game's loop.
    try {
      const box = el.getBoundingClientRect();
      if (!box.height) return;
      const style = view.getComputedStyle(first), rows = style.display === 'block', dpr = view.devicePixelRatio;
      const tall = rise((rows ? first.textContent : words.textContent) ?? '', style);
      const down = bodyShift(baseline(first) - tall, baseline(last), (box.top + box.bottom) / 2, dpr);
      if (down) words.style.top = `${down}px`;
      // each row's ink ends on the line's right edge (one row: the whole line moves by its last word)
      for (const row of rows ? [first, last] : [last]) {
        const right = inkShift(inkEnd(row, style), box.right, dpr);
        if (right) (rows ? row : words).style.left = `${right}px`;
      }
    } catch {
      plain();
    }
  };

  let shown: number | null = null, onTouch = false;
  doc.defaultView?.addEventListener('resize', level); // a phone turned on its side goes from two rows to one
  return {
    el,
    show(count, touch) {
      if (count === null) {
        if (!el.hidden) el.hidden = true;
        return;
      }
      const changed = count !== shown || touch !== onTouch;
      if (changed) {
        shown = count; onTouch = touch;
        const [number, verb] = ascendingRows(count);
        write(first, number); write(last, verb);
        el.classList.toggle('touch', touch);
      }
      if (el.hidden) el.hidden = false; else if (!changed) return;
      level(); // only when the line appears or its words change: never in a frame that changes nothing
    },
  };
}
