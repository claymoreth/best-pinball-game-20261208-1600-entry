// LUMEN DEEP — keyboard, mouse and touch input.
// Produces one plain input object per frame:
//   left / right   flipper held states
//   plunger        Space (or lane drag) held — charges the plunger
//   launch / start / pause / mute   edges: true only on the frame they fire,
//   the shell (main.js) clears them after consuming.
// No game logic lives here: this only translates device events.

export function createInput() {
  return {
    left: false,
    right: false,
    plunger: false,
    launch: false,
    start: false,
    pause: false,
    mute: false,
  };
}

export function clearEdges(input) {
  input.launch = false;
  input.start = false;
  input.pause = false;
  input.mute = false;
}

export function attachInput(canvas, input, hooks = {}) {
  const gesture = () => {
    if (hooks.onGesture) hooks.onGesture();
  };

  const setFlipper = (side, value) => {
    if (side === 'left') input.left = value;
    else input.right = value;
  };

  window.addEventListener('keydown', (e) => {
    if (e.repeat) {
      if (e.code === 'Space') e.preventDefault();
      return;
    }
    gesture();
    switch (e.code) {
      case 'KeyZ':
      case 'ShiftLeft':
      case 'ArrowLeft':
        setFlipper('left', true);
        if (hooks.onFlipper) hooks.onFlipper('left');
        e.preventDefault();
        break;
      case 'Slash':
      case 'ShiftRight':
      case 'ArrowRight':
        setFlipper('right', true);
        if (hooks.onFlipper) hooks.onFlipper('right');
        e.preventDefault();
        break;
      case 'Space':
        input.plunger = true;
        e.preventDefault();
        break;
      case 'Enter':
        input.start = true;
        e.preventDefault();
        break;
      case 'KeyP':
        input.pause = true;
        break;
      case 'KeyM':
        input.mute = true;
        break;
      default:
        break;
    }
  });

  window.addEventListener('keyup', (e) => {
    switch (e.code) {
      case 'KeyZ':
      case 'ShiftLeft':
      case 'ArrowLeft':
        setFlipper('left', false);
        break;
      case 'Slash':
      case 'ShiftRight':
      case 'ArrowRight':
        setFlipper('right', false);
        break;
      case 'Space':
        if (input.plunger) input.launch = true;
        input.plunger = false;
        e.preventDefault();
        break;
      default:
        break;
    }
  });

  // Mouse: left/right half = flippers; the far-right strip (plunger lane)
  // charges the plunger while held, launches on release.
  const pointerDown = (clientX) => {
    gesture();
    const rect = canvas.getBoundingClientRect();
    const fx = (clientX - rect.left) / rect.width;
    if (fx > 0.88) {
      input.plunger = true;
    } else if (fx < 0.5) {
      setFlipper('left', true);
      if (hooks.onFlipper) hooks.onFlipper('left');
    } else {
      setFlipper('right', true);
      if (hooks.onFlipper) hooks.onFlipper('right');
    }
  };

  const pointerUp = () => {
    if (input.plunger) input.launch = true;
    input.plunger = false;
    setFlipper('left', false);
    setFlipper('right', false);
  };

  canvas.addEventListener('mousedown', (e) => pointerDown(e.clientX));
  window.addEventListener('mouseup', pointerUp);
  // The plunger meter itself is a clickable plunger: it sits in the
  // far-right strip, so pressing it charges and releasing it launches.
  const plungerEl = document.getElementById('plunger');
  if (plungerEl) {
    plungerEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      gesture();
      input.plunger = true;
    });
    plungerEl.addEventListener('pointerup', pointerUp);
    plungerEl.addEventListener('pointercancel', () => { input.plunger = false; });
    plungerEl.addEventListener('pointerleave', () => { input.plunger = false; });
  }
  canvas.addEventListener('touchstart', (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) pointerDown(t.clientX);
  }, { passive: false });
  canvas.addEventListener('touchend', (e) => {
    e.preventDefault();
    pointerUp();
  }, { passive: false });

  // Lose focus mid-press: never leave a flipper stuck down.
  window.addEventListener('blur', () => {
    input.left = false;
    input.right = false;
    input.plunger = false;
  });
}
