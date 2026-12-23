// THE ARCHERS WHOSE CLEAR LINE TO A SHRINE IS ALLOWED BY TWO FOUGHT ROWS (the lead's ruling): shrineLines.test.ts plays them, and the world's
// level check reads this list: an archer it excepts by name has its rows here. The names are the tests' own, built from this list.

/** `shrine` is the checkpoint's name in the level. `rows`: unalerted, she does not notice a man who rests there and nobody comes; alerted, she
 *  begins no draw at him inside the shrine's 15 m and nobody she has alerted comes that near while he rests. */
export interface ShrineLine {
  readonly archer: number;
  readonly shrine: string;
  readonly rows: readonly [unalerted: string, alerted: string];
}
const line = (archer: number, shrine: string): ShrineLine => ({
  archer,
  shrine,
  rows: [`shrine line ${archer} @ ${shrine}: unalerted, 20 rests of a minute`, `shrine line ${archer} @ ${shrine}: alerted, 20 runs to the shrine`],
});
export const SHRINE_LINES: readonly ShrineLine[] = [line(115, 'Fort shrine'), line(113, 'Fort shrine'), line(3014, 'Terrace shrine')];
