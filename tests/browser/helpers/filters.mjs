import { expect } from '@playwright/test';
import { waitForSheet } from './sheets.mjs';

// Docked panels have an X. Phone sheets dismiss by tapping the shaded gap.
export async function dismissFilters(page) {
  const panel = page.locator('.filter-backdrop:visible').last();
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('button', { name: /^(Search cards|Apply filters|Back to .*)$/ })).toHaveCount(0);
  const close = panel.getByRole('button', { name: 'Close filters' });
  if (await panel.evaluate(el => el.classList.contains('desktop-tool-panel'))) await close.click();
  else {
    await expect(close).toHaveCount(0);
    await waitForSheet(panel.locator(':scope > .overlay-inner'));
    await panel.click({ position: { x: 8, y: 8 } });
  }
  await expect(panel).toHaveCount(0);
}
