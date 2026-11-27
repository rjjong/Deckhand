export async function revealDeckCardActions(page) {
  const options = page.locator('#deckCardOptions[aria-expanded="false"]');
  if (await options.count()) await options.click();
}
