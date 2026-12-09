// NEON ABYSS — input.js
// Keyboard + mouse. Arrow keys / A / D drive the flippers, Space charges and
// releases the launch, Down nudges the table, P pauses, R restarts, M mutes.
// Arrow keys and Space never scroll the page: their defaults are prevented.
// Mouse: on-screen buttons work by click, and pressing the left / right half
// of the table fires the matching flipper (touch-friendly, no extra UI).

export function createInput(handlers) {
  const state = {
    left: false, right: false,
    spaceHeld: false,
    spaceDownAt: 0,
    launchPower: 0,
    nudgeCharges: 3,
    nudgeRegenAt: 0,
    nudgeTimes: [], // timestamps of recent nudges (tilt detection)
    tiltedUntil: 0,
    keys: new Set(),
  };

  const now = () => performance.now() / 1000;

  function pressFlipper(side, down) {
    if (side === 'left') state.left = down;
    else state.right = down;
    if (down) handlers.onFlipper?.(side);
  }

  function tryNudge() {
    const t = now();
    if (t < state.tiltedUntil) return;
    if (state.nudgeCharges <= 0) return;
    state.nudgeCharges -= 1;
    state.nudgeRegenAt = t + 5;
    state.nudgeTimes.push(t);
    state.nudgeTimes = state.nudgeTimes.filter((x) => t - x < 2);
    if (state.nudgeTimes.length >= 3) {
      // Three nudges inside two seconds: TILT. Flippers die briefly.
      state.tiltedUntil = t + 2.5;
      state.nudgeTimes = [];
      handlers.onTilt?.();
      return;
    }
    handlers.onNudge?.();
  }

  function onKeyDown(e) {
    // Never let game keys scroll or activate page controls.
    if (['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp', ' '].includes(e.key)) e.preventDefault();
    if (e.repeat) return;
    state.keys.add(e.key);
    switch (e.key) {
      case 'ArrowLeft': case 'a': case 'A':
        pressFlipper('left', true); break;
      case 'ArrowRight': case 'd': case 'D':
        pressFlipper('right', true); break;
      case ' ':
        state.spaceHeld = true;
        state.spaceDownAt = now();
        handlers.onSpaceDown?.();
        break;
      case 'ArrowDown':
        tryNudge(); break;
      case 'p': case 'P':
        handlers.onPause?.(); break;
      case 'r': case 'R':
        handlers.onRestart?.(); break;
      case 'm': case 'M':
        handlers.onMute?.(); break;
      case 'Enter':
        handlers.onConfirm?.(); break;
      default: break;
    }
  }

  function onKeyUp(e) {
    state.keys.delete(e.key);
    switch (e.key) {
      case 'ArrowLeft': case 'a': case 'A':
        pressFlipper('left', false); break;
      case 'ArrowRight': case 'd': case 'D':
        pressFlipper('right', false); break;
      case ' ':
        if (state.spaceHeld) {
          state.spaceHeld = false;
          handlers.onSpaceUp?.(state.launchPower);
          state.launchPower = 0;
        }
        break;
      default: break;
    }
  }

  // Hold Space to charge: power climbs 0 -> 1 over 1.1 s, then holds at 1.
  // The gold perfect-launch band is 0.82..0.95.
  function update(dt) {
    const t = now();
    if (t >= state.nudgeRegenAt && state.nudgeCharges < 3) {
      state.nudgeCharges += 1;
      state.nudgeRegenAt = t + 5;
    }
    if (state.spaceHeld) {
      state.launchPower = Math.min(1, (t - state.spaceDownAt) / 1.1);
    }
  }

  function pointerSide(clientX, rect) {
    return clientX < rect.left + rect.width / 2 ? 'left' : 'right';
  }

  function attach(canvas) {
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    canvas.addEventListener('pointerdown', (e) => {
      const side = pointerSide(e.clientX, canvas.getBoundingClientRect());
      pressFlipper(side, true);
      canvas.setPointerCapture?.(e.pointerId);
    });
    canvas.addEventListener('pointerup', (e) => {
      const side = pointerSide(e.clientX, canvas.getBoundingClientRect());
      pressFlipper(side, false);
    });
    canvas.addEventListener('pointercancel', () => {
      state.left = false; state.right = false;
    });
  }

  function detach(canvas) {
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
  }

  return { state, update, attach, detach, isTilted: () => now() < state.tiltedUntil };
}
