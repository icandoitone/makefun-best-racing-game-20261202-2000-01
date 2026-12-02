// Keyboard input: arrows and WASD, plus the menu/pause/mute keys.
// The game reads a plain object each frame, so AI cars and the player share
// the same driving interface.

const KEYMAP = {
  ArrowUp: 'up', KeyW: 'up',
  ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
};

export function createInput() {
  const held = { up: false, down: false, left: false, right: false };
  const pressed = new Set();
  let onKey = null;

  function keyDown(e) {
    if (e.repeat) return;
    const action = KEYMAP[e.code];
    if (action) {
      held[action] = true;
      e.preventDefault();
    }
    pressed.add(e.code);
    if (onKey) onKey(e.code);
  }
  function keyUp(e) {
    const action = KEYMAP[e.code];
    if (action) {
      held[action] = false;
      e.preventDefault();
    }
  }
  window.addEventListener('keydown', keyDown);
  window.addEventListener('keyup', keyUp);
  // Losing the window must never leave a key stuck down.
  window.addEventListener('blur', () => {
    held.up = held.down = held.left = held.right = false;
  });

  return {
    held,
    /** True once for the frame after a key goes down. */
    wasPressed(code) {
      if (pressed.has(code)) { pressed.delete(code); return true; }
      return false;
    },
    /** A callback for one-shot keys (pause, mute, restart, start). */
    set onKeyDown(fn) { onKey = fn; },
    endFrame() { pressed.clear(); },
  };
}
