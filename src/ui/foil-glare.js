// A fresh pattern per page load, stable when a grid recycles the same printing.
const foilSeed = Math.floor(Math.random() * 0x100000000);
function foilGlareHtml(key) {
  let hash = foilSeed;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
  const angle = 106 + (hash & 255) / 10;
  const phase = ((hash >>> 8) & 255) / 4 - 32;
  const width = 196 + ((hash >>> 16) & 63);
  return `<deckhand-foil class="foil-glare" role="img" aria-label="Foil"
    style="--foil-angle:${angle}deg;--foil-phase:${phase}%;--foil-width:${width}%"></deckhand-foil>`;
}

function updateTileFoil(tile, printing) {
  tile.querySelector(':scope > .foil-glare')?.remove();
  if (printing.f) tile.insertAdjacentHTML('beforeend', foilGlareHtml(printing.id));
}

// Virtualized grids replace their tiles while scrolling. Track only the hovered
// card and cap style writes at one per frame, even on high-polling-rate mice.
document.addEventListener('pointerover', (event) => {
  if (event.pointerType === 'touch' || !event.target.matches('img')) return;
  const tile = event.target.parentElement;
  const glare = tile.querySelector(':scope > .foil-glare');
  if (
    !glare ||
    glare.hasAttribute('data-lit') ||
    matchMedia('(prefers-reduced-motion: reduce)').matches
  )
    return;

  let frame = 0,
    x,
    y;
  const percent = (value) => Math.max(0, Math.min(100, value * 100)).toFixed(1) + '%';
  const paint = () => {
    frame = 0;
    const rect = glare.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    glare.style.setProperty('--light-x', percent((x - rect.left) / rect.width));
    glare.style.setProperty('--light-y', percent((y - rect.top) / rect.height));
  };
  const move = (e) => {
    x = e.clientX;
    y = e.clientY;
    if (!frame) frame = requestAnimationFrame(paint);
  };
  glare.dataset.lit = '';
  move(event);
  tile.addEventListener('pointermove', move);
  tile.addEventListener(
    'pointerleave',
    () => {
      tile.removeEventListener('pointermove', move);
      cancelAnimationFrame(frame);
      delete glare.dataset.lit;
      glare.style.removeProperty('--light-x');
      glare.style.removeProperty('--light-y');
    },
    { once: true },
  );
});

// Sensor permission and preferences belong to this device, not the synced account.
const foilTilt = (() => {
  const sensor = window.DeviceOrientationEvent;
  if (!sensor || !navigator.maxTouchPoints || !window.IntersectionObserver) return null;
  const key = 'deckhand:foilTilt';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const visible = new Set();
  let enabled = typeof sensor.requestPermission !== 'function';
  try {
    const saved = localStorage.getItem(key);
    if (saved !== null) enabled = saved === 'true';
  } catch {}

  let listening = false;
  let origin;
  let frame = 0;
  let x, y, targetX, targetY;
  const clamp = (value) => Math.max(5, Math.min(95, value));
  function reset(glare) {
    glare.style.removeProperty('--tilt-x');
    glare.style.removeProperty('--tilt-y');
    glare.removeAttribute('data-tilted');
  }

  function paint() {
    frame = 0;
    // Smooth sensor jitter and stop repainting once the phone is still.
    x += (targetX - x) * 0.25;
    y += (targetY - y) * 0.25;
    for (const glare of visible) {
      glare.style.setProperty('--tilt-x', Math.round(x) + '%');
      glare.style.setProperty('--tilt-y', Math.round(y) + '%');
      glare.dataset.tilted = '';
    }
    if (Math.abs(targetX - x) + Math.abs(targetY - y) > 0.5) frame = requestAnimationFrame(paint);
  }

  function orient({ beta, gamma }) {
    if (!Number.isFinite(beta) || !Number.isFinite(gamma)) return;
    // Project gravity onto the screen axes. This avoids jumps when the phone
    // passes vertical and the browser reverses the sign of gamma.
    const rad = Math.PI / 180;
    const angle = screen.orientation?.angle ?? window.orientation ?? 0;
    const a = angle * rad;
    const gx = Math.sin(gamma * rad) * Math.cos(beta * rad);
    const gy = Math.sin(beta * rad);
    const gz = Math.cos(gamma * rad) * Math.cos(beta * rad);
    const roll = gx * Math.cos(a) + gy * Math.sin(a);
    const pitch = Math.atan2(gy * Math.cos(a) - gx * Math.sin(a), gz);
    if (origin?.angle !== angle) {
      origin = { angle, roll, pitch };
      x = targetX = 32;
      y = targetY = 28;
    }
    const nextX = clamp(50 + (roll - origin.roll) * 165);
    const nextY = clamp(50 + Math.sin(pitch - origin.pitch) * 130);
    if (Math.abs(nextX - targetX) < 1 && Math.abs(nextY - targetY) < 1) return;
    targetX = nextX;
    targetY = nextY;
    if (!frame) frame = requestAnimationFrame(paint);
  }

  function sync() {
    const active = enabled && !reduced.matches && !document.hidden && visible.size > 0;
    if (active === listening) return;
    listening = active;
    if (active) window.addEventListener('deviceorientation', orient);
    else {
      window.removeEventListener('deviceorientation', orient);
      cancelAnimationFrame(frame);
      frame = 0;
      origin = null;
      visible.forEach(reset);
    }
  }

  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const glare = entry.target;
      if (entry.isIntersecting && glare.isConnected) visible.add(glare);
      else {
        visible.delete(glare);
        reset(glare);
      }
    }
    sync();
    if (listening && origin && !frame) frame = requestAnimationFrame(paint);
  });
  document.addEventListener('visibilitychange', sync);
  reduced.addEventListener('change', sync);
  // Collection grids recycle rows, including when a user changes printings.
  customElements.define(
    'deckhand-foil',
    class extends HTMLElement {
      connectedCallback() {
        observer.observe(this);
      }
      disconnectedCallback() {
        observer.unobserve(this);
        visible.delete(this);
        reset(this);
        sync();
      }
    },
  );

  return {
    get enabled() {
      return enabled;
    },
    async set(value) {
      let problem = '';
      if (value && typeof sensor.requestPermission === 'function') {
        try {
          const result = await sensor.requestPermission();
          if (result !== 'granted') problem = result === 'denied' ? 'denied' : 'unavailable';
        } catch (error) {
          problem = error.name === 'NotAllowedError' ? 'blocked' : 'unavailable';
        }
        value = !problem;
      }
      enabled = value;
      try {
        localStorage.setItem(key, String(enabled));
      } catch {}
      sync();
      return problem;
    },
  };
})();
