import { expect } from '@playwright/test';

export async function waitForSheet(sheet) {
  await expect(sheet).toBeVisible();
  await sheet.evaluate(async el => {
    await new Promise(requestAnimationFrame);
    const opening = [...el.parentElement.getAnimations(), ...el.getAnimations()];
    await Promise.allSettled(opening.map(animation => animation.finished));
  });
}

export async function expectBottomSheet(page, sheet) {
  await waitForSheet(sheet);
  const { width, height } = page.viewportSize();
  // The Chromium fixtures have zero safe area insets.
  const top = Math.max(18, height * 0.06);
  await expect(sheet).toHaveCSS('border-radius', '24px 24px 0px 0px');
  await expect(async () => {
    const box = await sheet.boundingBox();
    expect(box.width).toBeCloseTo(Math.min(width, 600), 0);
    expect(box.x + box.width / 2).toBeCloseTo(width / 2, 0);
    expect(box.y).toBeGreaterThanOrEqual(top - 0.5);
    expect(box.height).toBeGreaterThan(0);
    expect(box.y + box.height).toBeCloseTo(height, 0);
  }).toPass({ timeout: 5000 });
  return sheet.boundingBox();
}
