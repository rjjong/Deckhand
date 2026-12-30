export function railLink(page, key) {
  return page.locator(`.app > .app-navigation [data-rail-page="${key}"]`);
}

export async function openTool(page, key) {
  const link = railLink(page, key);
  if (await link.isVisible()) return link.click();
  const ids = {
    settings: 'menuSettings',
    judge: 'crRow',
    formatrules: 'fmtRulesRow',
    banlists: 'banListsRow',
    trade: 'tradeRow',
    limited: 'limitedRow',
    draft: 'draftRow',
  };
  if (!(await page.locator('.menu-page').isVisible())) await page.locator('#homeBtn').click();
  if (key !== 'menu') await page.locator('#' + ids[key]).click();
}

export async function openPreferencesEntry(page) {
  return openTool(page, (await railLink(page, 'settings').isVisible()) ? 'settings' : 'menu');
}
