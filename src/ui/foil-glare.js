// The finish belongs to the selected printing, not every card available in foil.
const foilGlareHtml = '<span class="foil-glare" role="img" aria-label="Foil"></span>';

function updateTileFoil(tile, foil) {
  const glare = tile.querySelector(':scope > .foil-glare');
  if (foil && !glare) tile.insertAdjacentHTML('beforeend', foilGlareHtml);
  else if (!foil) glare?.remove();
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
