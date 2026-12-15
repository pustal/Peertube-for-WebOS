/**
 * Remote-control key codes.
 *
 * LG remotes send standard DOM key codes for the D-pad and OK, plus webOS
 * specific codes for Back (461) and the media/colour keys. Keyboard
 * equivalents are mapped too so the app is usable in a desktop browser
 * during development (Escape/Backspace = Back, Space = Play/Pause).
 */
export const KEY = {
  LEFT: 37,
  UP: 38,
  RIGHT: 39,
  DOWN: 40,
  ENTER: 13,
  SPACE: 32,
  BACK: 461,
  ESC: 27,
  BACKSPACE: 8,
  PLAY: 415,
  PAUSE: 19,
  PLAY_PAUSE: 179,
  STOP: 413,
  FAST_FORWARD: 417,
  REWIND: 412,
  CHANNEL_UP: 33,
  CHANNEL_DOWN: 34,
  RED: 403,
  GREEN: 404,
  YELLOW: 405,
  BLUE: 406,
} as const;

/** A D-pad direction. */
export type Direction = 'left' | 'right' | 'up' | 'down';

/**
 * Maps a keydown event to a D-pad direction.
 * @returns the direction, or null for any other key
 */
export function directionOf(e: KeyboardEvent): Direction | null {
  switch (e.keyCode) {
    case KEY.LEFT: return 'left';
    case KEY.RIGHT: return 'right';
    case KEY.UP: return 'up';
    case KEY.DOWN: return 'down';
    default: return null;
  }
}

/** True when the element is a text field the user may be typing in. */
export function isTextField(el: EventTarget | Element | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA';
}

/**
 * True when the event is a "go back" key. Backspace only counts when the user
 * is not typing in a text field, otherwise it would leave the screen while
 * deleting characters.
 */
export function isBack(e: KeyboardEvent): boolean {
  if (e.keyCode === KEY.BACK || e.keyCode === KEY.ESC) return true;
  if (e.keyCode === KEY.BACKSPACE) return !isTextField(e.target);
  return false;
}
