import { auditContrast } from './helpers/contrast.mjs';
import { openTool, openPreferencesEntry, railLink } from './helpers/navigation.mjs';
import { revealDeckCardActions } from './helpers/deck-card.mjs';
import { markCurrentReleaseSeen } from './helpers/version.mjs';
import { test, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';

test.beforeEach(async ({ page, baseURL }) => {
  await markCurrentReleaseSeen(page);
  // Exercise local UI without making background requests to external APIs.
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/news') return route.fulfill({ json: { items: [] } });
    if (url.pathname.startsWith('/api/scryfall/')) return route.fulfill({ json: { object: 'list', data: [], has_more: false } });
    if (url.origin === baseURL) return route.continue();
    if (url.hostname === 'api.scryfall.com') return route.fulfill({ json: { object: 'list', data: [], has_more: false } });
    return route.abort();
  });
  await page.goto('/');
  await expect(page.locator('.app > .app-navigation')).toBeVisible();
});

async function holdLifeCenter(page, project, verify) {
  const bounds = await page.locator('#lifeCogBtn').boundingBox();
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + bounds.height / 2;
  if (project === 'mobile') {
    const session = await page.context().newCDPSession(page);
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    try { await verify(); }
    finally {
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await session.detach();
    }
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    try { await verify(); }
    finally { await page.mouse.up(); }
  }
}

test('primary tabs and Life open their pages or desktop panels', async ({ page }, info) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const nav = page.locator('.app > .app-navigation');
  const desktop = info.project.name === 'desktop';
  await expect(nav.locator('.banner-tabs button')).toHaveCount(desktop ? 4 : 5);
  expect((await nav.boundingBox()).height).toBe(info.project.name === 'desktop' ? page.viewportSize().height - 64 : 60);
  expect((await nav.locator('.banner-tabs button').first().boundingBox()).height).toBeGreaterThanOrEqual(44);
  await expect(nav.locator('.banner-tabs .tab-label')).toHaveText(['Decks', 'Collection', 'Search', 'Inspiration', ...(desktop ? [] : ['Life'])]);
  await expect(page.locator('#capBack, .ov-back')).toHaveCount(0);
  for (const [name, title] of [['Decks', 'MY DECKS'], ['Collection', 'COLLECTION'], ['Search', 'SEARCH'], ['Inspiration', 'INSPIRATION'], ['Life', 'LIFE TRACKER']]) {
    await nav.getByRole('button', { name, exact: true }).click();
    if (desktop && name === 'Life') {
      await expect(nav.locator('.rail-tools [data-rail-page="life"]')).toHaveAttribute('aria-expanded','true');
      continue;
    }
    await expect(page.locator('#brandTitle')).toHaveText(title);
    await expect(nav.getByRole('button', { name, exact: true })).toHaveAttribute('aria-current', 'page');
  }
  await expect(page.getByRole('button', { name: 'New game' })).toBeVisible();
  await page.getByRole('button', { name: 'Saved games' }).click();
  await expect(page.locator('#lifeRestoreSheet')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#lifeRestoreSheet')).toHaveCount(0);
  await page.getByRole('button', { name: 'New game' }).click();
  await expect(page.locator('#lifeSetupScreen')).toBeVisible();
  await expect(page.locator('#startGameBtn')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Life setup fits the desktop panel or mobile screen and starts the chosen format and layout', async ({page},info)=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.evaluate(()=>{state.guild='dimir';applyTheme();});
  await page.locator('.app > .app-navigation').getByRole('button',{name:'Life',exact:true}).click();
  if(info.project.name==='desktop'){
    await expect(page.locator('#life-panel .hub-intro')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    await expect(page.locator('#lifeNewGame')).not.toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  }
  await page.getByRole('button',{name:'New game'}).click();
  const setup=page.getByRole('dialog',{name:'New game',exact:true});
  const content=setup.locator('.life-setup-body');
  if(info.project.name==='desktop'){
    for(const selector of ['.panel-card','.tool-panel-heading']){
      await expect(setup.locator(selector).first()).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    }
    await expect(setup.locator('.llay:not(.on)').first()).not.toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  }
  await expect(setup.getByRole('heading', { name: 'Table layout', exact: true })).toBeVisible();
  await expect(setup.locator('[data-setup-lay]')).toHaveCount(12);
  for (const grid of await setup.locator('.llay-grid').all()) {
    const bounds = await grid.boundingBox();
    expect(bounds.height / bounds.width).toBeCloseTo(19/9,1);
    await expect(grid.locator('i').first()).toHaveCSS('background-image', /linear-gradient/);
    expect(await grid.evaluate(el => [...el.querySelectorAll('b')].every(b => {
      const seat = b.parentElement.getBoundingClientRect();
      const text = b.getBoundingClientRect();
      return text.left >= seat.left && text.right <= seat.right && text.top >= seat.top && text.bottom <= seat.bottom;
    }))).toBe(true);
  }
  expect(await setup.locator('[data-setup-lay="4m"] b').evaluateAll(seats => seats.map(b=>b.style.transform)))
    .toEqual(['rotate(180deg)','rotate(90deg)','rotate(270deg)','rotate(0deg)']);
  await setup.locator('[data-lifefmt="paupercommander"]').click();
  await expect(setup.locator('.llay-grid b').last()).toHaveText('30');
  await setup.locator('[data-lifefmt="commander"]').click();
  await expect(setup.locator('.llay-grid b').first()).toHaveText('40');
  await expect(setup.locator('[data-lifefmt]')).toHaveCount(4);
  expect(await content.evaluate(el=>el.scrollTop)).toBe(0);
  await mkdir('var/previews',{recursive:true});
  await page.screenshot({path:`var/previews/life-setup-${info.project.name}.png`});
  const original=page.viewportSize();
  for(const size of [original,{width:320,height:480}]){
    await page.setViewportSize(size);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    await expect(setup.locator('.app-overlay-header')).toBeVisible();
    const docked = info.project.name === 'desktop' && size.width >= 1000;
    expect(await setup.boundingBox()).toEqual(docked ? {x:210,y:64,width:460,height:size.height-64} : {x:0,y:0,...size});
    const header=await setup.locator('.app-overlay-header').boundingBox();
    const nav=await setup.locator('.app-navigation').boundingBox();
    const footer=await setup.locator('.life-setup-footer').boundingBox();
    const bounds=await content.boundingBox();
    expect(bounds.y).toBeCloseTo(header.y,0);
    expect(bounds.y+bounds.height).toBeCloseTo(footer.y,0);
    expect(footer.y+footer.height).toBeCloseTo(docked ? size.height : nav.y,0);
    expect(await content.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    await content.evaluate(el=>el.scrollTop=el.scrollHeight);
    expect(await content.evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
    expect(await setup.locator('.app-overlay-header').boundingBox()).toEqual(header);
    expect(await setup.locator('.life-setup-footer').boundingBox()).toEqual(footer);
    await expect(setup.locator('#startGameBtn')).toBeInViewport();
  }
  await setup.locator('[data-lifefmt="constructed"]').click();
  await expect(setup.locator('[data-lifefmt="constructed"]')).toHaveAttribute('aria-pressed','true');
  await expect(setup.locator('.llay-grid b').first()).toHaveText('20');
  await expect(setup.locator('.life-layout-section')).toBeHidden();
  await expect(page.locator('#lifeOverlay')).toHaveCount(0);
  await page.setViewportSize(original);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await expect(setup.locator('.life-layout-section')).toBeHidden();
  await setup.locator('#startGameBtn').click();
  await expect(setup).toHaveCount(0);
  await expect(page.locator('#lifeGrid .life-card-v2')).toHaveCount(2);
  expect(await page.evaluate(()=>state.life.players.map(p=>p.life))).toEqual([20,20]);
  await expect.poll(()=>page.evaluate(()=>state.life.spinning)).toBe(false);
  const firstPlayer = await page.evaluate(() => ({
    start: state.life.startIdx,
    active: state.life.turnIdx,
    history: state.life.history.find(event => event.type === 'first-player')?.player,
  }));
  expect([0, 1]).toContain(firstPlayer.start);
  expect(firstPlayer).toEqual({ start: firstPlayer.start, active: firstPlayer.start, history: firstPlayer.start });
  await expect(page.locator('#lifeGrid .medal-badge')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Life setup cancellation and navigation return to the app without leaving a table open', async ({page},info)=>{
  await page.locator('.app > .app-navigation').getByRole('button',{name:'Life',exact:true}).click();
  for(const action of ['close','back','navigate']){
    await page.getByRole('button',{name:'New game'}).click();
    const setup=page.locator('#lifeSetupScreen');
    await expect(setup).toBeVisible();
    if(action==='close') await setup.locator('#lifeSetupCancel').click();
    else if(action==='back') await page.goBack();
    else await (info.project.name==='desktop' ? page.locator('.app > .app-navigation') : setup).getByRole('button',{name:'Search',exact:true}).click();
    await expect(setup).toHaveCount(0);
    await expect(page.locator('#lifeOverlay')).toHaveCount(0);
    expect(await page.evaluate(()=>state.lifeOpen)).toBe(false);
    await expect(workspaceTitle(page)).toHaveText(action==='navigate'?/SEARCH/i:/LIFE TRACKER/i);
  }
});

test('Life table menus keep dice, history, settings and exact life editing usable on small screens', async ({page},info)=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.evaluate(()=>{
    state.guild='dimir';applyTheme();switchPage('life');
    state.life.count=2;state.life.layout='2f';state.life.setupDone=true;
    state.life.history=Array.from({length:40},(_,i)=>`Game event ${40-i}`);
    openLifeOverlay();
  });
  await page.locator('[data-setlife="0"]').click({delay:620});
  await page.locator('#setLifeInput').fill('37');
  await page.locator('#setLifeOk').click();
  expect(await page.evaluate(()=>state.life.players[0].life)).toBe(37);
  await page.locator('[data-setlife="0"]').click({delay:620});
  await page.locator('#setLifeInput').fill('5');
  await page.keyboard.press('Escape');
  expect(await page.evaluate(()=>state.life.players[0].life)).toBe(37);
  await page.locator('#lifeCogBtn').click();
  const menu=page.getByRole('dialog',{name:'Table menu'});
  await expect(menu.locator('.lm-opt')).toHaveText(['Settings','Restart','Judge','Dice','History']);
  await mkdir('var/previews',{recursive:true});
  await page.screenshot({path:`var/previews/life-table-menu-${info.project.name}.png`,animations:'disabled'});
  await menu.locator('#mDice').click();
  const dice=page.getByRole('dialog',{name:'Dice',exact:true});
  await expect(dice.locator('[data-die]')).toHaveCount(8);
  await dice.locator('[data-die="6"]').click();
  await expect(dice).toHaveCount(0);
  await expect(page.locator('#diceResultPop')).toBeVisible();
  await page.locator('#diceResultPop').click();
  expect(await page.evaluate(()=>state.life.history.some(event=>event.type==='dice'))).toBe(false);
  await expect(menu).toHaveCount(0);
  await page.locator('#lifeCogBtn').click();
  await page.locator('#mHistory').click();
  const history=page.getByRole('dialog',{name:'History',exact:true});
  await expect(history.locator('.life-history-row').first()).toHaveText('−3');
  await page.setViewportSize({width:320,height:480});
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const header=await history.locator('.life-history-heading').boundingBox();
  await history.locator('.life-history-scroll').evaluate(el=>el.scrollTop=500);
  expect(await history.locator('.life-history-scroll').evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
  expect(await history.locator('.life-history-heading').boundingBox()).toEqual(header);
  await history.locator('[data-life-close]').click();
  await expect(history).toHaveCount(0);
  await page.locator('#lifeCogBtn').click();
  await page.locator('#mLifeSettings').click();
  const settings=page.locator('#lifeSettingsPanel .life-popup');
  await expect(settings.locator('button')).toHaveCount(1);
  const bounds=await settings.boundingBox();
  expect(bounds.y).toBeGreaterThanOrEqual(16);
  expect(bounds.y+bounds.height).toBeLessThanOrEqual(464);
  expect(await settings.locator('.life-popup-body').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  const poison=settings.getByRole('checkbox',{name:'Track Poison',exact:true});
  const track=poison.locator('..').locator('.track');
  const knob=poison.locator('..').locator('.knob');
  await expect(track).toHaveCSS('border-top-width','0px');
  const trackBox=await track.boundingBox(),knobBox=await knob.boundingBox();
  expect(knobBox.y-trackBox.y).toBeCloseTo((trackBox.height-knobBox.height)/2,1);
  expect(knobBox.x+knobBox.width).toBeCloseTo(trackBox.x+trackBox.width-3,1);
  await poison.uncheck();
  await expect.poll(async()=> (await knob.boundingBox()).x-trackBox.x).toBeCloseTo(3,1);
  expect(await page.evaluate(()=>state.life.settings.poison)).toBe(false);
  await expect(settings.getByRole('checkbox',{name:'Rotate for Pass-and-Play',exact:true})).toHaveCount(0);
  await page.screenshot({path:`var/previews/life-settings-small-${info.project.name}.png`});
  await settings.locator('[data-life-close]').click();
  await expect(settings).toHaveCount(0);
  await page.locator('#lifeCogBtn').click();
  await page.locator('#restartLifeBtn').click();
  await expect(page.locator('#inAppConfirm')).toBeVisible();
  await page.locator('#iacCancel').click();
  await expect(page.locator('#lifeMenuPop')).toHaveCount(0);
  expect(await page.evaluate(()=>state.life.setupDone)).toBe(true);
  await page.locator('#lifeCogBtn').click();
  await page.locator('#restartLifeBtn').click();
  await page.locator('#iacOk').click();
  await expect(page.locator('#lifeSetupScreen')).toBeVisible();
  await page.locator('[data-setup-lay="3t"]').click();
  await page.locator('#startGameBtn').click();
  await expect(page.locator('#lifeGrid .life-card-v2')).toHaveCount(3);
  await expect(page.locator('#lifeSettingsPanel .life-popup')).toHaveCount(0);
  expect(await page.evaluate(()=>state.life.players.map(p=>p.life))).toEqual([40,40,40]);
  await expect.poll(()=>page.evaluate(()=>state.life.spinning)).toBe(false);
  await page.locator('#lifeCogBtn').press('Shift+Enter');
  await page.locator('#iacOk').click();
  await expect(page.locator('#lifeOverlay')).toHaveCount(0);
  await expect(workspaceTitle(page)).toHaveText(/LIFE TRACKER/i);
  expect(errors).toEqual([]);
});

test('Life radial controls fit the viewport, open Judge, and confirm leaving on hold', async ({page},info)=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.locator('.app > .app-navigation').getByRole('button',{name:'Life',exact:true}).click();
  await page.evaluate(()=>{
    state.guild='dimir';applyTheme();
    state.life.count=4;state.life.layout='4q';state.life.setupDone=true;
    state._cr=[{n:'100',t:'General rules.'}];
    openLifeOverlay();
  });
  await page.locator('#lifeCogBtn').click();
  const radial=page.getByRole('dialog',{name:'Table menu'});
  await expect(radial.locator('.lm-opt').first()).toHaveCSS('border-radius','999px');
  await radial.locator('.lm-opt').last().evaluate(button=>Promise.all(button.getAnimations().map(animation=>animation.finished)));
  const original=page.viewportSize();
  for(const size of [original,{width:320,height:480},{width:844,height:390}]){
    await page.setViewportSize(size);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const buttons=await radial.locator('.lm-opt').all();
    for(const button of buttons){
      const b=await button.boundingBox();
      expect(b.x).toBeGreaterThanOrEqual(8);
      expect(b.y).toBeGreaterThanOrEqual(8);
      expect(b.x+b.width).toBeLessThanOrEqual(size.width-8);
      expect(b.y+b.height).toBeLessThanOrEqual(size.height-8);
      expect(await button.evaluate(el=>el.offsetWidth>el.offsetHeight)).toBe(true);
    }
  }
  const rotations=await radial.locator('.lm-opt').evaluateAll(buttons=>buttons.map(button=>parseFloat(button.style.getPropertyValue('--rotation'))));
  expect(rotations.filter(rotation=>Math.abs(rotation)>0.01)).toHaveLength(4);
  await page.setViewportSize(original);
  await radial.locator('#lifeJudgeBtn').click();
  const judge=page.getByRole('dialog',{name:'Ask AI judge'});
  await expect(judge).toBeVisible();
  expect(await judge.boundingBox()).toEqual({x:0,y:0,...original});
  await expect(page.locator('#lifeOverlay')).toHaveAttribute('inert','');
  await judge.getByRole('button',{name:'Read the Comprehensive Rules'}).click();
  await expect(page.locator('#crOverlay .ov-title')).toHaveText('Comprehensive Rules');
  await page.goBack();
  await expect(judge).toBeVisible();
  await judge.getByRole('button',{name:'Back',exact:true}).click();
  await expect(page.locator('#crOverlay')).toHaveCount(0);
  await expect(page.locator('#lifeCogBtn')).toBeFocused();
  await expect(radial).toHaveCount(0);
  await expect(page.locator('#lifeOverlay')).toBeVisible();
  const totals=await page.evaluate(()=>state.life.players.map(p=>p.life));
  await page.locator('#lifeCogBtn').click();
  await page.mouse.click(4,4);
  await expect(radial).toHaveCount(0);
  expect(await page.evaluate(()=>state.life.players.map(p=>p.life))).toEqual(totals);
  await page.locator('#lifeCogBtn').click();
  await page.keyboard.press('Escape');
  await expect(radial).toHaveCount(0);
  await expect(page.locator('#lifeOverlay')).toBeVisible();
  const confirm=page.getByRole('alertdialog',{name:'Leave Life Tracker?'});
  await holdLifeCenter(page,info.project.name,()=>expect(confirm).toBeVisible());
  await confirm.getByRole('button',{name:'Cancel'}).click();
  await expect(page.locator('#lifeOverlay')).toBeVisible();
  await expect(radial).toHaveCount(0);
  await page.locator('#lifeCogBtn').click();
  await radial.getByRole('button',{name:'Leave Life Tracker'}).click();
  await expect(page.locator('#lifeOverlay')).toHaveCount(0);
  await expect.poll(()=>page.evaluate(()=>lifeSavesAll().find(g=>g.id===state.life.gameId)?.d.players.map(p=>p.life))).toEqual(totals);
  expect(errors).toEqual([]);
});

test('Life turn timer faces the active seat, advances on hold, and pauses on exit', async ({ page }, info) => {
  await openTool(page, 'settings');
  await page.locator('#lifeTrackerSettingsRow').click();
  const setting = page.getByRole('dialog', { name: 'Life Tracker', exact: true });
  await expect(setting.getByRole('group', { name: 'Dice theme' })).toBeVisible();
  const enabled = setting.getByRole('checkbox', { name: 'Enable turn timer' });
  await expect(enabled).not.toBeChecked();
  await enabled.check();
  await setting.getByRole('button', { name: 'Done' }).click();
  await page.reload();
  await expect.poll(() => page.evaluate(() => state.homeLoaded && state.lifeTurnTimer)).toBe(true);
  await page.evaluate(() => {
    dismissAllOverlays();
    switchPage('life');
    Object.assign(state.life, { count: 4, layout: '4q', setupDone: true, turnNum: 1 });
    ensureLifePlayers()[1].defeated = true;
    setLifeTurn(0);
    render();
  });
  await expect(page.locator('.life-page .hub-intro h1')).toHaveText('Gather your table.');
  await page.locator('#lifeResume').click();
  const center = page.locator('#lifeCogBtn');
  const clock = page.locator('#lifeTurnTime');
  const active = page.locator('#lifeGrid .life-card-v2.active-turn');
  const menu = page.getByRole('dialog', { name: 'Table menu' });
  const timerAngle = () => center.evaluate(button => {
    const orientation = new DOMMatrix(getComputedStyle(button.querySelector('.life-turn-display')).transform);
    const degrees = Math.atan2(orientation.b, orientation.a) * 180 / Math.PI;
    return (Math.round(degrees * 10) + 3600) % 3600 / 10;
  });
  await expect(active).toHaveAttribute('data-idx', '0');
  await expect.poll(timerAngle).toBe(135);
  await expect(clock).toHaveText('0:01');
  await holdLifeCenter(page, info.project.name, () => expect(active).toHaveAttribute('data-idx', '3'));
  await expect(menu).toHaveCount(0);
  await expect(clock).toHaveText('0:00');
  await expect(center.locator('.life-turn-number')).toHaveText('Turn 2');
  await expect.poll(timerAngle).toBe(315);
  const viewport = page.viewportSize();
  await page.setViewportSize({ width: 660, height: 660 });
  await expect.poll(timerAngle).toBe(315);
  await page.setViewportSize(viewport);
  await expect.poll(timerAngle).toBe(315);
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({ path: `var/previews/life-turn-timer-${info.project.name}.png` });

  await center.click();
  await expect(menu.getByRole('button', { name: 'Leave Life Tracker' })).toBeVisible();
  await page.locator('#lifeMenuShield').click({ position: { x: 5, y: 5 } });
  await expect(menu).toHaveCount(0);
  await expect(active).toHaveAttribute('data-idx', '3');
  await page.evaluate(() => { state.life.turnStartedAt -= 64000; });
  await expect(clock).toHaveText(/^1:0[4-9]$/);
  await center.click();
  await menu.getByRole('button', { name: 'Leave Life Tracker' }).click();
  await expect(page.locator('#lifeOverlay')).toHaveCount(0);
  const saved = await page.evaluate(() => lifeSavesAll()[0].d);
  expect(saved).toMatchObject({ turnIdx: 3, turnNum: 2 });
  expect(saved.turnElapsedMs).toBeGreaterThan(64000);
  expect(await page.evaluate(() => state.life.turnStartedAt)).toBeNull();

  await page.locator('#lifeSavedGames').click();
  await page.locator('#lifeRestoreSheet [data-lr="0"]').click();
  await expect(active).toHaveAttribute('data-idx', '3');
  await expect(clock).toHaveText(/^1:0[4-9]$/);
  await center.click();
  await menu.getByRole('button', { name: 'Settings' }).click();
  const tableSettings = page.getByRole('dialog', { name: 'Settings', exact: true });
  await tableSettings.getByRole('checkbox', { name: 'Turn timer' }).uncheck();
  await tableSettings.getByRole('button', { name: 'Close' }).click();
  await expect(active).toHaveCount(0);
  await expect(clock).toBeHidden();
});

test('Life title bar settings apply to New Game', async ({ page }) => {
  const life = page.locator('.app > .app-navigation').getByRole('button', { name: 'Life', exact: true });
  await life.click();
  await expect(page.getByRole('heading', { name: 'Gather your table.' })).toBeVisible();
  const settings = page.locator('.app > .app-header, #life-panel .app-titlebar')
    .getByRole('button', { name: 'Life Tracker Settings' });
  const dialog = page.getByRole('dialog', { name: 'Life Tracker Settings' });
  await settings.click();
  await expect(dialog.getByRole('checkbox', { name: 'Rotate for Pass-and-Play' })).toHaveCount(0);
  await dialog.getByRole('checkbox', { name: 'Track Poison' }).uncheck();
  await dialog.getByRole('checkbox', { name: 'Turn timer' }).check();
  await page.keyboard.press('Escape');
  await expect(settings).toBeFocused();
  await page.reload();
  await life.click();
  await settings.click();
  await expect(dialog.getByRole('checkbox', { name: 'Track Poison' })).not.toBeChecked();
  await expect(dialog.getByRole('checkbox', { name: 'Turn timer' })).toBeChecked();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.locator('#lifeNewGame').click();
  const setup = page.getByRole('dialog', { name: 'New game' });
  await expect(setup.locator('.hub-intro, .hub-footnote')).toHaveCount(0);
  await expect(setup.getByRole('heading', { name: 'Format', exact: true })).toBeVisible();
  await expect(setup.getByRole('heading', { name: 'Table layout', exact: true })).toBeVisible();
  await setup.locator('[data-setup-lay="2f"]').click();
  await setup.locator('#startGameBtn').click();
  await expect(page.locator('#lifeGrid .life-card-v2')).toHaveCount(2);
  await expect(page.locator('#lifeGrid .life-card-v2[data-idx="0"]')).toHaveAttribute('data-rot', '180');
  await expect(page.locator('#lifeGrid .life-card-v2[data-idx="1"]')).toHaveAttribute('data-rot', '0');
  await expect(page.locator('#lifeCogBtn #lifeTurnTime')).toBeVisible();
  expect(await page.evaluate(() => state.life.settings.poison)).toBe(false);
});

test('Life history aligns events by seat and scrolls sideways past four players', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 640 });
  await page.evaluate(() => {
    switchPage('life');
    Object.assign(state.life, { count: 6, layout: '6q', setupDone: true });
    const players = ensureLifePlayers();
    players.forEach((player, index) => { player.name = `Seat ${index + 1}`; });
    state.life.history = [
      { type: 'dice', player: 3, label: 'Highest roll' },
      { type: 'dice', label: 'Coin toss', detail: 'Heads' },
      'Rolled a d20: 14',
      'Seat 4: Energy 3.',
      'Seat 3: life +2 → 42',
    ];
    openLifeOverlay();
    adjustLifeField(0, 'life', -1);
    adjustLifeField(0, 'life', -1);
    adjustLifeField(4, 'poison', 2);
    adjustLifeField(0, 'life', -1);
    adjustLifeField(5, 'dmg', 3, 0);
    lifeSetMonarch(1);
    lifeSetInitiative(4);
    players[0].counters.energy.enabled = true;
    adjustLifeCounter(0, 'energy');
    // History stays tied to the seat after a name edit.
    players[0].name = 'Renamed';
  });
  await page.locator('#lifeCogBtn').click();
  await page.locator('#mHistory').click();
  const history = page.getByRole('dialog', { name: 'History', exact: true });
  await expect(history.getByRole('columnheader')).toHaveText([
    'Renamed', 'Seat 2', 'Seat 3', 'Seat 4', 'Seat 5', 'Seat 6',
  ]);
  expect(await history.boundingBox()).toEqual({ x: 0, y: 0, width: 390, height: 640 });
  const rows = history.locator('tbody tr');
  const entries = [[4, '+'], [1, '+'], [5, '+3'], [0, '−1'], [4, '+2'], [0, '−2'], [2, '+2']];
  await expect(rows).toHaveCount(entries.length);
  for (const [index, [seat, value]] of entries.entries()) {
    const cell = rows.nth(index).getByRole('cell').nth(seat);
    await expect(cell.getByRole('button')).toHaveText(value);
    await expect(cell.locator('.life-history-icon svg')).toHaveCount(1);
  }
  const undo=history.getByRole('button',{name:'Undo',exact:true});
  const redo=history.getByRole('button',{name:'Redo',exact:true});
  await expect(redo).toBeDisabled();
  for(let n=0;n<3;n++)await undo.click();
  expect(await page.evaluate(()=>[state.life.players[5].life,state.life.players[5].dmg[0]])).toEqual([40,0]);
  for(let n=0;n<3;n++)await redo.click();
  expect(await page.evaluate(()=>[state.life.players[5].life,state.life.players[5].dmg[0]])).toEqual([37,3]);
  await expect(redo).toBeDisabled();
  const damage = history.getByRole('button', { name: 'Seat 6, +3 commander damage' });
  await damage.click();
  const damageDetail = page.getByRole('dialog', { name: '+3 commander damage' });
  await expect(damageDetail).toContainText('From Renamed');
  await expect(damageDetail).toContainText('Commander damage total 0 → 3');
  await expect(damageDetail).toContainText('Life total 40 → 37');
  await damageDetail.getByRole('button', { name: 'Close' }).click();
  await expect(damageDetail).toHaveCount(0);
  await expect(damage).toBeFocused();
  const poison = history.getByRole('button', { name: 'Seat 5, +2 poison' });
  await poison.press('Enter');
  await expect(page.getByRole('dialog', { name: '+2 poison' })).toContainText('Poison total 0 → 2');
  await page.goBack();
  await expect(poison).toBeFocused();
  await history.getByRole('button', { name: 'Renamed, −1 life' }).click();
  await expect(page.getByRole('dialog', { name: '−1 life' })).toContainText('Life total 38 → 37');
  await page.keyboard.press('Escape');
  await expect(history).toBeVisible();
  const scroll = history.getByRole('region', { name: 'Game timeline' });
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({ path: `var/previews/life-timeline-${test.info().project.name}.png`, animations: 'disabled' });
  await scroll.evaluate((element) => { element.scrollLeft = element.scrollWidth; });
  expect(await scroll.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  await page.goBack();
  await expect(history).toHaveCount(0);
  await expect(page.locator('#lifeCogBtn')).toBeFocused();
});

test('Life saved-game and dungeon menus restore games and retain room progress', async ({page},info)=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.evaluate(()=>{
    localStorage.setItem(LS_PREFIX+'lifeSaves',JSON.stringify([{id:'life-test',t:Date.now(),d:{count:2,layout:'2f',rotate:false,turnNum:3,turnIdx:0,startIdx:0,history:['Saved event'],players:[{name:'Alice',life:31,poison:0,dmg:[],medal:true},{name:'Bob',life:27,poison:0,dmg:[]}]}}]));
    state.guild='dimir';applyTheme();switchPage('life');
  });
  await page.locator('#lifeSavedGames').click();
  const saved=page.getByRole('dialog',{name:'Saved games',exact:true});
  await expect(saved.locator('[data-lr]')).toHaveCount(1);
  await saved.locator('[data-life-close]').click();
  await expect(saved).toHaveCount(0);
  await page.locator('#lifeSavedGames').click();
  await saved.locator('[data-lr="0"]').click();
  await expect(page.locator('#lifeOverlay')).toBeVisible();
  await expect(page.locator('[data-setlife]')).toHaveText(['31','27']);
  await expect(page.locator('#lifeGrid .medal-badge')).toHaveCount(0);
  expect(await page.evaluate(()=>state.life.turnNum)).toBe(3);
  await page.locator('.submenu-toggle[data-idx="0"]').click();
  await page.locator('[data-ldungeon="0"]').click();
  const dungeon=page.getByRole('dialog',{name:'Dungeons',exact:true});
  await expect(dungeon.locator('.dg-grid .dg-card')).toHaveCount(4);
  await expect(dungeon.locator('h2, .hub-eyebrow, .life-popup-head, #dgOk')).toHaveCount(0);
  await expect(dungeon.getByRole('button',{name:'Done',exact:true})).toHaveCount(0);
  await expect(dungeon.locator('#dgAll')).toHaveCount(0);

  await dungeon.locator('.dg-grid .dg-card').first().click();
  const all = dungeon.getByRole('button',{name:'All dungeons',exact:true});
  const close = dungeon.getByRole('button',{name:'Close',exact:true});
  await expect(all.locator('svg')).toHaveCount(1);
  expect((await all.textContent()).trim()).toBe('');
  await expect(all).toHaveCSS('border-top-width','0px');
  expect((await all.boundingBox()).x).toBeLessThan((await close.boundingBox()).x);
  expect((await all.boundingBox()).y).toBe((await close.boundingBox()).y);
  await all.click();
  await expect(dungeon.locator('.dg-grid .dg-card')).toHaveCount(4);
  await dungeon.locator('.dg-grid .dg-card').first().click();

  await dungeon.locator('.dg-spot.next').first().click();
  expect(await page.evaluate(()=>state.life.players[0].dg?.room)).toBeTruthy();
  await mkdir('var/previews',{recursive:true});
  await page.screenshot({path:`var/previews/life-dungeon-${info.project.name}.png`});
  await page.setViewportSize({width:320,height:480});
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  expect(await dungeon.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  expect(await dungeon.locator('.life-popup-footer button').evaluateAll(buttons=>buttons.every(b=>b.scrollWidth<=b.clientWidth))).toBe(true);
  await dungeon.locator('[data-life-close]').click();
  await expect(dungeon).toHaveCount(0);
  expect(await page.evaluate(()=>state.life.players[0].dg?.room)).toBeTruthy();
  expect(errors).toEqual([]);
});

test('Life tracks Monarch and Initiative independently with crown and torch badges', async ({page},info)=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.locator('.app > .app-navigation').getByRole('button',{name:'Life',exact:true}).click();
  await page.evaluate(()=>{
    state.guild='dimir';applyTheme();
    state.life.count=4;state.life.layout='4q';state.life.setupDone=true;
    openLifeOverlay();
  });
  const card=index=>page.locator(`.life-card-v2[data-idx="${index}"]`);
  const edit=async index=>{
    await page.locator(`.submenu-toggle[data-idx="${index}"]`).click();
    await expect(card(index)).toHaveClass(/focused/);
  };
  const done=async()=>{
    await page.locator('.submenu-toggle.done').click();
    await expect(page.locator('.life-card-v2.focused')).toHaveCount(0);
  };
  const initiative=async index=>{
    await card(index).getByRole('button',{name:'Dungeon',exact:true}).click();
    await page.locator('#lifeDgSheet').getByRole('button',{name:'Initiative',exact:true}).click();
    await page.locator('#lifeDgSheet [data-life-close]').click();
    await expect(page.locator('#lifeDgSheet')).toHaveCount(0);
  };
  await edit(0);
  await expect(card(0).locator('[data-linitiative]')).toHaveCount(0);
  await card(0).getByRole('button',{name:'Monarch',exact:true}).click();
  await initiative(0);
  await expect(card(0).locator('.life-role-icon')).toHaveCount(0);
  await expect(card(0).locator('.lf-extras button')).toHaveCount(4);
  await expect(card(0).getByRole('button',{name:'Monarch',exact:true})).toHaveAttribute('aria-pressed','true');
  await done();
  await expect(card(0).locator('.life-role-corner .life-role-icon')).toHaveCount(2);
  await expect(card(0).locator('.life-player-name .life-role-icon')).toHaveCount(0);
  const corner=await card(0).locator('.life-player-footer').evaluate(el=>{
    const roles=el.querySelector('.life-roles');
    return {left:roles.offsetLeft,width:el.clientWidth,rolesRight:roles.offsetLeft+roles.offsetWidth};
  });
  expect(corner.left).toBe(0);
  expect(corner.rolesRight).toBeLessThan(corner.width/2);
  await edit(1);
  await expect(card(0).locator('.dmg-overlay .life-role-icon')).toHaveCount(0);
  await initiative(1);
  await done();
  await expect(card(0).locator('.linitiative')).toHaveCount(0);
  await expect(card(0).locator('.lmonarch')).toBeVisible();
  await expect(card(1).locator('.linitiative')).toBeVisible();
  await edit(1);
  await card(1).getByRole('button',{name:'Monarch',exact:true}).click();
  await done();
  await expect(card(0).locator('.lmonarch')).toHaveCount(0);
  await expect(card(1).locator('.life-role-icon')).toHaveCount(2);
  await mkdir('var/previews',{recursive:true});
  await page.screenshot({path:`var/previews/life-crown-torch-${info.project.name}.png`});
  await expect.poll(()=>page.evaluate(()=>{
    const saved=lifeSavesAll().find(g=>g.id===state.life.gameId);
    return saved?.d.players.map(p=>[p.monarch,p.initiative]);
  })).toEqual([[false,false],[true,true],[false,false],[false,false]]);
  await page.evaluate(()=>{dismissAllOverlays('life-panel');render();});
  await page.locator('#lifeSavedGames').click();
  await page.locator('[data-lr="0"]').click();
  await expect(card(1).locator('.life-role-icon')).toHaveCount(2);
  await edit(1);
  await initiative(1);
  await done();
  await expect(card(1).locator('.linitiative')).toHaveCount(0);
  await expect(card(1).locator('.lmonarch')).toBeVisible();
  await page.locator('#lifeCogBtn').click();
  await page.locator('#restartLifeBtn').click();
  await page.locator('#iacOk').click();
  await page.locator('#startGameBtn').click();
  await expect(page.locator('.life-role-icon')).toHaveCount(0);
  expect(await page.evaluate(()=>state.life.players.every(p=>!p.monarch&&!p.initiative))).toBe(true);
  expect(errors).toEqual([]);
});

test('Undercity shows its dungeon face, follows room choices and keeps Initiative after completion', async ({page},info)=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.evaluate(()=>{
    state.guild='dimir';applyTheme();switchPage('life');
    state.life.count=2;state.life.layout='2f';state.life.setupDone=true;
    openLifeOverlay();
  });
  await page.locator('.submenu-toggle[data-idx="0"]').click();
  await page.locator('[data-ldungeon="0"]').click();
  await page.locator('#lifeDgSheet [data-linitiative="0"]').click();
  const dungeon=page.getByRole('dialog',{name:'Dungeons',exact:true});
  const undercity=dungeon.locator('.dg-grid [data-dgcard="uc"]');
  await expect(undercity.locator('.dg-card-name')).toHaveText('Undercity');
  await expect(undercity.locator('img')).toHaveAttribute('src',/cards\.scryfall\.io\/normal\/front\/2\/c\/2c65185b-6cf0-451d-985e-56aa45d9a57d\.jpg/);
  await undercity.click();
  await expect(dungeon.locator('.dg-card.big img')).toHaveAttribute('alt','Undercity');
  await expect(dungeon.locator('.dg-spot.next')).toHaveAttribute('data-room','Secret Entrance');
  await dungeon.locator('[data-room="Secret Entrance"]').click();
  expect(await page.evaluate(()=>state.life.players[0].dg)).toEqual({id:'uc',room:'Secret Entrance'});
  expect(await dungeon.locator('.dg-spot.next').evaluateAll(nodes=>nodes.map(n=>n.dataset.room))).toEqual(['Forge','Lost Well']);
  await mkdir('var/previews',{recursive:true});
  await page.screenshot({path:`var/previews/undercity-dungeon-${info.project.name}.png`});
  for(const room of ['Forge','Trap!','Archives','Throne of the Dead Three']) await dungeon.locator('.dg-spot.next').filter({has:page.locator(`.dg-spot-name`,{hasText:room})}).click();
  expect(await page.evaluate(()=>({dungeon:state.life.players[0].dg,completed:state.life.players[0].dgDone.uc,initiative:state.life.players[0].initiative}))).toEqual({dungeon:null,completed:1,initiative:true});
  await dungeon.locator('[data-life-close]').click();
  await page.locator('.submenu-toggle.done').click();
  await expect(page.locator('.life-card-v2[data-idx="0"] .linitiative')).toBeVisible();
  expect(errors).toEqual([]);
});

function workspaceTitle(page) {
  return page.locator('#brandTitle, .workspace-tool-overlay:not(.workspace-panel-covered) .ov-title').last();
}

test('logo opens menu, settings remains accessible, and the title returns home', async ({ page }, info) => {
  if (info.project.name === 'desktop') await page.setViewportSize({width: 820, height: 900});
  await page.getByRole('button', { name: 'Open menu', exact: true }).click();
  await expect(workspaceTitle(page)).toHaveText(/MENU/i);
  await expect(page.locator('#brandTitle')).toHaveCSS('opacity', '1');
  await expect(page.locator('.menu-page')).toBeVisible();
  await expect(page.locator('#homeBtn img')).toHaveJSProperty('naturalWidth', 192);
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({ path: `var/previews/menu-${info.project.name}.png` });
  await expect(page.locator('#menuModeLogo')).toBeVisible();
  await page.locator('#menuSettings').click();
  await expect(workspaceTitle(page)).toHaveText(/SETTINGS/i);
  await page.goBack();
  await expect(workspaceTitle(page)).toHaveText(/MENU/i);
  await page.getByRole('button', { name: 'Go to home', exact: true }).click();
  await expect(page.locator('#brandTitle')).toHaveText('DECKHAND');
  await expect(page.locator('#brandTitle')).toHaveCSS('opacity', '1');
  await page.screenshot({ path: `var/previews/home-${info.project.name}.png` });
});

test('news logo stays decorative and menu Settings uses the top-right title bar', async ({page},info)=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.locator('#homeBtn[data-app-home], #brandTitle[data-app-home]').click();
  const logo=page.locator('#homeModeLogo');
  await expect(logo).toBeVisible();
  const logoSource = await logo.getAttribute('src');
  await logo.click({ force: true });
  await expect(page.locator('#homeAboutPop')).toHaveCount(0);
  expect(await page.evaluate(()=>state.overlayStack.length)).toBe(0);
  await expect(page.locator('#brandTitle')).toHaveText('DECKHAND');
  if (info.project.name === 'desktop') await page.setViewportSize({width: 820, height: 900});
  await page.getByRole('button',{name:'Open menu',exact:true}).click();
  await expect(page.locator('#menuModeLogo')).toHaveAttribute('src', logoSource);
  const settings=page.locator('#menuSettings');
  await expect(settings).toBeVisible();
  await expect(page.locator('.menu-page #menuSettings')).toHaveCount(0);
  const box=await settings.boundingBox(), header=await settings.locator('xpath=ancestor::header').boundingBox();
  expect(box.x).toBeGreaterThan(header.x+header.width/2);
  expect(box.y).toBeGreaterThanOrEqual(header.y);
  expect(box.y+box.height).toBeLessThanOrEqual(header.y+header.height);
  await mkdir('var/previews',{recursive:true});
  await page.screenshot({path:`var/previews/menu-settings-titlebar-${info.project.name}.png`});
  await settings.click();
  await expect(workspaceTitle(page)).toHaveText(/SETTINGS/i);
  await expect(page.locator('#menuSettings')).toBeHidden();
  await page.goBack();
  await expect(page.locator('#menuSettings')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Share app follows Ban lists and shares just the public landing page', async ({page},info)=>{
  const desktop=info.project.name==='desktop';
  if(!desktop)await page.getByRole('button',{name:'Open menu',exact:true}).click();
  const share=page.locator(desktop?'[data-rail-page="banlists"] + [data-rail-page="share-app"]':'.settings-section:has(#banListsRow) + .settings-section #shareAppRow');
  await page.evaluate(()=>Object.defineProperty(navigator,'share',{configurable:true,value:async data=>{window.sharedLink=data}}));
  await share.click();
  expect(await page.evaluate(()=>window.sharedLink)).toEqual({title:'Deckhand',url:'https://mtgdeckhand.com/'});
  await page.evaluate(()=>{
    Object.defineProperty(navigator,'share',{value:undefined});
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copiedApp=text}}});
  });
  await share.click();
  expect(await page.evaluate(()=>window.copiedApp)).toBe('https://mtgdeckhand.com/');
});

test('menu keeps game tools and removes unwanted options', async ({page},info)=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  if (info.project.name === 'desktop') await page.setViewportSize({width: 820, height: 900});
  await page.getByRole('button',{name:'Open menu',exact:true}).click();
  for(const id of ['tradeRow','draftRow','crRow','fmtRulesRow','banListsRow']){
    await expect(page.locator(`.menu-page #${id}`)).toHaveClass(/hub-card/);
  }
  await expect(page.locator('#lifeRow, #syncRow, #backupRow, #langRow, #dataSourcesRow, #personalizationRow, #lifeTrackerSettingsRow, #notifRow, #notifBody, #changelogBtn, #footFeedbackBtn, #aboutRow, #installAppRow')).toHaveCount(0);
  await expect(page.locator('#menuSettings')).toBeVisible();
  await expect(page.locator('.menu-page #menuSettings')).toHaveCount(0);
  await expect(page.locator('.menu-page #fmtRulesBody, .menu-page #banListsBody')).toHaveCount(0);
  for(const [row,body,title] of [['fmtRulesRow','fmtRulesBody','FORMAT RULES'],['banListsRow','banListsBody','BAN LISTS']]){
    await page.locator(`#${row}`).click();
    await expect(page.locator(`#${body}`)).toBeVisible();
    await expect(workspaceTitle(page)).toHaveText(new RegExp(title, 'i'));
    await expect(page.locator('.menu-page')).toBeHidden();
    await page.goBack();
    await expect(workspaceTitle(page)).toHaveText(/MENU/i);
    await expect(page.locator(`#${body}`)).toHaveCount(0);
  }
  await expect(page.locator('.app #lifeRow')).toHaveCount(0);
  await expect(page.locator('.app > .app-navigation').getByRole('button',{name:'Life',exact:true})).toBeVisible();
  await page.locator('#crRow').click();
  await expect(page.locator('#crOverlay')).toBeVisible();
  await page.goBack();
  await page.locator('#draftRow').click();
  expect(await page.evaluate(()=>state.screen)).toBe('draft');
  await page.getByRole('button',{name:'Open menu',exact:true}).click();
  await page.screenshot({path:`var/previews/menu-tools-${info.project.name}.png`,fullPage:true});
  expect(errors).toEqual([]);
});

test('Format Rules and Ban Lists are standalone pages with working details and previews', async ({page},info)=>{
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const card={id:'ban-fixture',name:'Black Lotus',type_line:'Artifact',border_color:'black',image_uris:{normal:'/icon-192.png',large:'/icon-192.png'}};
  await page.route('**/api/scryfall/cards/search*',route=>route.fulfill({json:{object:'list',has_more:false,total_cards:1,data:[card]}}));
  await page.route('**/api/scryfall/cards/named*',route=>route.fulfill({json:card}));
  await openTool(page, 'formatrules');
  await expect(workspaceTitle(page)).toHaveText(/FORMAT RULES/i);
  if (info.project.name !== 'desktop') await expect(page.locator('.app-header')).toHaveCSS('border-bottom-width','0px');
  await expect(page.locator('.app-header')).toHaveCSS('box-shadow','none');
  await expect(page.locator('.format-rules-page [data-fmtrule]')).toHaveCount(10);
  await expect(page.locator('[data-fmtruletxt]:visible')).toHaveCount(10);
  await page.screenshot({path:`var/previews/format-summary-${info.project.name}.png`,animations:"disabled"});
  await expect(page.locator('[data-fmtruletxt="commander"]')).toContainText('100-card singleton');
  await page.locator('[data-fmtfull="commander"]').click();
  await expect(page.locator('[data-fmtfullbox="commander"]')).toBeVisible();
  await page.screenshot({path:`var/previews/format-rules-page-${info.project.name}.png`});
  await page.goBack();
  await expect(page.locator('[data-fmtfullbox="commander"]')).toBeHidden();
  await expect(workspaceTitle(page)).toHaveText(/FORMAT RULES/i);
  await page.goBack();
  if (info.project.name !== 'desktop') await expect(workspaceTitle(page)).toHaveText(/MENU/i);
  await openTool(page, 'banlists');
  await expect(workspaceTitle(page)).toHaveText(/BAN LISTS/i);
  if (info.project.name !== 'desktop') await expect(page.locator('.app-header')).toHaveCSS('border-bottom-width','0px');
  await expect(page.locator('.app-header')).toHaveCSS('box-shadow','none');
  await expect(page.locator('.ban-subtitle')).toHaveText('Commander');
  await expect(page.locator('.ban-subtitle')).toBeVisible();
  expect(await page.locator('.ban-subtitle').evaluate(el =>
    el.getBoundingClientRect().top >= el.parentElement.getBoundingClientRect().top + 16)).toBe(true);
  await expect(page.locator('.ban-format')).toHaveCSS('color', 'rgb(255, 255, 255)');
  await page.locator('.ban-format').click();
  await expect(page.locator('#tileMenuPop button')).toHaveCount(10);
  await page.locator('#tileMenuPop button').filter({hasText:/^Commander$/}).click();
  const ban=page.locator('[data-banbox="commander"]');
  await expect(ban.getByRole('button',{name:'Black Lotus',exact:true})).toBeVisible();
  await expect(ban.locator('.ban-item img')).toBeVisible();
  await expect(page.locator('.ban-search input')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await page.locator('.ban-search input').fill('Forest');
  await expect(ban.locator('.ban-empty')).toBeVisible();
  await page.locator('.ban-search input').fill('lotus');
  await page.getByRole('button',{name:'Filter status'}).click();
  await page.locator('#tileMenuPop button').filter({hasText:'Restricted'}).click();
  await expect(ban.locator('.ban-item')).toBeHidden();
  await page.getByRole('button',{name:'Filter status'}).click();
  await page.locator('#tileMenuPop button').filter({hasText:'Banned'}).click();
  await expect(ban.locator('.ban-item')).toBeVisible();
  await page.locator('[data-banwhy="commander"]').click();
  await expect(ban.locator('[data-banwhybox]')).toBeVisible();
  await page.screenshot({path:`var/previews/ban-lists-page-${info.project.name}.png`});
  await ban.getByRole('button',{name:'Black Lotus',exact:true}).click();
  await expect(page.locator('#previewRoot .card-preview-backdrop')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#previewRoot')).toHaveCount(0);
  await expect(workspaceTitle(page)).toHaveText(/BAN LISTS/i);
  await page.locator('#homeBtn[data-app-home], #brandTitle[data-app-home]').click();
  await expect(page.locator('#brandTitle')).toHaveText('DECKHAND');
  await expect(page.locator('.app-navigation .banner-tab[data-page]')).toHaveCount(info.project.name === 'desktop' ? 4 : 5);
  expect(errors).toEqual([]);
});

test('Settings keeps account controls, preferences and backups together', async ({page},info)=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await openTool(page, 'settings');
  await expect(page.locator('#menuScanCards, .menu-page [aria-label="Card scanner"]')).toHaveCount(0);
  await expect(page.locator('.menu-page #settingsAccount')).toHaveCount(0);

  await page.locator('.settings-page #settingsAccount').click();
  await expect(page.locator('#accountSheet')).toBeVisible();
  const close = page.getByRole('button', { name: 'Close account', exact: true });
  const closeStyle = (button) => button.evaluate((element) => {
    const style = getComputedStyle(element);
    const { width, height, borderRadius } = style;
    return { width, height, borderRadius };
  });
  const accountClose = await closeStyle(close);
  expect(accountClose.width).toBe(accountClose.height);
  await expect(page.locator('#accountSheet .desk-x')).toHaveCount(0);
  await close.click();
  await expect(page.locator('#accountSheet')).toHaveCount(0);
  await expect(page.locator('#dataSourcesRow, #dataSourcesBody, #bulkDlNow, [data-srcrefresh], #syncRow, #backupRow, #deckSettingsRow, .settings-page #menuAccount')).toHaveCount(0);
  await expect(page.locator('.settings-page .menu-tools .hub-card').last()).toHaveAttribute('id','settingsChangelogRow');
  const category = page.locator('#settingsCategoryDialog');
  for (const [row, body] of [
    ['personalizationRow', 'startupBody'],
    ['scannerSettingsRow', 'scannerSettingsBody'],
    ['lifeTrackerSettingsRow', 'lifeTurnTimerEnabled'],
    ['collectionSettingsRow', 'collectionSettingsBody'],
    ['notificationsRow', 'showUpdateNotices'],
  ]) {
    const trigger = page.locator(`#${row}`);
    await expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
    await trigger.click();
    await expect(category.getByRole('dialog').locator(`#${body}`)).toBeVisible();
    expect(await closeStyle(category.locator('.card-transfer-close'))).toEqual(accountClose);
    await category.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(category).toHaveCount(0);
    await expect(trigger).toBeFocused();
  }
  await expect(page.locator('#settingsChangelogRow .l2')).toContainText(await page.evaluate(()=>APP_VERSION));
  await page.locator('#settingsChangelogRow').click();
  await expect(page.locator('#settingsReleases #settingsChangelogBody')).toBeVisible();
  const releases=page.locator('#settingsChangelogBody .cl-entry');
  expect(await releases.count()).toBe(await page.evaluate(()=>settingsChangelogEntries().length));
  await expect(releases.first().locator('.cl-notes')).toBeVisible();
  await expect(releases.first().locator('.cl-head')).toHaveAttribute('aria-expanded','true');
  await releases.nth(1).locator('.cl-head').click();
  await expect(releases.nth(1).locator('.cl-notes')).toBeVisible();
  await releases.nth(1).locator('.cl-head').click();
  await expect(releases.nth(1).locator('.cl-notes')).toBeHidden();
  await page.goBack();
  await expect(page.locator('#settingsChangelogBody')).toBeHidden();
  await expect(page.locator('#langRow, #languageBody, [data-lang-choice]')).toHaveCount(0);
  expect(await page.evaluate(()=>appLang())).toBe('en');
  await page.locator('#personalizationRow').click();
  await expect(category.getByRole('heading', { name: 'Color scheme', exact: true })).toBeVisible();
  await expect(category.getByRole('group', { name: 'Startup page' })).toBeVisible();
  const color=page.locator('[data-guild]:not(.sel)').first();
  const selected=await color.getAttribute('data-guild');
  await color.click();
  expect(await page.evaluate(()=>state.guild)).toBe(selected);
  await expect(category.locator(`[data-guild="${selected}"]`)).toHaveAttribute('aria-pressed', 'true');
  await expect(category.locator('[data-guild][aria-pressed="true"]')).toHaveCount(1);
  await category.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.locator('#guildBody')).toBeHidden();
  await page.locator('#settingsAccount').click();
  const backups = page.locator('#accountSheet').getByRole('region', { name: 'Backups' });
  await expect(backups.getByRole('button', { name: 'Download backup' })).toBeVisible();
  await expect(backups.getByRole('button', { name: 'Share backup' })).toHaveCount(0);
  const chooserPromise=page.waitForEvent('filechooser');
  await backups.getByRole('button', { name: 'Restore backup' }).click();
  const chooser=await chooserPromise;
  await chooser.setFiles([]);
  await expect(page.getByRole('button', { name: 'Deleted decks' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(backups).toHaveCount(0);
  await expect(page.locator('#settingsAccount')).toBeFocused();
  await expect(workspaceTitle(page)).toHaveText(/SETTINGS/i);
  await expect(page.locator('.settings-page').locator('#lifeRow, #notifRow, #changelogBtn, #footFeedbackBtn, #aboutRow, #installAppRow, #shareAppRow')).toHaveCount(0);
  await page.screenshot({path:`var/previews/settings-${info.project.name}.png`,fullPage:true});
  expect(errors).toEqual([]);
});

test('Startup page preference persists and launches each selected main page', async ({page},info)=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const options=[['decks','Decks','MY DECKS','#deckFilter'],['collection','Collection','COLLECTION','#colSearchQ'],
    ['search','Search','SEARCH','#searchName'],['browse','Inspiration','INSPIRATION','#bsName'],
    ['life','Life','LIFE TRACKER','#lifeNewGame'],['home','Home','DECKHAND','.home-page']];
  for(const [value,label,title,field] of options){
    await openTool(page, 'settings');
    await page.locator('#personalizationRow').click();
    await expect(page.locator('#startupBody input[type="radio"]')).toHaveCount(7);
    await page.locator('#startupBody').getByRole('radio',{name:label,exact:true}).check();
    await expect(page.locator('#personalizationRow .l2')).toContainText(`${label} on launch`);
    await expect(workspaceTitle(page)).toHaveText(/SETTINGS/i);
    expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('admiral_app:settings:app')).startupPage)).toBe(value);
    await page.reload();
    if (value === 'life' && info.project.name === 'desktop') {
      await expect(page.locator('#life-panel .ov-title')).toHaveText('Life Tracker');
      await expect(page.locator('#life-panel')).toHaveAttribute('data-panel-side', 'left');
    } else {
      await expect(page.locator('#brandTitle')).toHaveText(title);
      expect(await page.evaluate(()=>state.screen)).toBe(value);
      expect(await page.evaluate(()=>history.state.screen)).toBe(value);
    }
    await expect(page.locator(field)).toBeVisible();
  }
  await openTool(page, 'settings');
  await page.locator('#personalizationRow').click();
  await expect(page.getByRole('radio',{name:'Home',exact:true})).toBeChecked();
  const original=page.viewportSize();
  await page.setViewportSize({width:320,height:700});
  expect(await page.locator('#startupBody').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  await page.setViewportSize(original);
  await mkdir('var/previews',{recursive:true});
  await page.screenshot({path:`var/previews/settings-startup-${info.project.name}.png`});
  expect(errors).toEqual([]);
});

test('Startup preference validates saved pages, survives color changes, and respects shortcuts', async ({page})=>{
  for(const settings of ['{bad json',JSON.stringify({theme:'dark',guild:'izzet'}),JSON.stringify({startupPage:'missing-page'})]){
    await page.evaluate(settings=>localStorage.setItem('admiral_app:settings:app',settings),settings);
    await page.reload();
    await expect(page.locator('#brandTitle')).toHaveText('DECKHAND');
    expect(await page.evaluate(()=>state.startupPage)).toBe('home');
  }
  await openTool(page, 'settings');
  await page.locator('#personalizationRow').click();
  await page.getByRole('radio',{name:'Collection',exact:true}).check();
  const color=page.locator('[data-guild]:not(.sel)').first();
  const guild=await color.getAttribute('data-guild');
  await color.click();
  await expect(page.getByRole('radio',{name:'Collection',exact:true})).toBeChecked();
  await page.getByRole('button', { name: 'Close personalization', exact: true }).click();
  await page.reload();
  await expect(page.locator('#brandTitle')).toHaveText('COLLECTION');
  expect(await page.evaluate(()=>state.guild)).toBe(guild);
  await page.goto('/?go=search');
  await expect(page.locator('#brandTitle')).toHaveText('SEARCH');
  expect(await page.evaluate(()=>state.startupPage)).toBe('collection');
  await page.reload();
  await expect(page.locator('#brandTitle')).toHaveText('COLLECTION');
});

test('Ask AI Judge keeps its question above navigation and reads answers from the top', async ({page},info)=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/api/judge',route=>route.fulfill({json:{
    ok:true,answer:'The creature dies.\n'+Array.from({length:45},(_,i)=>`Answer detail ${i+1}.`).join('\n'),
    reasoning:'State-based actions check toughness.',cites:['704.5f','702.12b'],confident:true,left:19
  }}));
  await page.evaluate(()=>{
    state.guild='dimir'; applyTheme();
    state._cr=[{n:'702.12b',t:'Indestructible prevents destruction.'},{n:'704.5f',t:'A creature with toughness 0 or less is put into its graveyard.'}];
  });
  await openTool(page, 'judge');
  const overlay=page.locator('#crOverlay');
  const body=overlay.locator('#crBody');
  const header=overlay.locator('.app-overlay-header');
  const nav=overlay.locator('.app-navigation');
  const icon=header.getByRole('button',{name:'Read the Comprehensive Rules'});
  await expect(header).toHaveCSS('border-bottom-width','0px');
  await expect(header).toHaveCSS('box-shadow','none');
  if(info.project.name==='desktop')await expect(icon).toBeHidden();
  else{
    await expect(icon).toBeVisible();
    await expect(icon.locator('svg')).toHaveCount(1);
    expect(await icon.textContent()).toBe('');
    await expect(icon).toHaveCSS('border-top-width','0px');
  }
  await expect(header.locator(info.project.name==='desktop'?'#crBack':'#crOpenRules')).toHaveCSS('color','rgb(255, 255, 255)');
  await expect(overlay.locator('#crJudge')).toHaveCSS('background-color', 'rgb(101, 103, 107)');
  await expect(body.locator('#crOpenRules')).toHaveCount(0);
  await expect(body.locator('.hub-intro h1')).toHaveText('Ask the AI judge.');
  await expect(body.locator('.cj-ex.hub-card')).toHaveCount(3);
  await expect(body.locator('.cj-ex').first()).toHaveCSS('border-radius','18px');
  const original=page.viewportSize();
  for(const size of [original,{width:320,height:480}]){
    await page.setViewportSize(size);
    const docked = info.project.name === 'desktop' && size.width >= 1000;
    if (docked) await expect(overlay).toHaveClass(/desktop-tool-panel/);
    else await expect(overlay).not.toHaveClass(/desktop-tool-panel/);
    const h=await header.boundingBox();
    const bottom = docked ? await overlay.boundingBox().then(box => box.y + box.height) : (await nav.boundingBox()).y;
    const b=await body.boundingBox(), bar=await overlay.locator('.cr-bar').boundingBox();
    const q=await overlay.locator('#crQ').boundingBox(), action=await overlay.locator('#crJudge').boundingBox();
    expect(h.y).toBe(docked ? 64 : 0);
    expect(h.height).toBeCloseTo((await page.locator('.app > .app-header').boundingBox()).height,0);
    expect(await header.locator('.ov-title').evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(15);
    await expect(overlay.locator('#cjAvailability')).toHaveCount(0);
    expect(b.y).toBeCloseTo(h.y+(docked ? h.height : 0),0);
    expect(b.y+b.height).toBeCloseTo(bar.y,0);
    expect(bar.y+bar.height).toBeCloseTo(bottom,0);
    expect(q.y+q.height).toBeLessThanOrEqual(bottom);
    expect(action.y+action.height).toBeLessThanOrEqual(bottom);
    const panel = await overlay.boundingBox();
    if(docked)await expect(icon).toBeHidden();
    else expect((await icon.boundingBox()).x).toBeGreaterThan(panel.x + panel.width / 2);
    const hero=await body.locator('.cj-hero').boundingBox();
    const label=await body.locator('.cj-lab').boundingBox();
    const examples=await body.locator('.cj-ex').all();
    expect(hero.y+hero.height).toBeLessThanOrEqual(label.y);
    let previous=label.y;
    for(const example of examples){
      const bounds=await example.boundingBox();
      expect(bounds.y).toBeGreaterThan(previous);
      previous=bounds.y;
    }
  }
  await page.setViewportSize(original);
  await overlay.locator('#crQ').fill('Does a creature with zero toughness die?');
  await overlay.locator('#crJudge').click();
  await expect(body.locator('.cja-a')).toContainText('The creature dies.');
  expect(await body.evaluate(el=>el.scrollTop)).toBe(0);
  const first=await body.locator('.cja').boundingBox();
  expect(first.y).toBeGreaterThanOrEqual((await body.boundingBox()).y);
  const heading=await body.locator('.cja-h').boundingBox();
  const rules=await body.locator('.cr-rule').all();
  expect(heading.y).toBeGreaterThanOrEqual(first.y+first.height);
  let previous=heading.y+heading.height;
  for(const rule of rules){
    const bounds=await rule.boundingBox();
    expect(bounds.y).toBeGreaterThanOrEqual(previous);
    previous=bounds.y+bounds.height;
  }
  const navBounds=await nav.boundingBox(), qBounds=await overlay.locator('.cr-bar').boundingBox();
  const bounds=await body.boundingBox();
  await page.mouse.move(bounds.x+bounds.width/2,bounds.y+bounds.height/2);
  await page.mouse.wheel(0,450);
  await expect.poll(()=>body.evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
  expect(await nav.boundingBox()).toEqual(navBounds);
  expect(await overlay.locator('.cr-bar').boundingBox()).toEqual(qBounds);
  await body.evaluate(el=>el.scrollTop=0);
  await mkdir('var/previews',{recursive:true});
  await page.screenshot({path:`var/previews/judge-answer-${info.project.name}.png`});
  await page.goBack();
  await expect(body.locator('.cj-hero')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Judge header logo opens Menu from questions, answers and rules, while its title opens Home', async ({page}, info)=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/api/judge',route=>route.fulfill({json:{
    ok:true,answer:'The creature dies.',reasoning:'State-based actions check toughness.',
    cites:['704.5f'],confident:true,left:19
  }}));
  await page.evaluate(()=>{
    state._cr=[{n:'704.5f',t:'A creature with toughness 0 or less is put into its graveyard.'}];
  });

  for(const mode of info.project.name==='desktop'?['question','answer']:['question','answer','rules']){
    await openTool(page, 'judge');
    const overlay=page.locator('#crOverlay');
    if(mode==='answer'){
      await overlay.locator('#crQ').fill('Does a creature with zero toughness die?');
      await overlay.locator('#crJudge').click();
      await expect(overlay.locator('.cja-a')).toContainText('The creature dies.');
    } else if(mode==='rules'){
      await overlay.getByRole('button',{name:'Read the Comprehensive Rules'}).click();
      await expect(overlay.locator('.ov-title')).toHaveText('Comprehensive Rules');
    }
    // Tap the visible logo's coordinates to catch titles overlapping its hit area.
    const logo = await (info.project.name === 'desktop' ? page.locator('#homeBtn img') : overlay.locator('[data-app-menu] img')).boundingBox();
    await page.mouse.click(logo.x+logo.width/2,logo.y+logo.height/2);
    await expect(overlay).toHaveCount(0);
    await expect(workspaceTitle(page)).toHaveText(info.project.name === 'desktop' ? /DECKHAND/i : /MENU/i);
    if (info.project.name !== 'desktop') await expect(page.locator('.menu-page')).toBeVisible();
  }
  await openTool(page, 'judge');
  await (info.project.name === 'desktop' ? page.locator('#homeBtn') : page.locator('#crOverlay .ov-title')).click();
  await expect(page.locator('#crOverlay')).toHaveCount(0);
  await expect(page.locator('#brandTitle')).toHaveText('DECKHAND');
  expect(errors).toEqual([]);
});

test('Comprehensive Rules opens from the judge header and lists sections and matches top to bottom', async ({page},info)=>{
  await page.evaluate(()=>{
    state._cr=Array.from({length:40},(_,i)=>({n:String(100+i),t:`Rules section ${i+1}`}));
  });
  await openTool(page, 'judge');
  const overlay=page.locator('#crOverlay'), body=overlay.locator('#crBody');
  const initialSize=page.viewportSize();
  if(info.project.name==='desktop')await page.setViewportSize({width:800,height:700});
  await overlay.getByRole('button',{name:'Read the Comprehensive Rules'}).click();
  await page.setViewportSize(initialSize);
  if(info.project.name==='desktop')await expect(overlay).toHaveClass(/desktop-tool-panel/);
  await expect(overlay.locator('.ov-title')).toHaveText('Comprehensive Rules');
  const header=overlay.locator('.app-overlay-header');
  await expect(header).toHaveCSS('border-bottom-width','0px');
  await expect(header).toHaveCSS('box-shadow','none');
  const original=page.viewportSize();
  for(const size of [original,{width:320,height:480}]){
    await page.setViewportSize(size);
    if(info.project.name==='desktop' && size.width>=1000)await expect(overlay).toHaveClass(/desktop-tool-panel/);
    else await expect(overlay).not.toHaveClass(/desktop-tool-panel/);
    const bounds=await header.boundingBox();
    const mainHeight = await page.locator('.app > .app-header').evaluate(el => el.getBoundingClientRect().height);
    expect(bounds.height).toBeCloseTo(mainHeight,0);
    const title=await header.locator('.ov-title').boundingBox();
    expect(await header.locator('.ov-title').evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(15);
    expect(title.y).toBeGreaterThanOrEqual(bounds.y);
    expect(title.y+title.height).toBeLessThanOrEqual(bounds.y+bounds.height);
    const docked = await overlay.evaluate(el => el.classList.contains('desktop-tool-panel'));
    expect((await body.boundingBox()).y).toBeCloseTo(bounds.y+(docked ? bounds.height : 0),0);
    expect(await header.evaluate(el=>el.scrollHeight<=el.clientHeight)).toBe(true);
  }
  await page.screenshot({path:`var/previews/comprehensive-rules-header-${info.project.name}.png`});
  await page.setViewportSize(original);
  await expect(body.locator('.cr-toc-row')).toHaveCount(40);
  await expect(body.locator('.hub-intro h1')).toHaveText('Know the rules.');
  await expect(body.locator('.cr-rules-intro p')).toHaveText('Tap a section or search by keyword or rule number (601.2).');
  await expect(body.locator('.cr-toc-row').first()).toHaveClass(/hub-card/);
  await expect(body.locator('.cr-toc-row').first()).toHaveCSS('border-radius','18px');
  expect(await body.evaluate(el=>el.scrollTop)).toBe(0);
  const first=await body.locator('.cr-toc-row').first().boundingBox();
  const second=await body.locator('.cr-toc-row').nth(1).boundingBox();
  await expect(body.locator('.cr-toc-row .cr-num').first()).toHaveText('100');
  await expect(body.locator('.cr-toc-row .cr-num').last()).toHaveText('139');
  expect(second.y).toBeGreaterThan(first.y);
  await body.locator('[data-crjump="103"]').click();
  await expect(body.locator('.cr-rule .cr-num')).toHaveText('103');
  await expect(body.locator('.hint')).toContainText('best match first');
  expect(await body.evaluate(el=>el.scrollTop)).toBe(0);
  const hint=await body.locator('.hint').boundingBox();
  expect((await body.locator('.cr-rule').boundingBox()).y).toBeGreaterThanOrEqual(hint.y+hint.height);
  await page.goBack();
  await expect(body.locator('.cr-toc-row')).toHaveCount(40);
  await page.goBack();
  await expect(overlay.locator('.ov-title')).toHaveText('Ask AI judge');
  await expect(overlay.locator('#crOpenRules')).toBeVisible({visible:info.project.name==='mobile'});
  await mkdir('var/previews',{recursive:true});
  await page.screenshot({path:`var/previews/judge-home-${info.project.name}.png`});
});

test('every page scrolls only inside its content viewport', async ({page},info)=>{
  for(const screen of ['home','decks','collection','browse','life','menu','settings','draft','trade','formatrules','banlists']){
    await page.evaluate(screen=>switchPage(screen),screen);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const viewport=page.locator('.app .tab-viewport[data-screen]');
    await expect(viewport).toBeVisible();
    const header=await page.locator('.app-header').boundingBox();
    const nav=await page.locator('.app > .app-navigation').boundingBox();
    const bounds=await viewport.boundingBox();
    const controls=page.locator('.app > main > .page-controls:visible');
    const bars=await controls.evaluateAll(els=>els.map(el=>{const r=el.getBoundingClientRect();return {y:r.y,height:r.height};}));
    const contentTop=Math.max(header.y+header.height,...bars.map(bar=>bar.y+bar.height));
    expect(bounds.y, screen).toBeCloseTo(0,0);
    expect(await viewport.evaluate(el => parseFloat(getComputedStyle(el).paddingTop)),screen).toBeGreaterThanOrEqual(contentTop-1);
    await expect(page.locator('.app-header')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    expect(await page.locator('.app-header').evaluate(el=>getComputedStyle(el,'::before').backdropFilter)).toContain('blur');
    expect(Math.abs(bounds.y+bounds.height-(nav.x===0 && nav.width<page.viewportSize().width ? page.viewportSize().height : nav.y))).toBeLessThan(1);
    await viewport.evaluate(el=>{
      const filler=document.createElement('div');
      filler.style.cssText='height:1800px;flex-shrink:0';
      el.append(filler);
    });
    await page.mouse.move(bounds.x+bounds.width/2,bounds.y+bounds.height/2);
    await page.mouse.wheel(0,400);
    await expect.poll(()=>viewport.evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
    expect(await page.evaluate(()=>window.scrollY)).toBe(0);
    expect(await viewport.boundingBox()).toEqual(bounds);
    expect(await page.locator('.app-header').boundingBox()).toEqual(header);
    expect(await page.locator('.app > .app-navigation').boundingBox()).toEqual(nav);
    expect(await controls.evaluateAll(els=>els.map(el=>{const r=el.getBoundingClientRect();return {y:r.y,height:r.height};}))).toEqual(bars);
  }
  await page.evaluate(()=>createNewDeck('Scroll fixture','commander'));
  const deck=page.locator('.app .tab-viewport[data-screen]');
  await expect(deck).toBeVisible();
  const controls=await page.locator('.app-header:has(#deckMeterRow), .deck-controls:has(.builder-tabs)').boundingBox();
  const nav=await page.locator('.app > .app-navigation').boundingBox();
  const bounds=await deck.boundingBox();
  expect(bounds.y).toBeCloseTo(0,0);
  expect(await deck.evaluate(el=>parseFloat(getComputedStyle(el).paddingTop))).toBeGreaterThanOrEqual(controls.y+controls.height-1);
  expect(bounds.y+bounds.height).toBeCloseTo(info.project.name === "desktop" ? page.viewportSize().height : nav.y,0);
  await openPreferencesEntry(page);
  await page.locator('#menuSettings, #settingsAccount').scrollIntoViewIfNeeded();
  await page.screenshot({path:`var/previews/menu-scroll-${info.project.name}.png`});
});

for (const [screen, id] of [['collection','colSet'], ['search','setSel']]) {
  test(screen+' advanced set dropdown floats and filters in its trigger', async ({page},info)=>{
    await page.evaluate(screen=>{
      const sets=Array.from({length:20},(_,i)=>({code:'t'+i,name:'Fixture '+i,set_type:'expansion'}));
      state.allSetsRaw=sets;
      state.collection.items=sets.map(s=>({name:s.name,set:s.code,set_name:s.name,qty:1,cond:'NM',img:'/icon-192.png'}));
      switchPage(screen);
    },screen);
    if(screen==='collection') await page.locator('#colChev').click();
    else await page.getByRole('button',{name:'Advanced search',exact:true}).click();
    const body=page.locator('#advancedSearchBody');
    const trigger=body.locator('[data-cs="'+id+'"]');
    await trigger.evaluate(el=>el.scrollIntoView({block:'center'}));
    await expect(trigger).toBeInViewport();
    const height=await trigger.evaluate(el=>el.closest('.adv-row').offsetHeight);
    await trigger.focus();
    await page.keyboard.press('f');
    const input=body.locator('.cs-typeahead input');
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('f');
    const panel=body.locator('.cselect-panel');
    await expect(panel).toHaveCSS('position','absolute');
    await expect(panel).toBeInViewport({ratio:0.98});
    await expect(panel.locator('input')).toHaveCount(0);
    expect(await input.evaluate(el=>el.closest('.adv-row').offsetHeight)).toBe(height);
    await input.fill('Fixture 17');
    await expect(panel.locator('.cselect-opt:visible')).toHaveCount(1);
    await page.screenshot({path:'var/previews/filter-'+screen+'-'+info.project.name+'.png'});
    await input.press('Enter');
    await expect(trigger).toContainText('Fixture 17');
    await expect(panel).toHaveCount(0);
  });
}

test('Collection filters slide full screen and preserve, apply and reset owned-card filters', async ({page},info)=>{
  if (info.project.name === 'desktop') await page.setViewportSize({width:820,height:844});
  await expect.poll(()=>page.evaluate(()=>state.homeLoaded)).toBe(true);
  await page.evaluate(()=>{
    state.collection.items=Array.from({length:40},(_,i)=>({name:`Scroll fixture ${i}`,type_line:'Artifact',colors:['G'],
      qty:1,eur:1,set:'tst',cond:'NM',rarity:'common',img:'/icon-192.png',legal_cmd:'legal'}));
    switchPage('collection');
  });
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const viewport=page.locator('.app .tab-viewport[data-screen]');
  const closed=await viewport.boundingBox();
  await page.locator('#colChev').click();
  const dialog=page.getByRole('dialog',{name:'Collection filters'});
  await expect(dialog).toBeVisible();
  await expect.poll(async()=>Math.round((await dialog.boundingBox()).x)).toBe(0);
  await expect.poll(()=>dialog.boundingBox()).toEqual({x:0,y:0,...page.viewportSize()});
  expect(await viewport.boundingBox()).toEqual(closed);
  expect(await viewport.evaluate(el=>el.scrollTop)).toBe(0);
  await page.locator('#colTypeText').fill('Artifact');
  await page.locator('label.ccheck').filter({has:page.locator('[data-colcolor="G"]')}).click();
  await page.screenshot({path:`var/previews/collection-filters-scroll-${info.project.name}.png`});
  await page.goBack();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(()=>({...state.colFilter.colors,type:state.colFilter.type}))).toMatchObject({G:true,type:'Artifact'});
  await page.locator('#colChev').click();
  await expect(page.locator('#colTypeText')).toHaveValue('Artifact');
  await page.locator('#advancedSearchReset').click();
  await expect(page.locator('#colTypeText')).toHaveValue('');
  await expect(page.locator('[data-colcolor="G"]')).not.toBeChecked();
  await page.locator('#colFq').fill('Forest');
  await page.locator('#advGo').click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('#colSearchQ')).toHaveValue('Forest');
  expect(await page.evaluate(()=>state.searchName)).toBe('');
  await page.locator('#colChev').click();
  await page.locator('#colFq').fill('Lightning');
  await page.locator('#colFq').press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('#colSearchQ')).toHaveValue('Lightning');
});

test('Decks and Collection search bars fill the page width and scroll with content', async ({page},info)=>{
  if (info.project.name === 'desktop') await page.setViewportSize({width:820,height:844});
  for(const [name,id] of [['Decks','#deckFilter'],['Collection','#colSearchQ']]){
    await page.locator('.app-navigation').getByRole('button',{name,exact:true}).click();
    const input=page.locator(id);
    if(name==='Decks') await expect(input).toHaveAttribute('placeholder','Search decks...');
    if(name==='Decks'){
      const sort=page.locator('.decks-searchbar #deckSortBtn');
      await expect(sort).toBeVisible();
      await expect(page.locator('#folderViewToggle')).toHaveCount(0);
      const field=await input.boundingBox(), button=await sort.boundingBox();
      expect(button.x).toBeGreaterThan(field.x+field.width);
      expect(button.y).toBeCloseTo(field.y,0);
      expect(button.height).toBe(field.height);
    } else {
      await expect(page.locator('#folderViewToggle')).toHaveCount(0);
      await page.locator('#colChev').click();
      const filters=page.locator('#advancedSearchScreen');
      await expect(filters.locator('#folderViewToggle')).toHaveCount(0);
      await expect(filters).not.toContainText('Binder view');
      await filters.locator('#advancedSearchClose').click();
      await expect(filters).toHaveCount(0);
      await expect(page.locator('#folderViewToggle')).toHaveCount(0);
    }
    expect(await input.evaluate(el=>{
      const viewport=el.closest('.tab-viewport'), bar=el.closest('.searchbar');
      return !!viewport && Math.abs(bar.getBoundingClientRect().width-(viewport.clientWidth-2*parseFloat(getComputedStyle(viewport).paddingLeft)))<2;
    })).toBe(true);
    const viewport=page.locator('.tab-viewport[data-screen]');
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const header=await page.locator('.app-header').boundingBox();
    const start=await input.boundingBox();
    await viewport.evaluate(el=>{const filler=document.createElement('div');filler.style.height='1800px';el.append(filler);el.scrollTop=160;});
    expect((await input.boundingBox()).y).toBeCloseTo(start.y-160,0);
    expect(await page.locator('.app-header').boundingBox()).toEqual(header);
    await viewport.evaluate(el=>el.scrollTop=0);
    await input.fill('My search');
    await expect(input).toHaveValue('My search');
    await page.screenshot({path:`var/previews/${name.toLowerCase()}-inline-search-${info.project.name}.png`});
  }
});

test('backup reminder lives in Menu and the logo badge clears after snoozing or saving', async ({page})=>{
  await expect.poll(()=>page.evaluate(()=>state.homeLoaded)).toBe(true);
  await page.evaluate(()=>{createNewDeck('Backup fixture','commander');switchPage('decks');});
  await expect(page.locator('#backupNote')).toHaveCount(0);
  const settings = railLink(page, 'settings');
  const trigger = await settings.isVisible() ? settings : page.locator('#homeBtn');
  const badge=trigger.locator('.menu-alert');
  await expect(badge).toBeVisible();
  const logo=await trigger.boundingBox(), alert=await badge.boundingBox();
  expect(alert.x).toBeGreaterThan(logo.x+logo.width/2);
  expect(alert.y).toBeLessThan(logo.y+logo.height/2);
  await trigger.click();
  await expect(page.locator('#backupNote')).toBeVisible();
  await page.locator('#backupLater').click();
  await expect(page.locator('#backupNote')).toHaveCount(0);
  await expect(badge).toHaveCount(0);
  await page.evaluate(()=>{localStorage.removeItem(LS_PREFIX+'backupSnooze');render();});
  await expect(badge).toBeVisible();
  if (await page.locator('#settings-panel').count()) {
    await trigger.click();
    await expect(page.locator('#settings-panel')).toHaveCount(0);
    await trigger.click();
  }
  await page.locator('#backupNow').click();
  await expect(page.locator('#accountSheet')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download backup' })).toBeFocused();
  const download=page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download backup' }).click();
  expect((await download).suggestedFilename()).toMatch(/^deckhand-backup-.+\.bak$/);
  await expect(page.locator('#lastBackupLine')).toContainText('Last backup:');
  await expect(badge).toHaveCount(0);
  await expect(page.locator('#backupNote')).toHaveCount(0);
});

test('Collection provides Trade via the sidebar or mobile title bar and keeps its search free of the total value', async ({page},info)=>{
  await page.evaluate(()=>{
    state.collection.items=[{name:'Sol Ring',type_line:'Artifact',qty:2,eur:5,set:'tst',cond:'NM',rarity:'common',img:'/icon-192.png',legal_cmd:'legal'}];
    switchPage('collection');
  });
  const desktop=info.project.name==='desktop';
  const trade=desktop ? railLink(page,'trade') : page.locator('.app-header #tradeBtn');
  await expect(page.locator('#brandTitle')).toHaveText('COLLECTION');
  await expect(page.locator('.app-header .cap-tools > span:not(.net-chip)')).toHaveCount(0);
  if (desktop) await expect(page.locator('#tradeBtn')).toHaveCount(0);
  else await expect(trade).toHaveAccessibleName('Trade calculator');
  await expect(trade.locator('svg')).toHaveCount(1);
  await expect(page.locator('.searchbar #tradeBtn')).toHaveCount(0);
  await expect(page.locator('.searchbar #capNoteBtn, .searchbar .collection-value')).toHaveCount(0);
  await expect(page.locator('.app-header #capNoteBtn')).toHaveCount(0);
  await page.screenshot({path:`var/previews/collection-title-actions-${info.project.name}.png`});
  await trade.click();
  if (info.project.name === 'desktop')
    await expect(page.locator('#desktopTradePanel')).toBeVisible();
  else await expect(page.locator('#brandTitle')).toHaveText('TRADE');
});

test('Decks and Collection add buttons share the same size and fixed position', async ({page},info)=>{
  await page.locator('.app-navigation').getByRole('button',{name:'Decks',exact:true}).click();
  const decks=page.locator('#deckFab');
  await expect(decks).toBeVisible();
  const bounds=await decks.boundingBox(), nav=await page.locator('.app-navigation').boundingBox();
  expect(bounds.width).toBe(54);
  expect(bounds.height).toBe(54);
  if (info.project.name === 'desktop') expect(page.viewportSize().height-bounds.y-bounds.height).toBe(22);
  else expect(nav.y-bounds.y-bounds.height).toBe(12);
  await decks.click();
  await expect(page.locator('#fabNewDeck + #fabScanDeck')).toBeFocused();
  await page.getByRole('button', { name: 'Close add menu' }).click();
  await expect(page.locator('#fabMenu')).toHaveCount(0);
  await page.locator('.app-navigation').getByRole('button',{name:'Collection',exact:true}).click();
  const collection=page.locator('#colFab');
  await expect(collection).toBeVisible();
  expect(await collection.boundingBox()).toEqual(bounds);
  expect(await collection.evaluate(el=>getComputedStyle(el).fontSize)).toBe('26px');
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await page.locator('.tab-viewport[data-screen="collection"]').evaluate(el=>{
    const filler=document.createElement('div');filler.style.height='1800px';el.append(filler);el.scrollTop=300;
  });
  expect(await collection.boundingBox()).toEqual(bounds);
  await page.locator('[data-binderopen="__all__"]').click();
  await expect(page.locator('#binderFab')).toBeVisible();
  expect(await page.locator('#binderFab').boundingBox()).toEqual(bounds);
  await page.screenshot({path:`var/previews/collection-add-button-${info.project.name}.png`});
  await page.locator('#binderFab').click();
  await expect(page.locator('#bfAddCard')).toBeVisible();
});

test('Collection Add card opens Search and adds to the collection or selected binder', async ({page},info)=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await expect.poll(()=>page.evaluate(()=>state.homeLoaded)).toBe(true);
  const card={id:'collection-add-fixture',oracle_id:'collection-add-oracle',name:'Collection Search Adept',
    type_line:'Creature — Wizard',layout:'normal',cmc:2,mana_cost:'{1}{U}',colors:['U'],color_identity:['U'],
    set:'tst',set_name:'Test set',collector_number:'7',rarity:'common',games:['paper'],
    legalities:{commander:'legal',modern:'legal'},prices:{eur:'1.50',eur_foil:'2.00'},
    image_uris:{normal:'/icon-192.png',large:'/icon-192.png',small:'/icon-192.png'}};
  await page.route('**/api/scryfall/cards/search*',route=>route.fulfill({json:{object:'list',data:[card],has_more:false,total_cards:1}}));
  for(const binder of [null,'collection-add-binder']){
    await page.evaluate(()=>{
      state.collection.items=[];
      state.collection.binders=[{id:'collection-add-binder',name:'Trade binder'}];
      state.decksIndex=[{id:'add-deck-a',name:'First deck',format:'modern',cards:[],updatedAt:2},
        {id:'add-deck-b',name:'Second deck',format:'modern',cards:[],updatedAt:1}];
    });
    await page.locator('.app > .app-navigation').getByRole('button',{name:'Collection',exact:true}).click();
    if(binder) await page.locator(`[data-binderopen="${binder}"]`).click();
    await page.locator(binder?'#binderFab':'#colFab').click();
    await expect(page.locator(binder ? '#bfAddCard + #bfScanCards' : '#fabAddCard + #fabScanCards')).toBeFocused();
    await page.locator(binder?'#bfAddCard':'#fabAddCard').click();
    await expect(page.locator('#brandTitle')).toHaveText('SEARCH');
    await expect(page.locator('#colAddSheet, #casQ')).toHaveCount(0);
    expect(await page.evaluate(()=>state.searchPinnedDeckId)).toBeNull();
    await page.locator('#searchName').fill(card.name);
    await page.locator('#searchName').press('Enter');
    const tile=page.locator(`#searchResultsBox .sr-tile[data-name="${encodeURIComponent(card.name)}"]`);
    await expect(tile.locator('.st-body, .st-price, .add-btn, .pair-pop-btn')).toHaveCount(0);
    await tile.locator('img').dispatchEvent('click');
    await page.locator('#cardSheetOverlay #ciAdd').click();
    const collection=page.locator('#fabMenu').getByText('Add to collection…');
    await expect(collection).toBeInViewport();
    await mkdir('var/previews',{recursive:true});
    await page.screenshot({path:`var/previews/collection-search-add-${binder?'binder':'all'}-${info.project.name}.png`});
    await collection.click();
    await expect(page.locator('#deckPickScrim')).toHaveCount(0);
    await expect(page.locator('#acBinder')).toHaveValue(binder||'');
    await page.locator('#acQty').fill('2');
    await page.locator('#acAdd').click();
    await expect(page.locator('#addCollOverlay')).toHaveCount(0);
    if(await page.locator('#cardSheetOverlay').count()) await page.goBack();
    await expect(page.locator('#cardSheetOverlay')).toHaveCount(0);
    const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('admiral_app:collection')).items);
    expect(saved).toEqual([expect.objectContaining({name:card.name,qty:2,binder,set:'tst',cn:'7',cond:'NM'})]);
    expect(await page.evaluate(()=>state.decksIndex.every(d=>!d.cards.length))).toBe(true);
    await expect(page.locator('#brandTitle')).toHaveText('SEARCH');
  }
  expect(errors).toEqual([]);
});

test('Card Add keeps collection above Cancel with no decks or a long scrolling deck list', async ({page})=>{
  for(const count of [0,24]){
    await page.evaluate(count=>{
      state.decksIndex=Array.from({length:count},(_,i)=>({id:'picker-'+i,name:'Deck '+i,format:'modern',cards:[]}));
      openDeckPickPopup({name:'Collection picker fixture'},'main',null,null,true);
    },count);
    const picker=page.locator('#deckPickScrim');
    const collection=picker.locator('[data-tocollection]');
    await expect(picker.locator('[data-newdeck]')).toHaveCount(1);
    await expect(picker.locator('[data-deck]')).toHaveCount(count);
    await expect(collection).toBeInViewport();
    await expect(picker.locator('#dpCancel')).toBeInViewport();
    const list=await picker.locator('.deckpick-list').boundingBox();
    const option=await collection.boundingBox(), cancel=await picker.locator('#dpCancel').boundingBox();
    expect(option.y).toBeGreaterThanOrEqual(list.y+list.height);
    expect(option.y+option.height).toBeLessThanOrEqual(cancel.y);
    if(count) expect(await picker.locator('.deckpick-list').evaluate(el=>el.scrollHeight>el.clientHeight)).toBe(true);
    await picker.locator('#dpCancel').click();
    await expect(picker).toHaveCount(0);
  }
});

test('Trade has no page search and retains its card editing actions', async ({page})=>{
  await page.evaluate(()=>{
    const card={name:'Trade fixture',eur:5,qty:1,pt:Date.now(),img:'/icon-192.png',set:'tst'};
    state.trade={a:[card],b:[{...card,name:'Other fixture',eur:2,qty:2}]};
    switchPage('trade');
  });
  await expect(page.locator('#brandTitle, #desktopTradePanel .ov-title').last()).toHaveText(/^\s*Trade\s*$/i);
  await expect(page.locator('.app > main .searchbar, .app > main input, #tradeBarHost, #twQ, #twPop, #twClear')).toHaveCount(0);
  await expect(page.locator('[data-tradeadd]')).toHaveCount(2);
  await page.locator('[data-tq="a:0:1"]').click();
  await expect(page.locator('.trade-verdict')).toContainText('€6.00');
  await page.locator('[data-tdel="b:0"]').click();
  await expect(page.locator('.trade-row')).toHaveCount(1);
  expect(await page.evaluate(()=>state.trade.a[0].qty)).toBe(2);
  await page.locator('[data-tradeadd="a"]').click();
  await expect(page.locator('#tradeAddOverlay')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#tradeAddOverlay')).toHaveCount(0);
  await expect(page.locator('#tradeConfirm, #tradeClear')).toHaveCount(2);
  await expect(page.locator('#tradeBarHost, .app > main .searchbar')).toHaveCount(0);
  await page.locator('#tradeClear').click();
  await page.locator('#iacOk').click();
  await expect(page.locator('.trade-row')).toHaveCount(0);
  await expect(page.locator('.trade-verdict')).toHaveText('Even trade.');
  await expect(page.locator('#tradeConfirm')).toBeDisabled();
  await expect(page.locator('#tradeClear')).toBeDisabled();
});

test('Trade card search suggests names on both sides and searches the selected card', async ({page},info)=>{
  const errors=[], queries=[], autocomplete=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('request',request=>{if(new URL(request.url()).pathname.endsWith('/cards/autocomplete')) autocomplete.push(request.url());});
  await page.route('**/api/scryfall/cards/search?*',route=>{
    const query=new URL(route.request().url()).searchParams.get('q');
    if(!query?.endsWith('game:paper')) return route.fulfill({json:{object:'list',data:[],has_more:false}});
    queries.push(query);
    const name=query.startsWith('Lightning')?'Lightning Bolt':'Counterspell';
    return route.fulfill({json:{object:'list',has_more:false,data:[{id:name,name,type_line:'Instant',layout:'normal',
      colors:['U'],color_identity:['U'],rarity:'common',set:'tst',collector_number:'1',prices:{},
      image_uris:{normal:'/icon-192.png',small:'/icon-192.png'}}]}});
  });
  await page.evaluate(async()=>{
    await bulkIndexReady();
    _bulkIdx={cards:['Lightning Bolt','Counterspell',...Array.from({length:30},(_,i)=>`Lightning Test Card ${i}`)]
      .map((n,i)=>({n,id:`trade-suggest-${i}`,tl:'Instant',ly:'normal',lg:'legal'}))};
    switchPage('trade');
  });
  for(const side of ['a','b']){
    await page.locator(`[data-tradeadd="${side}"]`).click();
    const overlay=page.locator('#tradeAddOverlay'), input=overlay.locator('#taName');
    await input.fill('Li');
    await expect(page.locator('#nameSuggest')).toHaveCount(0);
    await input.fill('Lightning');
    const suggestions=page.locator('#nameSuggest');
    await expect(suggestions).toBeVisible();
    await expect(suggestions.locator('button').first()).toHaveText('Lightning Bolt');
    expect(queries).toHaveLength(side==='a'?0:2);
    await page.setViewportSize({width:320,height:480});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    await expect.poll(()=>input.evaluate(el=>document.getElementById('nameSuggest').getBoundingClientRect().top-el.getBoundingClientRect().bottom)).toBeGreaterThanOrEqual(0);
    const field=await input.boundingBox(), list=await suggestions.boundingBox();
    const nav=await overlay.locator('.app-navigation').boundingBox();
    expect(list.y).toBeGreaterThanOrEqual(field.y+field.height);
    expect(list.x).toBeCloseTo(field.x,0);
    expect(list.y+list.height).toBeLessThanOrEqual(nav.y);
    if(side==='b'){
      await mkdir('var/previews',{recursive:true});
      await page.screenshot({path:`var/previews/trade-suggestions-${info.project.name}.png`});
    }
    await suggestions.getByRole('button',{name:'Lightning Bolt',exact:true}).click();
    await expect(input).toHaveValue('Lightning Bolt');
    await expect(suggestions).toHaveCount(0);
    await expect(overlay.locator('.ta-tile img')).toHaveAttribute('alt','Lightning Bolt');
    await input.fill('Countersp');
    await expect(suggestions).toBeVisible();
    await input.press('Enter');
    await expect(suggestions).toHaveCount(0);
    await expect(overlay.locator('.ta-tile img')).toHaveAttribute('alt','Counterspell');
    await page.goBack();
    await expect(overlay).toHaveCount(0);
    await expect(suggestions).toHaveCount(0);
  }
  expect(queries).toEqual(['Lightning Bolt game:paper','Countersp game:paper','Lightning Bolt game:paper','Countersp game:paper']);
  expect(autocomplete).toHaveLength(0);
  expect(errors).toEqual([]);
});

test('Draft uses the menu layout and keeps setup, timers, pairings and results working', async ({page},info)=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await openTool(page, 'draft');
  const draftScroll = page.locator('.app > .draft-main .page-content');
  const main=page.locator('.draft-main');
  await expect(main).toHaveClass(/hub-page/);
  await expect(main.locator('h1')).toHaveText('Gather your pod.');
  await expect(main.locator('.tool-panel-heading .hub-icon')).toHaveCount(2);
  await expect(main.locator('.panel-card').first()).toHaveCSS('border-radius','18px');
  await expect(main.locator('[data-dr="seat"]')).toBeDisabled();
  for(const name of ['Alice','Bob']){
    await page.locator('#drName').fill(name);
    await page.locator('#drName').press('Enter');
  }
  await expect(main.locator('.dr-chip')).toHaveCount(2);
  await main.locator('[data-dr="pack15"]').click();
  await expect(main.locator('[data-dr="ptimer-off"]')).toHaveClass(/active/);
  await main.locator('[data-dr="bo1"]').click();
  const original=page.viewportSize();
  await page.setViewportSize({width:320,height:700});
  expect(await draftScroll.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  await page.setViewportSize(original);
  await draftScroll.evaluate(el=>el.scrollTop=0);
  await mkdir('var/previews',{recursive:true});
  await page.screenshot({path:`var/previews/draft-menu-style-${info.project.name}.png`});
  await main.locator('[data-dr="seat"]').click();
  await expect(main.locator('.dr-seat')).toHaveCount(2);
  await expect(main.locator('[aria-current="step"]')).toHaveText('Seats');
  await main.locator('[data-dr="draft-start"]').click();
  for(let i=0;i<3;i++){
    await main.locator('[data-dr="pack-start"]').click();
    await main.locator('[data-dr="pack-done"]').click();
  }
  await main.locator('[data-dr="build-start"]').click();
  await expect(page.locator('#drClock')).toHaveText('30:00');
  await main.locator('[data-dr="build-go"]').click();
  await main.locator('[data-dr="build-pause"]').click();
  await main.locator('[data-dr="build-plus"]').click();
  expect(await page.evaluate(()=>state.draft.build.total)).toBe(35*60000);
  await main.locator('[data-dr="round1"]').click();
  await expect(main.locator('.dr-match')).toHaveCount(1);
  await main.locator('[data-dr="rt-go"]').click();
  await main.locator('[data-dr="rt-pause"]').click();
  await main.locator('[data-dr="result"]').click();
  await page.locator('#tileMenuPop button').first().click();
  await main.locator('[data-dr="final"]').click();
  await expect(main.locator('h1')).toHaveText('See the results.');
  await expect(main.locator('.dr-champ')).toHaveText(/Alice|Bob/);
  await expect(main.locator('.dr-stand tr')).toHaveCount(3);
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem(DRAFT_KEY)).phase)).toBe('final');
  expect(errors).toEqual([]);
});

test('Draft forgets a previous name without changing the current players or typed name', async ({ page }) => {
  await page.evaluate(() => {
    state.draft = draftNew({ players: [{ id: 'current', name: 'Current player' }] });
    draftSave();
    draftRememberNames(['Old "Nickname"', 'Returning player']);
    switchPage('draft');
  });
  const input = page.locator('#drName');
  await input.fill('Still typing');
  await page.getByRole('button', { name: 'Remove Old "Nickname" from previous names' }).click();
  await expect(input).toHaveValue('Still typing');
  await expect(page.locator('#draftRecentNames')).not.toContainText('Old "Nickname"');
  await page.reload();
  await page.evaluate(() => switchPage('draft'));
  await expect(page.locator('#draftRecentNames')).not.toContainText('Old "Nickname"');
  await page.getByRole('button', { name: '+ Returning player', exact: true }).click();
  expect(await page.evaluate(() => state.draft.players.map(player => player.name))).toEqual([
    'Current player',
    'Returning player',
  ]);
});

test('Draft reset lives in the title bar and Players navigation replaces the Seats back button', async ({page},info)=>{
  await page.evaluate(()=>{
    state.guild='dimir'; applyTheme(); state.draft=draftNew(); switchPage('draft');
  });
  const main=page.locator('.draft-main');
  const stages=main.getByRole('navigation',{name:'Draft progress'});
  await expect(stages.getByRole('button')).toHaveCount(6);
  await expect(stages.getByRole('button',{name:'Seats',exact:true})).toBeDisabled();
  for(const name of ['Alice','Bob']){
    await page.locator('#drName').fill(name); await page.locator('#drName').press('Enter');
  }
  await main.locator('[data-dr="pack15"]').click();
  await main.locator('[data-dr="seat"]').click();
  await expect(stages.getByRole('button',{name:'Seats',exact:true})).toHaveAttribute('aria-current','step');
  await expect(main.locator('[data-dr="back-setup"], [data-dr="new"], .dr-new')).toHaveCount(0);
  const reset=page.locator('.app-header').getByRole('button',{name:'Reset draft',exact:true});
  await expect(reset).toBeVisible();
  await expect(reset.locator('svg')).toHaveCount(1);
  expect(await reset.textContent()).toBe('');
  await expect(reset).toHaveCSS('border-top-width','0px');
  const bounds=await reset.boundingBox(), title=await workspaceTitle(page).boundingBox();
  expect(bounds.x).toBeGreaterThanOrEqual(title.x+title.width);
  await (info.project.name === 'desktop' ? main : main.locator('.page-content')).evaluate(el=>el.scrollTop=200);
  expect(await reset.boundingBox()).toEqual(bounds);
  const seats=await page.evaluate(()=>state.draft.seats);
  await stages.getByRole('button',{name:'Players',exact:true}).click();
  await expect(page.locator('#drName')).toBeVisible();
  await expect(stages.getByRole('button',{name:'Players',exact:true})).toHaveAttribute('aria-current','step');
  expect(await page.evaluate(()=>state.draft.players.map(p=>p.name))).toEqual(['Alice','Bob']);
  await stages.getByRole('button',{name:'Seats',exact:true}).click();
  expect(await page.evaluate(()=>state.draft.seats)).toEqual(seats);
  await stages.getByRole('button',{name:'Players',exact:true}).click();
  await page.locator('#drName').fill('Cara'); await page.locator('#drName').press('Enter');
  await stages.getByRole('button',{name:'Seats',exact:true}).click();
  await expect(main.locator('.dr-seat')).toHaveCount(3);
  expect(await page.evaluate(()=>state.draft.seats.every(id=>state.draft.players.some(p=>p.id===id)))).toBe(true);
  await reset.click();
  await expect(page.locator('#inAppConfirm')).toContainText('Start a new draft?');
  await page.locator('#iacCancel').click();
  await expect(main.locator('.dr-seat')).toHaveCount(3);
  await mkdir('var/previews',{recursive:true});
  await page.screenshot({path:`var/previews/draft-header-reset-${info.project.name}.png`});
  await reset.click(); await page.locator('#iacOk').click();
  await expect(page.locator('#drName')).toBeVisible();
  await expect(reset).toHaveCount(0);
  expect(await page.evaluate(()=>({phase:state.draft.phase,players:state.draft.players.map(p=>p.name),
    seats:state.draft.seats,rounds:state.draft.rs,packSize:state.draft.packSize})))
    .toEqual({phase:'setup',players:['Alice','Bob','Cara'],seats:[],rounds:[],packSize:15});
});

test('Dimir Draft keeps button labels, timers and match results readable', async ({page},info)=>{
  await page.evaluate(()=>{
    state.guild='dimir'; applyTheme(); state.draft=draftNew(); switchPage('draft');
  });
  const main=page.locator('.draft-main');
  const checkContrast=async(selector)=>{
    const samples=await main.locator(selector).evaluateAll(elements=>elements.map(el=>{
      const canvas=document.createElement('canvas'); canvas.width=1; canvas.height=1;
      const ctx=canvas.getContext('2d',{willReadFrequently:true});
      ctx.fillStyle='#000'; ctx.fillRect(0,0,1,1);
      const parents=[];
      for(let node=el;node;node=node.parentElement) parents.unshift(node);
      for(const node of parents){
        const style=getComputedStyle(node);
        ctx.fillStyle=style.backgroundColor; ctx.fillRect(0,0,1,1);
        // Account for the legacy flat gradient used to fill accent buttons.
        const flat=style.backgroundImage.match(/^linear-gradient\((rgba?\([^)]+\))/);
        if(flat){ctx.fillStyle=flat[1];ctx.fillRect(0,0,1,1);}
      }
      const background=[...ctx.getImageData(0,0,1,1).data].slice(0,3);
      ctx.clearRect(0,0,1,1); ctx.fillStyle=getComputedStyle(el).color; ctx.fillRect(0,0,1,1);
      const foreground=[...ctx.getImageData(0,0,1,1).data].slice(0,3);
      const luminance=rgb=>rgb.map(c=>c/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4)
        .reduce((sum,c,i)=>sum+c*[.2126,.7152,.0722][i],0);
      const a=luminance(background), b=luminance(foreground);
      return {text:el.textContent.trim(),foreground,background,ratio:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)};
    }));
    expect(samples.length).toBeGreaterThan(0);
    for(const sample of samples) expect(sample.ratio,JSON.stringify(sample)).toBeGreaterThanOrEqual(4.5);
  };
  await checkContrast('[data-dr="add"], .dr-seg button, .dr-step button');
  for(const name of ['Alice','Bob']){
    await page.locator('#drName').fill(name); await page.locator('#drName').press('Enter');
  }
  await checkContrast('.dr-foot .hub-card strong, .dr-chip button');
  await (info.project.name==='desktop'?main:main.locator('.page-content')).evaluate(el=>el.scrollTop=0);
  await mkdir('var/previews',{recursive:true});
  await page.screenshot({path:`var/previews/draft-dimir-${info.project.name}.png`});
  await main.locator('[data-dr="ptimer-on"]').click();
  await main.locator('[data-dr="seat"]').click();
  await expect(main.locator('[data-dr="reshuffle"]')).toHaveCount(0);
  await checkContrast('.dr-seat b, .dr-ring-mid .dr-arrow');
  await main.locator('[data-dr="draft-start"]').click();
  await main.locator('[data-dr="pack-start"]').click();
  await checkContrast('#drClock, .dr-dir, .dr-foot .hub-card strong');
  await page.evaluate(()=>{
    const d=state.draft;
    d.phase='rounds'; d.rs=[{n:1,matches:[{a:d.players[0].id,b:d.players[1].id,res:{aw:2,bw:0,d:0}}],
      t:{total:3000000,endsAt:null,pausedLeft:null,over:false}}];
    render();
  });
  await checkContrast('.dr-p.win, #drClock, [data-dr="rt-go"], [data-dr="rt-plus"]');
});

test('Trade pins tabs below the title and confirmation at the bottom and keeps its dialogs working', async ({page},info)=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await expect.poll(()=>page.evaluate(()=>state.homeLoaded)).toBe(true);
  await page.evaluate(()=>{
    const card={name:'A long card name for the outgoing trade fixture',eur:5,qty:1,pt:Date.now(),img:'/icon-192.png',set:'tst',cn:'1',cond:'NM'};
    state.collection.items=[{...card}];
    state.trade={b:[{...card}],a:[{...card,name:'Incoming fixture',eur:7,cn:'2'}]};
    switchPage('trade');
  });
  const main=page.locator('.trade-page');
  await expect(main).toHaveClass(/hub-page/);
  await expect(main.locator('h1, .trade-summary')).toHaveCount(0);
  await expect(main.locator('.trade-side')).toHaveCount(2);
  await expect(main.locator('.trade-side .tool-heading-copy h2')).toHaveText(['Other person','Me']);
  await expect(main.locator('.trade-total')).toHaveText(['€7.00','€5.00']);
  await expect(main.locator('.trade-verdict')).toHaveText('Pay €2.00');
  const toolbar=main.locator('.trade-toolbar');
  const tabs=main.locator(':scope > .trade-tabs');
  const shell=main.locator(':scope > .trade-toolbar-shell.page-controls');
  const viewport=main.locator('.page-content');
  await expect(toolbar.getByRole('button',{name:'Confirm trade',exact:true})).toBeVisible();
  await expect(toolbar.locator('#tradeConfirm')).toHaveCSS('height','40px');
  await expect(viewport.locator('#tradeConfirm, .trade-verdict')).toHaveCount(0);
  await expect(page.locator('.app-header #tradeConfirm')).toHaveCount(0);
  await expect(toolbar.locator('#tradeClear')).toBeVisible();
  await expect(page.locator('.app-header #tradeClear')).toHaveCount(0);
  await expect(page.locator('.app-titlebar #tradeHistory')).toBeVisible();
  await expect(page.locator('.app-titlebar #tradeHistory svg')).toHaveCount(1);
  await expect(page.locator('#tradeClear')).toHaveCSS('border-top-width','0px');
  await expect(toolbar).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  if(info.project.name!=='desktop')expect(await tabs.evaluate(el => getComputedStyle(el, '::before').backdropFilter)).toContain('blur');
  const original=page.viewportSize();
  for(const size of [original,{width:320,height:700}]){
    await page.setViewportSize(size);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    await expect(main.locator('.trade-side').first()).toBeVisible();
    const bar=await toolbar.boundingBox();
    const header=await page.locator('.app-header, #desktopTradePanel .app-titlebar').last().boundingBox();
    const side=await main.locator('.trade-side').first().boundingBox();
    const confirm=await page.locator('#tradeConfirm').boundingBox();
    const verdict=await main.locator('.trade-verdict').boundingBox();
    const strip=await tabs.boundingBox();
    expect(strip.y).toBeCloseTo(header.y+header.height,0);
    const scroller=await viewport.boundingBox();
    expect(bar.y).toBeGreaterThanOrEqual(scroller.y + scroller.height - 1);
    expect(bar.x).toBeCloseTo(side.x,0);
    expect(bar.width).toBeCloseTo(side.width,0);
    expect(side.y).toBeGreaterThanOrEqual(strip.y + strip.height - 1);
    const cancel=await toolbar.locator('#tradeClear').boundingBox();
    expect(cancel.x+cancel.width).toBeLessThanOrEqual(verdict.x);
    expect(verdict.x+verdict.width).toBeLessThanOrEqual(confirm.x);
    expect(confirm.x+confirm.width).toBeLessThanOrEqual(bar.x+bar.width+0.5);
    expect(verdict.x+verdict.width/2).toBeCloseTo(bar.x+bar.width/2,0);
    expect(await viewport.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    expect(await shell.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  }
  for(const selector of ['[data-tradeadd="a"]','[data-tradeadd="b"]']){
    await expect(main.locator(selector)).toHaveClass(/hub-card/);
    await expect(main.locator(`${selector} .hub-icon svg`)).toHaveCount(1);
  }
  await page.setViewportSize(original);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await viewport.evaluate(el=>{
    const filler=document.createElement('div');
    filler.style.cssText='height:1400px;flex-shrink:0';
    el.append(filler);
  });
  // Resizing back to desktop can restart the panel entrance animation.
  await viewport.hover();
  const pinned=await toolbar.boundingBox();
  const shellBounds=await shell.boundingBox();
  const contentBounds=await viewport.boundingBox();
  const strip=await tabs.boundingBox();
  expect(contentBounds.y+contentBounds.height).toBeCloseTo(shellBounds.y,0);
  if (await page.locator('#desktopTradePanel').count())
    expect(contentBounds.y).toBeCloseTo(strip.y+strip.height,0);
  else {
    expect(contentBounds.y).toBeCloseTo(0,0);
    expect(await viewport.evaluate(el=>parseFloat(getComputedStyle(el).paddingTop))).toBeCloseTo(strip.y+strip.height+16,0);
  }
  await page.mouse.move(contentBounds.x+contentBounds.width/2,contentBounds.y+contentBounds.height/2);
  await page.mouse.wheel(0,450);
  await expect.poll(()=>viewport.evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
  expect(await toolbar.boundingBox()).toEqual(pinned);
  await expect(toolbar.getByRole('button',{name:'Confirm trade',exact:true})).toBeInViewport();
  await viewport.evaluate(el=>el.scrollTop=0);
  await mkdir('var/previews',{recursive:true});
  await page.screenshot({path:`var/previews/trade-menu-style-${info.project.name}.png`});
  await page.locator('#tradeClear').click();
  await expect(page.locator('#inAppConfirm')).toContainText('Clear the whole trade?');
  await expect(page.getByRole('alertdialog',{name:'Clear trade'})).toBeVisible();
  await expect(page.locator('#iacCancel')).toBeFocused();
  await mkdir('var/previews',{recursive:true});
  await page.screenshot({path:`var/previews/trade-clear-dialog-${info.project.name}.png`});
  await page.locator('#iacCancel').click();
  await expect(main.locator('.trade-row')).toHaveCount(2);
  await page.locator('#tradeConfirm').click();
  await expect(page.locator('#inAppConfirm')).toContainText('Confirm this trade?');
  await page.locator('#iacOk').click();
  await expect.poll(()=>page.evaluate(()=>state.collection.items.map(it=>it.name))).toEqual(['Incoming fixture']);
  await expect.poll(()=>page.evaluate(()=>state.trade.a.length+state.trade.b.length)).toBe(0);
  expect(errors).toEqual([]);
});

test('shared dialogs fit small screens, keep keyboard focus and preserve required choices', async ({page},info)=>{
  await page.evaluate(()=>{state.guild='dimir';applyTheme();});
  await page.setViewportSize({width:320,height:480});
  await page.evaluate(()=>{
    window.dialogResults=[];
    openInAppConfirm('Clear the whole trade?',value=>dialogResults.push(value),{title:'Clear trade',ok:'Clear trade',danger:true,icon:'trash'});
  });
  const dialog=page.getByRole('alertdialog',{name:'Clear trade'});
  const box=await dialog.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(16);
  expect(box.y).toBeGreaterThanOrEqual(24);
  expect(box.x+box.width).toBeLessThanOrEqual(304);
  expect(box.y+box.height).toBeLessThanOrEqual(456);
  expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  await expect(page.locator('#iacCancel')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator('#iacOk')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('#iacCancel')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(()=>dialogResults)).toEqual([false]);
  await page.evaluate(()=>openInAppConfirm('Choose whether to keep these cards.',value=>dialogResults.push(value),{ok:'Keep cards',must:true}));
  await page.keyboard.press('Escape');
  await page.locator('#inAppConfirm').click({position:{x:4,y:4}});
  await expect(page.locator('#inAppConfirm')).toBeVisible();
  await page.locator('#iacOk').click();
  expect(await page.evaluate(()=>dialogResults)).toEqual([false,true]);
  await page.evaluate(()=>openInAppPrompt('Rename folder','Folder name','Old name',value=>dialogResults.push(value)));
  const input=page.getByRole('textbox',{name:'Rename folder'});
  await expect(input).toBeFocused();
  await input.fill('New name');
  await mkdir('var/previews',{recursive:true});
  await page.screenshot({path:`var/previews/prompt-dimir-${info.project.name}.png`});
  await input.press('Enter');
  await expect(page.locator('#inAppPrompt')).toHaveCount(0);
  expect(await page.evaluate(()=>dialogResults)).toEqual([false,true,'New name']);
  await page.evaluate(()=>openInAppPrompt('Rename folder','Folder name','Old name',value=>dialogResults.push(value)));
  await expect(input).toBeFocused();
  await page.keyboard.press('Escape');
  expect(await page.evaluate(()=>dialogResults)).toEqual([false,true,'New name',null]);
});

test('Collection value follows name and advanced filters, quantities and binder scope', async ({page})=>{
  await expect.poll(()=>page.evaluate(()=>state.homeLoaded)).toBe(true);
  await page.evaluate(()=>{
    const common={colors:[],cond:'NM',img:'/icon-192.png',legal_cmd:'legal'};
    state.collection.binders=[{id:'value-fixture',name:'Test binder'}];
    state.collection.items=[
      {...common,name:'Sol Ring',type_line:'Artifact',set:'cmm',rarity:'common',qty:2,eur:5,binder:'value-fixture'},
      {...common,name:'Mind Stone',type_line:'Artifact',set:'cmm',rarity:'uncommon',qty:3,eur:2},
      {...common,name:'Forest Bear',type_line:'Creature — Bear',set:'m21',rarity:'common',qty:4,eur:1}
    ];
    switchPage('collection');
  });
  const value=()=>page.evaluate(()=>fmtEur(collectionTotalValue(collectionValueItems()))), query=page.locator('#colSearchQ');
  await expect.poll(value).toBe('€20.00');
  await query.fill('Sol');
  await expect.poll(value).toBe('€10.00');
  await query.fill('No matching card');
  await expect.poll(value).toBe('€0.00');
  await query.fill('');
  await expect.poll(value).toBe('€20.00');
  await page.locator('#colChev').click();
  await page.locator('#colTypeText').fill('Artifact');
  await page.locator('#advGo').click();
  await expect.poll(value).toBe('€16.00');
  expect(await page.evaluate(()=>priceHistOf('__col:all').at(-1)?.[1])).toBe(20);
  await page.locator('#colChev').click();
  await page.locator('#advancedSearchReset').click();
  await page.locator('#advGo').click();
  await expect.poll(value).toBe('€20.00');
  await page.locator('[data-binderopen="value-fixture"]').click();
  await expect.poll(value).toBe('€10.00');
  await query.fill('Forest');
  await expect.poll(value).toBe('€0.00');
});

test('only supported formats appear in rules, search, collection and life setup', async ({page})=>{
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const removedRequests=[];
  page.on('request',request=>{if(new URL(request.url()).pathname==='/format.txt') removedRequests.push(request.url());});
  await openTool(page, 'formatrules');
  await expect(page.locator('[data-fmtrule="commander"]')).toBeVisible();
  await expect(page.locator('[data-fmtrule="admiral"], [data-banfmt="admiral"]')).toHaveCount(0);
  await page.locator('.app-navigation').getByRole('button',{name:'Search',exact:true}).click();
  await page.locator('#qChev').click();
  await page.locator('[data-cs="fmtSel"]').click();
  await expect(page.getByRole('dialog',{name:'Advanced search'}).getByText('Admiral',{exact:true})).toHaveCount(0);
  await expect(page.getByRole('dialog',{name:'Advanced search'}).getByText('Commander',{exact:true})).toBeVisible();
  await page.getByRole('dialog',{name:'Advanced search'}).getByText('Commander',{exact:true}).click();
  await page.locator('#advancedSearchClose').click();
  await expect(page.locator('#advancedSearchScreen')).toHaveCount(0);
  await page.locator('.app-navigation').getByRole('button',{name:'Collection',exact:true}).click();
  await page.locator('#colChev').click();
  await page.locator('[data-cs="colLegal"]').click();
  await expect(page.locator('#colAdvBox').getByText('Admiral',{exact:true})).toHaveCount(0);
  await expect(page.locator('#colAdvBox').getByText('Commander',{exact:true})).toBeVisible();
  await page.locator('#colAdvBox').getByText('Commander',{exact:true}).click();
  await page.locator('#advancedSearchClose').click();
  await expect(page.locator('#advancedSearchScreen')).toHaveCount(0);
  await page.locator('.app-navigation').getByRole('button',{name:'Life',exact:true}).click();
  await page.getByRole('button',{name:'New game'}).click();
  await expect(page.locator('[data-lifefmt="admiral"]')).toHaveCount(0);
  await expect(page.locator('[data-lifefmt]')).toHaveCount(4);
  expect(removedRequests).toEqual([]);
  expect(errors).toEqual([]);
});

test('legacy format decks retain their commander and become playable Commander decks', async ({page})=>{
  await page.evaluate(()=>{
    const leader={id:'legacy-leader',name:'Fixture Commander',type_line:'Legendary Creature — Elf',power:'2',toughness:'2',color_identity:['G'],oracle_text:'',legalities:{commander:'legal'}};
    const land={id:'fixture-forest',name:'Forest',type_line:'Basic Land — Forest',color_identity:['G'],legalities:{commander:'legal'}};
    const rock={id:'fixture-rock',name:'Sol Ring',type_line:'Artifact',color_identity:[],legalities:{commander:'legal'}};
    localStorage.setItem(LS_PREFIX+'folders',JSON.stringify([{id:'legacy-folder',name:'Saved decks',format:'admiral',parentId:'__fmt__:admiral'}]));
    localStorage.setItem(LS_PREFIX+'deck:legacy-format',JSON.stringify({id:'legacy-format',name:'Preserved deck',format:'admiral',folderId:'legacy-folder',admiral:leader,cards:[land,rock],maybeboard:[],tags:{},primer:''}));
    localStorage.setItem(LS_PREFIX+'lifeFmt','admiral');
  });
  await page.reload();
  await expect.poll(()=>page.evaluate(()=>state.homeLoaded)).toBe(true);
  const result=await page.evaluate(()=>{
    const d=getDeck('legacy-format');
    return {format:deckFormat(d),leader:d.admiral.name,cards:d.cards.map(c=>c.name),total:deckTotal(d),
      errors:checkDeckLegality(d).filter(x=>x.level==='error'),folder:state.folders[0],
      life:lifeSpec().life,damage:lethalDmg(),exports:EXPORT_FORMATS.map(x=>x.key),
      leaderTypes:{planeswalker:leaderFitsFormat({type_line:'Legendary Planeswalker',oracle_text:'This card can be your commander.'},'commander'),
        vehicle:leaderFitsFormat({type_line:'Legendary Artifact — Vehicle',power:'5',toughness:'5'},'commander')},
      plain:buildExport(d,'plain'),moxfield:buildExport(d,'moxfield')};
  });
  expect(result).toMatchObject({format:'commander',leader:'Fixture Commander',cards:['Forest','Sol Ring'],total:100,
    errors:[],folder:{format:'commander',parentId:'__fmt__:commander'},life:40,damage:21,exports:['moxfield','plain'],
    leaderTypes:{planeswalker:true,vehicle:false}});
  expect(result.plain).toContain('Forest');
  expect(result.moxfield).toContain('1 Fixture Commander *CMDR*');
  await page.evaluate(()=>openDeck('legacy-format'));
  await expect(page.locator('#brandTitle')).toBeVisible();
  expect(await page.evaluate(()=>backupPayload().decks.find(d=>d.id==='legacy-format').admiral.name)).toBe('Fixture Commander');
});

test('mobile tab labels fit at small and large phone widths', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile');
  for (const width of [320, 360, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    const layout = await page.locator('.app > .app-navigation').evaluate(nav => {
      const row = nav.querySelector('.banner-tabs').getBoundingClientRect();
      return { left: row.left, right: row.right, width: innerWidth,
        labels: [...nav.querySelectorAll('.tab-label')].map(label => {
          const a = label.getBoundingClientRect(), b = label.closest('button').getBoundingClientRect();
          return { left: a.left, right: a.right, parentLeft: b.left, parentRight: b.right };
        }) };
    });
    expect(Math.abs(layout.left - (layout.width - layout.right))).toBeLessThan(2);
    for (const label of layout.labels) {
      expect(label.left).toBeGreaterThanOrEqual(label.parentLeft);
      expect(label.right).toBeLessThanOrEqual(label.parentRight);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test('search and sort controls open below the header and pages start at the top', async ({ page }, info) => {
  const nav = page.locator('.app > .app-navigation');
  for (const [name, input] of [['Decks', '#deckFilter'], ['Collection', '#colSearchQ'], ['Search', '#searchName'], ['Inspiration', '#bsName']]) {
    await nav.getByRole('button', { name, exact: true }).click();
    await expect(page.locator(input)).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    const header = await page.locator('.app-header').boundingBox();
    const field = await page.locator(input).boundingBox();
    if (info.project.name === 'desktop') {
      expect(field.y+field.height).toBeLessThanOrEqual(header.y+header.height);
      continue;
    }
    expect(field.y).toBeGreaterThanOrEqual(header.y + header.height);
    const noticeBottom = await page.locator(input).evaluate(el => {
      const rect = el.closest('main')?.querySelector('.account-warning-slot')?.getBoundingClientRect();
      return rect?.height ? rect.bottom : 0;
    });
    expect(field.y).toBeLessThan(Math.max(header.y + header.height, noticeBottom) + 50);
    if(name === 'Search' || name === 'Inspiration'){
      const bar = await page.locator(input).evaluate(el=> (el.closest('.searchbar') || el.parentElement).getBoundingClientRect().top);
      expect(bar - header.y - header.height).toBeCloseTo(0,0);
    }
  }
  await nav.getByRole('button', { name: 'Search', exact: true }).click();
  await page.locator('#srSortBtn').click();
  const sort = await page.locator('#srSortBtn').boundingBox();
  const menu = await page.locator('#tileMenuPop').boundingBox();
  expect(menu.y).toBeGreaterThanOrEqual(sort.y + sort.height);
  await page.evaluate(() => document.getElementById('tileMenuPop')?.remove());
  await page.locator('#qChev').click();
  await expect(page.getByRole('dialog', {name:'Advanced search'})).toBeVisible();
  await expect(page.locator('.adv-panel')).toBeVisible();
  expect(await page.locator('.adv-panel').evaluate(el => getComputedStyle(el).flexDirection)).toBe('column');
  await expect.poll(async()=>Math.round((await page.locator('#advancedSearchScreen').boundingBox()).x)).toBe(info.project.name==='desktop'?820:0);
  await page.screenshot({ path: `var/previews/search-topdown-${info.project.name}.png` });
});

test('Inspiration period filters live in advanced filters and the cards sit close to search', async ({page},info)=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const rankingRequests = new Set();
  page.on('request', (request) => {
    if (/\/pages\/commanders\/(week|month|year)\.json$/.test(request.url()))
      rankingRequests.add(request.url());
  });
  const rankings = Object.fromEntries(['week','month','year'].map((win) => [
    win, Array.from({length:8},(_,i)=>({
        id:`${win}-${i}`,name:`${win} commander ${i+1}`,type_line:'Legendary Creature — Elf',
        object:'card', layout:'normal', set:'tst', collector_number:String(i + 1),
        legalities:{commander:'legal'},image_uris:{normal:'/icon-192.png'},
    })),
  ]));
  await page.route('https://json.edhrec.com/pages/commanders/*.json', (route) => {
    const win = route.request().url().split('/').at(-1).replace('.json', '');
    const cardviews = rankings[win].map(({ name }) => ({ name }));
    return route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: { container: { json_dict: { cardlists: [{ header: 'Top Commanders', cardviews }] } } },
    });
  });
  await page.route('**/api/scryfall/cards/collection', (route) => {
    const names = new Set(route.request().postDataJSON().identifiers.map(({ name }) => name));
    const data = Object.values(rankings).flat().filter((card) => names.has(card.name));
    return route.fulfill({ json: { object: 'list', data, has_more: false, not_found: [] } });
  });
  await page.locator('.app > .app-navigation').getByRole('button',{name:'Inspiration',exact:true}).click();
  await expect(page.locator('#inspFeed .if-tile')).toHaveCount(8);
  await expect(page.locator('#inspFeed [data-ifwin], #inspFeed .if-winrow')).toHaveCount(0);
  const checkSpacing=async()=>{
    const bar=await page.locator(info.project.name==='desktop' ? '.app-header' : '.inspiration-page .page-searchbar').boundingBox();
    const title=await page.locator('#inspFeed .section-label').boundingBox();
    const cards=await page.locator('#inspFeed .if-tile').first().boundingBox();
    const desktop = info.project.name === 'desktop';
    const tabs = page.locator(desktop ? '.app-header .inspiration-tabs' : '.inspiration-page .inspiration-tabs');
    await expect(tabs.getByRole('tab')).toHaveText(['Commanders','Trending','Decks']);
    const bottom = bar;
    expect(title.y).toBeGreaterThanOrEqual(bottom.y+bottom.height);
    expect(cards.y-title.y-title.height).toBeCloseTo(8,0);
    expect(cards.y-bottom.y-bottom.height).toBeLessThan(50);
  };
  await checkSpacing();
  for(const [win,label] of [['month','Month'],['year','Year']]){
    await page.locator('#bsChev').click();
    const dialog=page.getByRole('dialog',{name:'Inspiration filters'});
    const periods=dialog.getByRole('group',{name:'Time period'});
    await expect(periods.getByRole('button')).toHaveText(['Week','Month','Year']);
    await periods.getByRole('button',{name:label,exact:true}).click();
    await expect(dialog).toBeVisible();
    await expect(periods.getByRole('button',{name:label,exact:true})).toHaveAttribute('aria-pressed','true');
    await page.locator('#advGo').click();
    await expect(page.locator('#advancedSearchScreen')).toHaveCount(0);
    await expect(page.locator('#inspFeed .if-tile').first()).toHaveAttribute('title',`${win} commander 1`);
    await expect(page.locator('[data-iflab]')).toContainText(`This ${win}`);
    await checkSpacing();
  }
  await page.locator('#bsChev').click();
  await expect(page.locator('[data-ifwin="year"]')).toHaveAttribute('aria-pressed','true');
  await page.locator('#advancedSearchReset').click();
  await expect(page.locator('[data-ifwin="week"]')).toHaveAttribute('aria-pressed','true');
  await mkdir('var/previews',{recursive:true});
  await page.screenshot({path:`var/previews/inspiration-period-filters-${info.project.name}.png`});
  await page.locator('#advancedSearchClose').click();
  await expect(page.locator('#inspFeed .if-tile').first()).toHaveAttribute('title','week commander 1');
  await checkSpacing();
  await page.screenshot({path:`var/previews/inspiration-compact-${info.project.name}.png`});
  expect(rankingRequests).toEqual(new Set(
    Object.keys(rankings).map((win) => `https://json.edhrec.com/pages/commanders/${win}.json`),
  ));
  expect(errors).toEqual([]);
});

test('Inspiration filters slide in beside a stable search bar and retain selections', async ({page},info)=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.locator('.app > .app-navigation').getByRole('button',{name:'Inspiration',exact:true}).click();
  const input=page.locator('#bsName');
  const toggle=page.getByRole('button',{name:'Advanced inspiration filters'});
  await expect(page.locator('.app > main > .browse-selects')).toHaveCount(0);
  const field=await input.boundingBox();
  const button=await toggle.boundingBox();
  await expect(page.locator('.searchbar #bsChev')).toBeVisible();
  expect(button.x).toBeGreaterThanOrEqual(field.x+field.width-1);
  expect(button.y+button.height/2).toBeCloseTo(field.y+field.height/2,0);
  expect(button.width).toBeGreaterThanOrEqual(40);
  await expect(toggle.locator('svg path')).toHaveAttribute('d','M4 4h16l-6 7v7l-4 2v-9z');
  await input.fill('Elf');
  await toggle.click();
  const dialog=page.getByRole('dialog',{name:'Inspiration filters'});
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.inspiration-filter-list h2')).toHaveText(['Time period','Color identity','Deck themes']);
  await expect(dialog.locator('.inspiration-filter-list > .bs-row').first()).toHaveCSS('border-radius','0px');
  await expect(dialog).not.toHaveClass(/entering/);
  if (info.project.name === 'desktop') {
    await expect(dialog).toHaveClass(/desktop-tool-panel/);
  } else {
    await expect.poll(async()=>Math.round((await dialog.boundingBox()).x)).toBe(0);
    await expect.poll(()=>dialog.boundingBox()).toEqual({x:0,y:0,...page.viewportSize()});
    await expect(page.locator('.app > .app-navigation')).toHaveAttribute('inert','');
  }
  const dockedField = await input.boundingBox();
  for(const id of ['bsTheme','bsTribe']){
    const trigger=dialog.locator(`[data-cs="${id}"]`);
    const section = dialog.locator('.bs-row').filter({has:page.locator(`[data-cs="${id}"]`)});
    const height = (await section.boundingBox()).height;
    await trigger.click();
    expect((await section.boundingBox()).height).toBe(height);
    await expect(trigger).toHaveAttribute('aria-expanded','true');
    await expect(dialog.locator('.cselect-panel')).toHaveCSS('position','absolute');
    await expect(dialog.locator('.cselect-panel')).toBeInViewport({ratio:0.99});
    if (id==='bsTheme') await page.screenshot({path:`var/previews/inspiration-dropdown-${info.project.name}.png`});
    await expect(dialog.locator('.cselect-panel')).toBeVisible();
    await expect.poll(async()=>{
      const {x,width}=await input.boundingBox();
      return {x,width};
    }).toEqual({x:dockedField.x,width:dockedField.width});
    await expect(dialog.locator('.bs-row')).toHaveCount(3);
    await trigger.click();
    await expect(dialog.locator('.cselect-panel')).toHaveCount(0);
  }
  await dialog.locator('[data-inspiration-color="u"] + .mana-check').click();
  await dialog.locator('[data-inspiration-color="g"] + .mana-check').click();
  expect(await page.evaluate(()=>state.browseSel.combo)).toBe('gu');
  await dialog.locator('[data-cs="bsTheme"]').focus();
  await page.keyboard.type('not a theme');
  const query=dialog.locator('.cs-typeahead input');
  await expect(query).toBeFocused();
  await expect(query).toHaveValue('not a theme');
  await expect(dialog.locator('.cselect-panel input')).toHaveCount(0);
  await expect(dialog.locator('.cs-noresults')).toBeVisible();
  await query.fill('aristocr');
  await expect(dialog.locator('.cselect-opt:visible').first()).toContainText('Aristocrats');
  await page.keyboard.press('Escape');
  await expect(dialog.locator('.cselect-panel')).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await page.goBack();
  await expect(dialog).toHaveCount(0);
  await expect(toggle).toBeFocused();
  await expect(input).toHaveValue('Elf');
  expect((await input.boundingBox()).width).toBe(field.width);
  await toggle.click();
  await expect(dialog.locator('[data-inspiration-color]:checked')).toHaveCount(2);
  await page.locator('#advGo').click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(()=>state.browseSel.combo)).toBe('gu');
  expect(await page.evaluate(()=>state.searchRan)).toBe(false);
  await toggle.click();
  await page.locator('#advancedSearchReset').click();
  await expect(dialog.locator('[data-inspiration-color]:checked')).toHaveCount(0);
  expect(await page.evaluate(()=>state.browseSel.combo)).toBe('');
  await mkdir('var/previews',{recursive:true});
  await page.screenshot({path:`var/previews/inspiration-filters-${info.project.name}.png`});
  await page.locator('#advancedSearchClose').click();
  await expect(page.locator('#advancedSearchScreen')).toHaveCount(0);
  await expect(toggle).toBeFocused();
  await expect(page.locator('.app > .app-navigation')).not.toHaveAttribute('inert','');
  await expect.poll(async () => (await input.boundingBox()).width).toBe(field.width);
  expect(errors).toEqual([]);
});

test('Inspiration has no format selector and searches for Commanders', async ({page})=>{
  const queryName='CommanderScopeFixture';
  const leader={
    id:'commander-scope', name:queryName, type_line:'Legendary Creature — Elf',
    legalities:{commander:'legal',standard:'not_legal'},
    image_uris:{normal:'/icon-192.png'},
  };
  await page.route('**/api/scryfall/cards/search?*',route=>{
    const query=new URL(route.request().url()).searchParams.get('q') || '';
    if (!query.includes(queryName)) return route.fallback();
    return route.fulfill({json:{data:[leader],has_more:false}});
  });
  await page.evaluate(leader=>{
    state.searchFormat='standard';
    _inspFeed.data['commander|week']={win:'week',cards:[leader]};
  },leader);
  await page.locator('.app > .app-navigation').getByRole('button',{name:'Inspiration',exact:true}).click();
  await expect(page.locator('#inspFeed .if-tile')).toHaveCount(1);
  const search=page.locator('#bsName');
  const request=page.waitForRequest(req=>{
    const url=new URL(req.url());
    return url.pathname.endsWith('/cards/search') && url.searchParams.get('q')?.includes(queryName);
  },{timeout:8000});
  await search.fill(queryName);
  await search.press('Enter');
  const query=new URL((await request).url()).searchParams.get('q');
  expect(query).toContain('is:commander');
  expect(query).toContain('legal:commander');
  expect(query).not.toContain('legal:standard');
  await expect(page.locator('#bsNameResults .sr-tile img')).toHaveAttribute('alt',queryName);
  await page.locator('#bsChev').click();
  const dialog=page.getByRole('dialog',{name:'Inspiration filters'});
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('[data-cs="bsFmt"], [data-cs="bsStyle"]')).toHaveCount(0);
  await page.locator('#advancedSearchReset').click();
  await expect(dialog.locator('[data-inspiration-color]')).toHaveCount(6);
});

test('clear search filters restores the random card and keeps the selected sort', async ({page})=>{
  await page.evaluate(()=>{
    switchPage('search');
    state.searchSort='cmc';
    state.searchOtag='draw';
    state.searchRan=true;
    render();
  });
  const clear=page.locator('.searchbar #clearSearchFilters');
  await expect(clear).toBeVisible();
  await clear.click();
  await expect(clear).toBeHidden();
  expect(await page.evaluate(()=>[state.searchOtag,state.searchRan,state.searchSort])).toEqual(['',false,'cmc']);
  await expect(page.locator('#cotdBox')).not.toHaveCSS('display','none');
});

test('advanced search fills the screen, retains filters through back, and applies or resets them', async ({ page }, info) => {
  if (info.project.name === 'desktop') await page.setViewportSize({width:820,height:844});
  const errors = [];
  page.on('pageerror', error=>errors.push(error.message));
  await page.locator('.app > .app-navigation').getByRole('button', {name:'Search', exact:true}).click();
  await page.locator('#searchName').fill('Dragon');
  const advanced = page.getByRole('button', {name:'Advanced search', exact:true});
  await expect(advanced.locator('svg path')).toHaveAttribute('d', 'M4 4h16l-6 7v7l-4 2v-9z');
  const sort = await page.locator('#srSortBtn').boundingBox();
  const toggle = await advanced.boundingBox();
  expect(Math.abs(toggle.y - sort.y)).toBeLessThan(1);
  expect(toggle.x + toggle.width).toBeLessThanOrEqual(sort.x);
  await advanced.click();
  const dialog = page.getByRole('dialog', {name:'Advanced search'});
  await expect(dialog).toBeVisible();
  await expect.poll(async()=>Math.round((await dialog.boundingBox()).x)).toBe(0);
  const bounds = await dialog.boundingBox();
  expect(bounds).toEqual({x:0, y:0, ...page.viewportSize()});
  const heading = await page.locator('#advancedSearchTitle').boundingBox();
  expect(Math.abs(heading.x + heading.width / 2 - bounds.width / 2)).toBeLessThan(1);
  expect(await page.locator('#advancedSearchTitle').evaluate(el=>getComputedStyle(el).fontFamily))
    .toBe(await page.locator('#brandTitle').evaluate(el=>getComputedStyle(el).fontFamily));
  const reset = await dialog.locator('#advancedSearchReset').boundingBox();
  const back = await dialog.locator('#advancedSearchClose').boundingBox();
  const menu = await dialog.locator('[data-app-menu]').boundingBox();
  expect(menu.x + menu.width).toBeLessThanOrEqual(heading.x);
  expect(back.x).toBeGreaterThanOrEqual(heading.x + heading.width);
  const searchButton = page.getByRole('button', {name:'Search cards', exact:true});
  const searchPosition = await searchButton.boundingBox();
  expect(reset.y).toBe(searchPosition.y);
  expect(reset.x + reset.width).toBeLessThan(searchPosition.x);
  expect(searchPosition.width).toBe(54);
  expect(searchPosition.height).toBe(54);
  expect(bounds.width - searchPosition.x - searchPosition.width).toBe(16);
  expect(bounds.height - searchPosition.y - searchPosition.height).toBe(16);
  await expect(searchButton).toHaveCSS('border-radius', '50%');
  await expect(page.locator('#advName')).toHaveValue('Dragon');
  await page.locator('#oracleText').fill('draw');
  await page.locator('[data-cs="fmtSel"]').click();
  await page.locator('[data-csopt="fmtSel"][data-val="commander"]').click();
  await expect(page.locator('#oracleText')).toHaveValue('draw');
  await page.locator('#advancedSearchBody').evaluate(el=>el.scrollTop=400);
  expect(await searchButton.boundingBox()).toEqual(searchPosition);
  await page.locator('#advancedSearchBody').evaluate(el=>el.scrollTop=el.scrollHeight);
  const finalField = await dialog.locator('.adv-row').last().boundingBox();
  expect(finalField.y + finalField.height).toBeLessThan(searchPosition.y);
  await expect(dialog.locator('.info-i')).toHaveCount(0);
  await page.screenshot({path:`var/previews/advanced-search-${info.project.name}.png`});
  await page.goBack();
  await expect(dialog).toHaveCount(0);
  await expect(advanced).toBeFocused();
  await expect(page.locator('#searchName')).toHaveValue('Dragon');
  await advanced.click();
  await expect(page.locator('#oracleText')).toHaveValue('draw');
  await page.locator('#advGo').click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(()=>page.evaluate(()=>state.searchRan)).toBe(true);
  expect(await page.evaluate(()=>buildAdvancedClause())).toContain('draw');
  const clear=page.getByRole('button',{name:'Clear filters',exact:true});
  await clear.click();
  await expect(clear).toBeHidden();
  await expect(page.locator('#searchName')).toHaveValue('Dragon');
  expect(await page.evaluate(()=>buildAdvancedClause())).not.toContain('draw');
  await advanced.click();
  await page.locator('#advancedSearchReset').click();
  await expect(dialog).toBeVisible();
  await expect(page.locator('#oracleText')).toHaveValue('');
  await expect(page.locator('#advName')).toHaveValue('');
  await page.locator('#advancedSearchClose').click();
  await expect(dialog).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Search uses Collection-style spacing with an integrated bar that stays visible while scrolling', async ({page},info)=>{
  if (info.project.name === 'desktop') await page.setViewportSize({width:820,height:844});
  // Compare the search fields themselves; the guest-only backup warning is
  // separate Collection content and has its own layout coverage.
  await page.addStyleTag({content:'.account-warning-slot { display:none !important; }'});
  await page.locator('.app-navigation').getByRole('button',{name:'Collection',exact:true}).click();
  const collection=await page.locator('#colSearchQ').evaluate(el=>{
    const bar=el.closest('.searchbar'), viewport=el.closest('.tab-viewport');
    const rect=bar.getBoundingClientRect(), bounds=viewport.getBoundingClientRect(), style=getComputedStyle(bar);
    return {inset:rect.left-bounds.left,top:rect.top-bounds.top,height:rect.height,
      padding:style.padding,border:style.borderBottomWidth,shadow:style.boxShadow};
  });
  await page.locator('.app-navigation').getByRole('button',{name:'Search',exact:true}).click();
  await page.evaluate(()=>{
    state.searchResults=Array.from({length:60},(_,i)=>({id:`sticky-${i}`,name:`Sticky fixture ${i}`,
      type_line:'Artifact',layout:'normal',colors:[],color_identity:[],rarity:'common',set:'tst',collector_number:String(i+1),
      prices:{},legalities:{commander:'legal'},image_uris:{normal:'/icon-192.png',small:'/icon-192.png'}}));
    state.searchRan=true; render();
  });
  await expect(page.locator('.search-page > .searchbar')).toHaveCount(0);
  const bar=page.locator('.search-content > .page-searchbar');
  const viewport=page.locator('.search-content.tab-viewport');
  await expect(bar).toBeVisible();
  const geometry=await bar.evaluate(el=>{
    const viewport=el.closest('.tab-viewport'), rect=el.getBoundingClientRect(), bounds=viewport.getBoundingClientRect(), style=getComputedStyle(el);
    return {inset:rect.left-bounds.left,top:rect.top-bounds.top,height:rect.height,
      padding:style.padding,border:style.borderBottomWidth,shadow:style.boxShadow,
      fillsWidth:Math.abs(rect.width-(viewport.clientWidth-2*parseFloat(getComputedStyle(viewport).paddingLeft)))<2};
  });
  expect(await bar.evaluate(el=>{
    const rect=el.getBoundingClientRect(),bounds=el.closest('.tab-viewport').getBoundingClientRect();
    return Math.abs((rect.left-bounds.left)-(bounds.right-rect.right));
  })).toBeLessThan(1);
  const titleHeight = (await page.locator('.app-header').boundingBox()).height;
  expect(geometry).toMatchObject({...collection,top:titleHeight});
  expect(await bar.evaluate(el=>getComputedStyle(el,'::before').backdropFilter)).toContain('blur');
  expect(geometry.fillsWidth).toBe(true);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const header=await page.locator('.app-header').boundingBox(), nav=await page.locator('.app > .app-navigation').boundingBox();
  for(const position of [300,1200,100000]){
    await viewport.evaluate((el,position)=>el.scrollTop=position,position);
    const rect=await bar.boundingBox();
    expect(rect.y).toBeCloseTo(titleHeight,0);
    expect(rect.x).toBe((await viewport.boundingBox()).x+collection.inset);
    expect(await page.locator('#searchName').evaluate(el=>{
      const r=el.getBoundingClientRect();
      return document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===el;
    })).toBe(true);
    expect(await bar.evaluate(el=>{
      const r=el.getBoundingClientRect();
      // The top margin can be clipped out of the scrolling viewport rather
      // than belonging to the field itself. Neither may expose card content.
      const hit=document.elementFromPoint(r.left+r.width/2,r.top-6);
      return !hit?.closest('.tab-viewport') || hit.closest('.page-searchbar')===el;
    })).toBe(true);
    expect(await bar.evaluate(el=>{
      const r=el.getBoundingClientRect();
      return document.elementFromPoint(r.left+r.width/2,r.bottom+8)?.closest('.page-searchbar')===el;
    })).toBe(true);
    expect(await bar.evaluate(el=>{
      const r=el.getBoundingClientRect();
      return [r.left-4,r.right+4].every(x=>[r.top+8,r.bottom+8].every(y=>
        document.elementFromPoint(x,y)?.closest('.sticky-searchbar')===el));
    })).toBe(true);
    expect(await page.locator('.app-header').boundingBox()).toEqual(header);
    expect(await page.locator('.app > .app-navigation').boundingBox()).toEqual(nav);
  }
  await viewport.evaluate((el) => { el.scrollTop = 0; });
  const clippedViewport = await viewport.evaluate((el) => getComputedStyle(el).clipPath);
  const pinnedBar = await bar.boundingBox();
  const bounds = await viewport.boundingBox();
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.wheel(0, -140);
  await expect.poll(() => viewport.evaluate((el) => el.getAnimations({ subtree: true })
    .some((animation) => animation.id === 'scroll-edge-stretch' && animation.currentTime > 20)))
    .toBe(true);
  expect(await viewport.evaluate((el) => getComputedStyle(el).clipPath)).toBe(clippedViewport);
  expect(await bar.boundingBox()).toEqual(pinnedBar);
  await page.locator('#srSortBtn').click();
  await expect(page.locator('#tileMenuPop')).toBeVisible();
  await page.evaluate(()=>document.getElementById('tileMenuPop').remove());
  await mkdir('var/previews',{recursive:true});
  await page.screenshot({path:`var/previews/search-integrated-sticky-${info.project.name}.png`});
});

test('compact card details keep controls in view and rules scroll on small screens', async ({page},info)=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.evaluate(()=>{
    state.guild='dimir'; applyTheme();
    window.detailFixture={id:'details-layout-fixture',name:'A Very Long Card Name, Keeper of the Distant and Forgotten Archives',
      layout:'normal',type_line:'Legendary Creature — Wizard',colors:['U'],color_identity:['U'],
      set:'tst',collector_number:'1',prices:{eur:'1234.56'},_salt:2.70,legalities:{commander:'legal'},
      oracle_text:Array.from({length:40},()=> 'Whenever you draw a card, gain 1 life.').join('\n'),
      image_uris:{normal:'/icon-192.png',large:'/icon-192.png',small:'/icon-192.png'}};
    openCardInfo(window.detailFixture);
  });
  if(info.project.name==='desktop'){
    await expect(page.locator('#cardSheetOverlay')).toHaveClass(/card-details-panel/);
    await expect(page.locator('#cardPanelBack')).toBeVisible();
    await page.setViewportSize({width:390,height:844});
  }
  const sheet=page.locator('#cardSheetOverlay'), details=sheet.locator('main.card-detail');
  const summary=sheet.getByRole('region',{name:'Card overview'});
  await expect(summary).toHaveCSS('background-clip', 'padding-box, border-box');
  await expect(summary).toHaveCSS('background-image', /linear-gradient.*26px/);
  const price=summary.locator('#csPrice'), salt=summary.locator('#csSaltRow');
  await expect(summary.locator('h1')).toHaveText('A Very Long Card Name, Keeper of the Distant and Forgotten Archives');
  await expect(price).toContainText('€1234.56');
  await expect(salt).toContainText('2.70');
  const original=page.viewportSize();
  for(const size of [original,{width:320,height:480}]){
    await page.setViewportSize(size);
    await expect(price).toBeInViewport();
    await expect(salt).toBeInViewport();
    const nav=sheet.locator('.app-navigation');
    const bounds=await nav.boundingBox();
    expect(await details.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    await details.evaluate(el=>el.scrollTop=el.scrollHeight);
    expect(await details.evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
    expect(await nav.boundingBox()).toEqual(bounds);
    await details.evaluate(el=>el.scrollTop=0);
  }
  await page.setViewportSize(original);
  await price.click();
  await expect(page.locator('#phOverlay')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#phOverlay')).toHaveCount(0);
  await expect(sheet).toBeVisible();
  await mkdir('var/previews',{recursive:true});
  await page.screenshot({path:`var/previews/card-details-redesign-${info.project.name}.png`});
  await sheet.locator('.deck-card-backdrop-target').click();
  await expect(sheet).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Compact deck card details retain editing, updated metrics and tab navigation', async ({page},info)=>{
  if(info.project.name==='desktop') await page.setViewportSize({width:390,height:844});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  // Establish a user navigation before opening a fixture with history-backed actions.
  await page.getByRole('button',{name:'Open menu',exact:true}).click();
  await page.evaluate(()=>{
    state.guild='dimir'; applyTheme();
    const card={id:'details-deck-fixture',name:'Archive Adept',layout:'normal',type_line:'Creature — Wizard',
      colors:['U'],color_identity:['U'],set:'tst',collector_number:'1',prices:{eur:'1.50'},_salt:0,
      legalities:{modern:'legal',commander:'legal'},oracle_text:'Draw a card.',
      image_uris:{normal:'/icon-192.png',large:'/icon-192.png',small:'/icon-192.png'}};
    const deck={id:'details-deck',name:'Details fixture',format:'modern',cards:[card],maybeboard:[]};
    state.decksIndex.push(deck);
    window.detailDeck=deck;
    openCardActionSheet(deck,card,'main',0);
  });
  const sheet=page.locator('#cardSheetOverlay');
  await expect(sheet.getByRole('dialog', { name: 'Archive Adept' })).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Close card details' })).toHaveCount(0);
  await expect(sheet.locator('#csSaltRow')).toContainText('0.00');
  await expect(sheet.locator('#csSaltRow')).toBeEnabled();
  await sheet.locator('#csAddOne').click();
  await expect.poll(()=>page.evaluate(()=>window.detailDeck.cards.length)).toBe(2);
  await expect(page.locator('#csAddSheet')).toHaveCount(0);
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('[data-deck-count]')).toHaveText('2');
  await expect(sheet.locator('.sheet-title')).toHaveText('Archive Adept');
  await expect(sheet.locator('#csPrice')).toContainText('€1.50');
  const section=sheet.locator('.detail-sec:has(#sheetOracle)');
  const label=await section.locator('.detail-h').boundingBox(), content=await section.locator('#sheetOracle').boundingBox();
  expect(label.y+label.height).toBeLessThanOrEqual(content.y);
  await expect(section).toHaveCSS('border-radius','0px');
  await expect(sheet.locator('#csChangePrinting')).toBeEnabled();
  await mkdir('var/previews',{recursive:true});
  await page.screenshot({path:`var/previews/card-details-deck-${info.project.name}.png`});
  await sheet.locator('.app-navigation').getByRole('button',{name:'Collection',exact:true}).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.locator('#brandTitle')).toHaveText('COLLECTION');
  await page.evaluate(()=>openCardInfo({...window.detailDeck.cards[0],name:'Updated Printing',prices:{eur:'3.00'},_salt:null}));
  await expect(sheet.locator('.sheet-title')).toHaveText('Updated Printing');
  await expect(sheet.locator('#csSaltRow')).toContainText('—');
  await expect(sheet.locator('#csSaltRow')).toBeDisabled();
  await sheet.locator('.deck-card-backdrop-target').click();
  await expect(sheet).toHaveCount(0);
  await expect(page.locator('#brandTitle')).toHaveText('COLLECTION');
  if(info.project.name==='desktop'){
    await page.setViewportSize({width:1280,height:900});
    await page.evaluate(()=>openCardInfo(window.detailDeck.cards[0]));
    await expect(sheet).toHaveClass(/card-details-panel/);
    await expect(sheet.locator('.cs-pop-x, [data-app-menu]')).toHaveCount(0);
    await sheet.locator('#cardPanelBack').click();
    await expect(sheet).toHaveCount(0);
    await page.locator('#homeBtn').click();
    await expect(workspaceTitle(page)).toHaveText(/DECKHAND/i);
  }
  expect(errors).toEqual([]);
});

test('Similar Cards starts at the top, reads downward and keeps its place after opening a result', async ({page},info)=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const base={layout:'normal',type_line:'Creature — Wizard',oracle_text:'',colors:['U'],color_identity:['U'],
    set:'tst',collector_number:'1',rarity:'common',prices:{eur:'1.00'},_salt:0,legalities:{commander:'legal'},
    image_uris:{normal:'/icon-192.png',large:'/icon-192.png',small:'/icon-192.png'}};
  const source={...base,id:'similar-source',name:'Similar source'};
  const pool=Array.from({length:18},(_,i)=>({...base,id:`similar-result-${i}`,name:`Similar result ${i+1}`}));
  await page.locator('#homeBtn').click();
  await page.evaluate(({source,pool})=>{
    window.detailRequests=[];
    edhrecFetchJson=async path=>{
      window.detailRequests.push(path);
      return {similar:pool.map(c=>c.name),container:{json_dict:{cardlists:[{header:'Top Cards',cardviews:pool}]}}};
    };
    namesToLegalCards=async names=>names.map(name=>pool.find(c=>c.name===name)).filter(Boolean);
    openCardInfo(source);
  },{source,pool});
  await revealDeckCardActions(page);
  await page.locator('#ciSimilar').click();
  const similar=page.locator('#cardRecoOverlay'), main=similar.locator('main');
  await expect(similar.getByRole('tab',{name:'Similar'})).toHaveAttribute('aria-selected','true');
  const tiles=similar.locator('[aria-label="Similar"] .sr-tile');
  await expect(tiles).toHaveCount(pool.length);
  expect(await page.evaluate(()=>window.detailRequests)).toContain('/pages/cards/similar-source.json');
  expect(await tiles.evaluateAll(nodes=>nodes.map(n=>decodeURIComponent(n.dataset.name)))).toEqual(pool.map(c=>c.name));
  expect(await main.evaluate(el=>el.scrollTop)).toBe(0);
  await mkdir('var/previews',{recursive:true});
  await page.screenshot({path:`var/previews/similar-cards-top-${info.project.name}.png`});
  await tiles.last().scrollIntoViewIfNeeded();
  const keep=await main.evaluate(el=>el.scrollTop);
  await tiles.last().dispatchEvent('click');
  await expect(page.locator('#ciImg')).toHaveAttribute('alt',pool.at(-1).name);
  await revealDeckCardActions(page);
  await page.locator('#ciSimilar').click();
  await expect(similar.locator('#crImg')).toHaveAttribute('alt',pool.at(-1).name);
  await expect(tiles).toHaveCount(pool.length);
  await page.goBack();
  await expect(similar.locator('#crImg')).toHaveAttribute('alt',source.name);
  await page.goBack();
  await expect(similar).toBeVisible();
  expect(await main.evaluate(el=>el.scrollTop)).toBeCloseTo(keep,0);
  if(info.project.name==='desktop'){
    await page.goBack();
    await expect(similar).toHaveCount(0);
    await expect(page.locator('#cardSheetOverlay.card-details-panel #ciImg')).toHaveAttribute('alt',source.name);
    await page.locator('#ciPrint').click();
    await expect(page.locator('#printOverlay')).toHaveClass(/card-printing-panel/);
    await page.locator('#ppClose').click();
    await expect(page.locator('#printOverlay')).toHaveCount(0);
    await page.locator('#cardPanelBack').click();
    await expect(page.locator('#cardSheetOverlay, #printOverlay, #cardRecoOverlay')).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

test('Desktop settings buttons sit on a transparent section',async({page},info)=>{
  test.skip(info.project.name!=='desktop');
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.evaluate(()=>switchPage('settings'));
  const section=page.locator('.settings-page .menu-tools > .settings-section').first();
  await expect(section).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await page.screenshot({path:'var/previews/settings-buttons.png'});
});

test('Played with has two tabs and scopes recommendations to the selected commander',async({page},info)=>{
  const queries=[];
  await page.route('**/api/inspiration?*',route=>{
    const params=new URL(route.request().url()).searchParams;
    queries.push(params);
    return route.fulfill({json:{sections:[{header:'Top Cards',names:['Arcane Signet']}]}});
  });
  await page.evaluate(()=>{
    const card=name=>({name,id:name,type_line:'Artifact',color_identity:[],legalities:{commander:'legal'},image_uris:{normal:'/icon-192.png',large:'/icon-192.png'}});
    edhrecFetchJson=async()=>({similar:['Mana Vault'],container:{json_dict:{cardlists:[
      {header:'Top Commanders',cardviews:[card('Atraxa, Praetors’ Voice')]},
      {header:'Top Cards',cardviews:[card('Arcane Signet')]}
    ]}}});
    namesToLegalCards=async names=>names.map(card);
    _inspFeed.data['commander|week']={win:'week',cards:[card('Sample leader')]};
    switchPage('browse');
    window.testRing=card('Sol Ring');
  });
  const feedWidth=(await page.locator('#inspFeed .if-tile').boundingBox()).width;
  await page.evaluate(()=>openCardReco(window.testRing));
  const overlay=page.locator('#cardRecoOverlay');
  await expect(overlay.locator('#playedWithBody .sr-tile')).toHaveCount(1);
  expect((await overlay.locator('#playedWithBody .sr-tile').boundingBox()).width).toBeCloseTo(feedWidth,0);
  await expect(overlay.getByRole('tab')).toHaveText(['Recommended','Similar']);
  await expect(overlay.locator('.app-titlebar [role=tab]')).toHaveCount(info.project.name==='desktop'?2:0);
  await overlay.getByRole('tab',{name:'Recommended'}).press('End');
  await expect(overlay.locator('[role=tabpanel]:visible .sr-tile')).toHaveCount(1);
  await overlay.locator('.detail-filter').click();
  const panel=page.locator('.detail-filter-panel');
  await expect.poll(async()=>{
    const bounds=await panel.boundingBox();
    return Math.round(bounds.x+bounds.width);
  }).toBe(page.viewportSize().width);
  if(info.project.name==='desktop'){
    await expect(panel).toHaveClass(/desktop-tool-panel/);
    await expect(panel).not.toHaveAttribute('aria-modal','true');
    const header=await overlay.locator('.app-titlebar').boundingBox();
    const bounds=await panel.boundingBox();
    expect(bounds.y).toBeCloseTo(header.y+header.height,0);
    expect(bounds.width).toBeCloseTo(460,0);
    expect(bounds.y+bounds.height).toBeCloseTo(page.viewportSize().height,0);
    const back=await panel.getByRole('button',{name:'Back to inspiration'}).boundingBox();
    expect(back.x-bounds.x).toBeLessThan(30);
    await expect(panel.locator('.app-titlebar')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    expect(await panel.evaluate(el=>getComputedStyle(el).backdropFilter)).toContain('blur');
    await expect(overlay.getByRole('tab',{name:'Recommended'})).toBeInViewport();
  }
  await panel.locator('[data-mode=out]').click();
  await panel.locator('input[aria-label="Card name"]').fill('Mana Vault');
  await panel.getByRole('button',{name:'Apply filters'}).click();
  await expect(panel).toHaveCount(0);
  await overlay.getByRole('tab',{name:'Similar'}).press('ArrowRight');
  await expect(overlay.locator('#playedWithBody')).toContainText('In decks led by');
  expect(queries).toHaveLength(1);
  expect(queries[0].get('leader')).toBe('atraxa-praetors-voice');
  expect(queries[0].get('in')).toBe('Sol Ring');
  expect(queries[0].get('out')).toBe('Mana Vault');
});

test('Inspiration shares its background fade and opens recommendations and card details from the top', async ({page},info)=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.evaluate(()=>{
    const base={layout:'normal',colors:['U'],color_identity:['U'],rarity:'rare',set:'tst',collector_number:'1',
      prices:{eur:'1.00'},legalities:{commander:'legal'},image_uris:{normal:'/icon-192.png',large:'/icon-192.png',small:'/icon-192.png'}};
    const leader={...base,id:'fade-leader',name:'Fade Commander',type_line:'Legendary Creature — Wizard',oracle_text:'Draw a card.'};
    const pool=Array.from({length:16},(_,i)=>({...base,id:`detail-fixture-${i}`,name:`Detail fixture ${i}`,
      type_line:'Creature — Wizard',oracle_text:'Flying\n'+Array.from({length:12},()=> 'Whenever you draw a card, gain 1 life.').join('\n')}));
    _inspFeed.data['commander|week']={win:'week',cards:[leader]};
    state._recoCache[recoCacheKey(leader,null)]={pool,themes:[],edhrecSourced:true,sections:[
      {header:'High Synergy Cards',names:pool.slice(0,8).map(c=>c.name)},
      {header:'Creatures',names:pool.slice(8).map(c=>c.name)}
    ]};
  });
  await page.locator('.app-navigation').getByRole('button',{name:'Inspiration',exact:true}).click();
  await expect(page.locator('#inspFeed .if-tile')).toHaveCount(1);
  await expect(page.locator('#inspFeed .if-tile')).toHaveCSS('border-top-width','1px');
  const light = await page.locator('html').evaluate(el => el.dataset.main === 'W' || el.dataset.theme === 'light');
  const filterInk = light ? 'rgb(17, 17, 17)' : 'rgb(255, 255, 255)';
  if (info.project.name === 'desktop') {
    await expect(page.locator('.app-header #bsName')).toBeVisible();
    await expect(page.locator('.app-header .page-searchbar #bsChev')).toHaveCSS('color',filterInk);
  } else {
    const backgrounds=await page.locator('.inspiration-page').evaluate(el=>{
      const pageStyle=getComputedStyle(el), toolbar=getComputedStyle(el.querySelector('.deck-controls'),'::before');
      return {page:pageStyle.backgroundImage,toolbar:toolbar.backgroundImage,body:getComputedStyle(document.body,'::before').backgroundImage,
        blur:toolbar.backdropFilter};
    });
    expect(backgrounds.page).toBe(backgrounds.body);
    expect(backgrounds.toolbar).toBe('none');
    expect(backgrounds.blur).toContain('blur');
  }
  await expect(page.locator('#inspFeed .section-label')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await expect(page.locator('#inspFeed .section-label')).toHaveCSS('background-image','none');
  const feedWidth=(await page.locator('#inspFeed .if-tile').boundingBox()).width;
  await page.locator('#inspFeed .if-tile').click();
  const reco=page.locator('#recoOverlay'), recoMain=reco.locator('main');
  await expect(reco).toBeVisible();
  await expect(reco.locator('.app-titlebar [role=tab]')).toHaveCount(info.project.name==='desktop'?3:0);
  await expect(reco.locator('.sr-tile').first()).toHaveCSS('border-top-width','1px');
  await expect(reco.locator('#recoBody .section-label .col-group-name')).toHaveText(['High Synergy Cards','Creatures']);
  expect(await recoMain.evaluate(el=>el.scrollTop)).toBe(0);
  const hero=await reco.locator('.reco-admiral').boundingBox(), body=await reco.locator('#recoBody').boundingBox();
  await expect(reco.locator('.st-body, .st-price, .add-btn')).toHaveCount(0);
  const firstRow=reco.locator('.sr-tile');
  const left=await firstRow.first().boundingBox(), right=await firstRow.nth(1).boundingBox();
  expect(right.x-left.x-left.width).toBeCloseTo(6,0);
  expect(left.width).toBeCloseTo(feedWidth,0);
  if(info.project.name==='desktop'){
    expect(body.x-hero.x-hero.width).toBeGreaterThan(16);
    await expect(reco.locator('.ov-nav')).toBeHidden();
    await expect(reco.locator('.reco-back')).toBeVisible();
    const rail=await page.locator('.app > .app-navigation').boundingBox();
    expect((await reco.boundingBox()).x).toBeGreaterThanOrEqual(rail.x+rail.width-1);
  } else {
    expect(hero.y+hero.height).toBeLessThanOrEqual(body.y);
    await expect(reco.locator('.ov-nav')).toBeVisible();
  }
  const sections=await reco.locator('#recoBody .edh-sec').all();
  let last=body.y;
  for(const section of sections){
    const bounds=await section.boundingBox(), title=await section.locator('.section-label').boundingBox();
    const grid=await section.locator('.sr-grid').boundingBox();
    expect(bounds.y).toBeGreaterThanOrEqual(last); last=bounds.y+bounds.height;
    expect(title.y+title.height).toBeLessThanOrEqual(grid.y);
    await expect(section.locator('.section-label')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  }
  await mkdir('var/previews',{recursive:true});
  await page.screenshot({path:`var/previews/inspiration-recommendations-top-${info.project.name}.png`});
  await expect(reco.getByRole('tab')).toHaveText(['Recommended','Similar','Decks']);
  if(info.project.name==='mobile'){
    const above=await reco.evaluate(el=>{
      const tabs=el.querySelector('.detail-tabs').getBoundingClientRect();
      const main=el.querySelector('main');
      const heading=el.querySelector('.deck-group-toggle');
      main.scrollTop=heading.getBoundingClientRect().top-tabs.top-10;
      const rect=heading.getBoundingClientRect();
      return rect.top<tabs.bottom && !!document.elementFromPoint(rect.left+25,rect.top+5)?.closest('.detail-tabs');
    });
    expect(above).toBe(true);
    await recoMain.evaluate(el=>el.scrollTop=0);
  }
  const pick=firstRow.first();
  await pick.click({delay:560});
  await expect(pick).toHaveCSS('outline-style','solid');
  await expect(pick.locator('img').first()).toHaveCSS('filter','brightness(0.72)');
  const add=reco.locator('#recoCreate');
  await expect(add).toHaveText('1');
  await expect(add).toBeInViewport();
  await add.click();
  const actions=page.locator('#fabMenu');
  await expect(actions.locator('.fab-action-label')).toHaveText([...(info.project.name==='mobile'?['Played with']:[]),'Add to Wants','Add to deck…','Add to collection…','Deselect all']);
  await actions.getByRole('button',{name:'Add to deck…'}).click();
  await expect(page.locator('#deckPickPopup [data-newdeck]')).toContainText('Fade Commander');
  await page.locator('#dpCancel').click();
  await firstRow.nth(1).click();
  await expect(add).toHaveText('2');
  await page.screenshot({path:'var/previews/selected-'+info.project.name+'.png',scale:'css'});
  await add.click();
  await actions.getByRole('button',{name:'Add to collection…'}).click();
  await expect(page.locator('#acAdd')).toHaveText('Add to collection (2)');
  await page.locator('#acCancel').click();
  await add.click();
  await actions.getByRole('button',{name:'Deselect all'}).click();
  await expect(add).toBeHidden();
  const toggle=reco.locator('.deck-group-toggle').first();
  await toggle.click();
  await expect(reco.locator('.sr-grid').first()).toBeHidden();
  await toggle.click();
  await expect(reco.locator('.sr-grid').first()).toBeVisible();
  const decks = Array.from({length: 6}, (_, i) => ({
    tags: [i ? 'Deck ' + i : 'Tokens'], urlhash: i ? 'box' + i : 'sample', price: 180, savedate: '2026-12-16',
  }));
  await page.route('**/api/inspiration?*',route=>route.fulfill({json:{decks}}));
  await page.route('**/api/inspiration?deck=box*',route=>route.fulfill({json:{
    a:'Fade Commander',c:['Detail fixture 0']
  }}));
  let previews = 0;
  await page.route('**/api/inspiration?deck=sample',route=>{
    previews++;
    return route.fulfill({json:{
    n:'Fade Commander',by:'EDHREC',a:'Fade Commander',f:'commander',c:['Detail fixture 0','Detail fixture 0']
    }});
  });
  const data=await reco.evaluate(el=>{
    el.detail.cards[0].image_uris = {normal:'/icon-192.png', art_crop:'/icon-192.png?cover=fixture0'};
    return [el.detail.card,el.detail.cards[0]];
  });
  await page.route('**/api/scryfall/cards/collection',route=>route.fulfill({json:{data}}));
  await reco.getByRole('tab',{name:'Decks'}).click();
  const tiles = reco.locator('.detail-decks .deck-tile.library-tile');
  const tile = tiles.first();
  await expect(tile).toContainText('Tokens');
  await expect(tiles.locator('.pips-mini')).toHaveCount(0);
  if (info.project.name === 'desktop') {
    const slider = reco.locator('.card-size-slider input');
    const measure = async value => {
      await slider.fill(value);
      const a = await tile.boundingBox(), b = await tiles.nth(1).boundingBox();
      expect(b.x - a.x - a.width).toBeCloseTo(16, 0);
      return a.width;
    };
    const small = await measure('70');
    expect(await measure('120')).toBeGreaterThan(small);
    await slider.fill('100');
  }
  await expect(tile.locator('.library-tile-art')).toBeVisible();
  await expect(tile.locator('.library-tile-art')).toHaveAttribute('src','/icon-192.png?cover=fixture0');
  await expect(tile.locator('.library-tile-format')).toContainText('Commander');
  await page.screenshot({path:'var/previews/inspiration-box-'+info.project.name+'.png'});
  await tile.click();
  const shared=page.locator('#sharedDeck');
  await expect(shared).toBeVisible();
  await expect(shared.locator('.shared-deck-status')).toBeEmpty();
  await expect(shared.locator('#sharedCommandZone')).toBeVisible();
  await expect(shared.locator('#sharedDeckGroups')).toContainText('×2');
  expect(previews).toBe(1);
  expect(await page.evaluate(()=>state.decksIndex.length)).toBe(0);
  await shared.getByRole('button',{name:'Shared deck actions'}).click();
  await page.getByRole('dialog',{name:'Shared deck actions'}).getByRole('button',{name:'Import deck'}).click();
  const save=page.getByRole('dialog',{name:'Add to collection',exact:true});
  await expect(save.getByRole('checkbox',{name:'Use proxies'})).toBeChecked();
  await save.getByRole('button',{name:'Add to collection',exact:true}).click();
  await expect(save).toHaveCount(0);
  expect(await page.evaluate(()=>playingDeckCards(state.decksIndex[0]).map(c=>[c.name,c.proxy]))).toEqual([
    ['Fade Commander',true],['Detail fixture 0',true],['Detail fixture 0',true]
  ]);
  await shared.locator('#sharedDeckBack').click();
  await expect(shared).toHaveCount(0);
  await expect(reco.getByRole('tab',{name:'Decks'})).toHaveAttribute('aria-selected','true');
  await reco.getByRole('tab',{name:'Recommended'}).click();
  const filter=reco.locator('.detail-filter');
  if(info.project.name==='desktop')await expect(filter).toHaveCSS('color', filterInk);
  await filter.click();
  const drawer=page.locator('.detail-filter-panel');
  await expect(drawer).toBeVisible();
  const bounds=await drawer.boundingBox();
  expect(bounds.x+bounds.width).toBeCloseTo(page.viewportSize().width,0);
  await page.screenshot({path:'var/previews/drawer-'+info.project.name+'.png'});
  await drawer.locator('[data-cs=detail-theme]').click();
  await expect(drawer.locator('.cs-typeahead input')).toBeFocused();
  await page.keyboard.type('no such theme');
  await expect(drawer.locator('.cs-noresults')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer.locator('.cs-typeahead')).toHaveCount(0);
  const row=drawer.locator('.bs-row').filter({has:page.locator('[data-cs=detail-bracket]')}).last();
  const rowHeight=(await row.boundingBox()).height;
  await drawer.locator('[data-cs=detail-bracket]').click();
  await expect(drawer.locator('.cselect-panel')).toHaveCSS('position','absolute');
  expect((await row.boundingBox()).height).toBe(rowHeight);
  await drawer.locator('[data-csopt=detail-bracket][data-val="3"]').click();
  await expect(drawer.locator('[data-cs=detail-bracket]')).toContainText('Upgraded');
  await drawer.locator('[data-mode=out]').click();
  await drawer.getByRole('button',{name:'Reset search filters'}).click();
  await expect(drawer.locator('[data-cs=detail-bracket]')).toContainText('Any bracket');
  await drawer.getByRole('button',{name:'Back to inspiration'}).click();
  await expect(drawer).toHaveCount(0);
  const original=await reco.boundingBox(), beforeTile=await firstRow.first().boundingBox();
  // An untrusted click bypasses the desktop mouse-preview shortcut and opens the full sheet.
  await reco.locator('.sr-tile.selectable').first().dispatchEvent('click');
  const sheet=page.locator('#cardSheetOverlay'), details=sheet.locator('main.card-detail');
  await expect(sheet).toBeVisible();
  await expect.poll(()=>reco.boundingBox()).toEqual(original);
  if(info.project.name==='desktop'){
    await expect.poll(()=>firstRow.first().boundingBox()).toEqual(beforeTile);
    await expect(sheet).toHaveCSS('backdrop-filter',/blur/);
  }
  await expect(page.locator('#ciImg')).toBeVisible();
  await expect.poll(()=>details.evaluate(el=>el.scrollTop)).toBe(0);
  const image=await page.locator('#ciImg').boundingBox();
  if(info.project.name==='desktop'){
    const title=await sheet.locator('.card-details-panel-heading').boundingBox();
    expect(image.y).toBeGreaterThanOrEqual(title.y+title.height);
    expect(image.y).toBeLessThan(title.y+title.height+50);
  }
  const oracle=await details.locator('.detail-sec:has(#sheetOracle)').boundingBox();
  const legality=await details.locator('.detail-sec').filter({hasText:'Legality'}).boundingBox();
  const rulings=await details.locator('.detail-sec:has(#csRulings)').boundingBox();
  expect(oracle.y+oracle.height).toBeLessThanOrEqual(legality.y);
  expect(legality.y+legality.height).toBeLessThanOrEqual(rulings.y);
  if(info.project.name==='mobile'){
    const actions=await details.getByRole('region',{name:'Card overview'}).boundingBox();
    expect(actions.y).toBeGreaterThanOrEqual(image.y+image.height);
    expect(actions.y+actions.height).toBeLessThanOrEqual(oracle.y);
  }
  // Late-loaded rules must not pull the reader down to the bottom of the sheet.
  await page.locator('#csRulings').evaluate(el=>el.innerHTML=Array.from({length:20},()=>'<p>Delayed ruling fixture.</p>').join(''));
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  expect(await details.evaluate(el=>el.scrollTop)).toBe(0);
  await page.screenshot({path:`var/previews/card-details-top-${info.project.name}.png`});
  await details.evaluate(el=>el.scrollTop=el.scrollHeight);
  expect(await details.evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
  await page.goBack();
  await expect(sheet).toHaveCount(0);
  await expect(reco).toBeVisible();
  if(info.project.name==='desktop'){
    const first=reco.locator('.sr-tile').first();
    const before=(await first.boundingBox()).width;
    await reco.locator('.card-size-slider input').press('End');
    await expect.poll(async()=>(await first.boundingBox()).width).toBeGreaterThan(before);
    await page.locator('.app [data-jump]').click();
    await expect(page.locator('.desktop-jump')).toBeVisible();
    await page.keyboard.press('Escape');
    await reco.locator('.reco-back').click();
  } else await page.goBack();
  await expect(reco).toHaveCount(0);
  await expect(page.locator('.inspiration-page')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Inspiration pins the tabs and scrolls the search bar below them', async ({page},info)=>{
  if (info.project.name === 'desktop') await page.setViewportSize({width:820,height:844});
  await page.setViewportSize({width:page.viewportSize().width,height:420});
  await page.evaluate(()=>{
    _inspFeed.data['commander|week']={win:'week',cards:Array.from({length:8},(_,i)=>({
      id:`sticky-inspiration-${i}`,name:`Sticky commander ${i}`,type_line:'Legendary Creature — Elf',
      legalities:{commander:'legal'},image_uris:{normal:'/icon-192.png'}
    }))};
  });
  await page.locator('.app-navigation').getByRole('button',{name:'Inspiration',exact:true}).click();
  await expect(page.locator('#inspFeed .if-tile')).toHaveCount(8);
  await expect(page.locator('.inspiration-page > .searchbar')).toHaveCount(0);
  const viewport=page.locator('.inspiration-page .tab-viewport');
  const bar=viewport.locator(':scope > .page-searchbar');
  await expect(bar).toBeVisible();
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await viewport.evaluate(el=>el.scrollTop=0);
  const tabs = page.locator('.inspiration-tabs');
  const initialTabs = await tabs.boundingBox();
  const initial=await bar.boundingBox(), bounds=await viewport.boundingBox();
  expect(initial.x-bounds.x).toBeCloseTo(bounds.x+bounds.width-initial.x-initial.width,1);
  expect(initial.y).toBeGreaterThan(initialTabs.y + initialTabs.height);
  const gutter = await viewport.evaluate(el=>parseFloat(getComputedStyle(el).paddingLeft));
  expect(initial.width).toBeCloseTo(bounds.width - 2 * gutter, 0);
  await viewport.evaluate(el=>el.scrollTop=500);
  expect(await viewport.evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
  expect((await bar.boundingBox()).y).toBeLessThan(initial.y);
  expect(await tabs.boundingBox()).toEqual(initialTabs);
  await viewport.evaluate(el=>el.scrollTop=0);
  await page.locator('#bsChev').click();
  await expect(page.getByRole('dialog',{name:'Inspiration filters'})).toBeVisible();
  await page.locator('#advancedSearchClose').click();
  await expect(page.locator('#advancedSearchScreen')).toHaveCount(0);
  await mkdir('var/previews',{recursive:true});
  await page.screenshot({path:`var/previews/inspiration-integrated-sticky-${info.project.name}.png`});
});

test('Search and Spoilers scroll only between the title and tab bars', async ({ page }, info) => {
  await page.route('**/api/scryfall/sets*', route=>route.fulfill({json:{object:'list',has_more:false,
    data:[{code:'tst',name:'Scroll fixture',set_type:'expansion',digital:false,released_at:'2099-01-01'}]}}));
  await page.locator('.app > .app-navigation').getByRole('button',{name:'Search',exact:true}).click();
  await page.evaluate(()=>{
    const cards = Array.from({length:60},(_,i)=>({id:`scroll-${i}`,name:`Scroll fixture ${i}`,type_line:'Artifact',
      layout:'normal',colors:[],color_identity:[],rarity:'common',set:'tst',collector_number:String(i+1),prices:{},
      legalities:{commander:'legal'},image_uris:{normal:'/icon-192.png',small:'/icon-192.png'}}));
    state.searchResults = cards; state.searchRan = true; render();
    state.allSetsRaw = [{code:'tst',name:'Scroll fixture',set_type:'expansion',digital:false,released_at:'2099-01-01'}];
    autoSets.previewMeta = {}; autoSets.previewSeen = {};
    state._spoilerAutoFresh = Date.now(); state._spSetsLoading = false;
    state._spoilerCache = {tst:{t:Date.now(),cards}};
  });
  for(const screen of ['search','spoilers']){
    if(screen==='spoilers') await (info.project.name==='desktop' ? railLink(page,'spoilers') : page.locator('#spoilersBtn')).click();
    const viewport = page.locator('.app .tab-viewport[data-screen]');
    const header = await page.locator('.app-header').boundingBox();
    const nav = await page.locator('.app > .app-navigation').boundingBox();
    const bounds = await viewport.boundingBox();
    expect(bounds.y).toBeCloseTo(0,0);
    expect(Math.abs(bounds.y + bounds.height - (nav.width < page.viewportSize().width ? page.viewportSize().height : nav.y))).toBeLessThan(1);
    await expect(viewport).toHaveCSS('overflow-y','auto');
    await expect.poll(()=>viewport.evaluate(el=>el.scrollHeight - el.clientHeight)).toBeGreaterThan(0);
    await page.mouse.move(bounds.x + bounds.width/2, bounds.y + bounds.height/2);
    await page.mouse.wheel(0,600);
    await expect.poll(()=>viewport.evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
    expect(await page.evaluate(()=>window.scrollY)).toBe(0);
    expect(await page.locator('.app-header').boundingBox()).toEqual(header);
    expect(await page.locator('.app > .app-navigation').boundingBox()).toEqual(nav);
    expect(await viewport.boundingBox()).toEqual(bounds);
    const before = await viewport.evaluate(el=>el.scrollTop);
    await page.locator(screen==='search'?'#qChev':'#spAdvToggle').click();
    const dialog = page.locator('#advancedSearchScreen');
    await expect(dialog).toBeVisible();
    if(info.project.name==='desktop'){
      await expect(dialog).toHaveClass(/desktop-tool-panel/);
    }else{
      await expect.poll(async()=>Math.round((await dialog.boundingBox()).x)).toBe(0);
      await expect.poll(()=>dialog.boundingBox()).toEqual({x:0,y:0,...page.viewportSize()});
    }
    await page.locator('#advancedSearchClose').click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(()=>viewport.evaluate(el=>Math.round(el.scrollTop))).toBe(Math.round(before));
    await page.screenshot({path:`var/previews/${screen}-scroll-${info.project.name}.png`});
  }
});

test('search suggestions open below the field and fit a reduced viewport', async ({ page }, info) => {
  await page.locator('.app > .app-navigation').getByRole('button', {name:'Search',exact:true}).click();
  await page.evaluate(async()=>{
    await bulkIndexReady();
    _bulkIdx = {cards:['Lightning Bolt', ...Array.from({length:30},(_,i)=>`Lightning Test Card ${i}`)].map((n,i)=>({n,id:`fixture-${i}`,tl:'Instant',ly:'normal',lg:'legal'}))};
  });
  await page.locator('#searchName').fill('Lightning');
  const suggestions = page.locator('#nameSuggest');
  await expect(suggestions).toBeVisible();
  await expect(suggestions.locator('button').first()).toHaveText('Lightning Bolt');
  const assertFits = async()=>{
    await expect.poll(()=>page.evaluate(()=>{
      const list = document.getElementById('nameSuggest').getBoundingClientRect();
      const nav = document.querySelector('.app > .app-navigation').getBoundingClientRect();
      return list.bottom - (nav.width < innerWidth ? innerHeight : nav.top);
    })).toBeLessThanOrEqual(0);
    const field = await page.locator('#searchName').boundingBox();
    const list = await suggestions.boundingBox();
    const nav = await page.locator('.app > .app-navigation').boundingBox();
    expect(list.y).toBeGreaterThanOrEqual(field.y + field.height);
    expect(list.x).toBeCloseTo(field.x, 0);
    expect(list.y + list.height).toBeLessThanOrEqual(nav.width < page.viewportSize().width ? page.viewportSize().height : nav.y);
    const first = await suggestions.locator('button').first().boundingBox();
    const second = await suggestions.locator('button').nth(1).boundingBox();
    expect(first.y).toBeLessThan(second.y);
  };
  await assertFits();
  await page.setViewportSize({width:page.viewportSize().width,height:380});
  await assertFits();
  await page.screenshot({path:`var/previews/search-suggestions-${info.project.name}.png`});
  await suggestions.getByRole('button',{name:'Lightning Bolt',exact:true}).click();
  await expect(page.locator('#searchName')).toHaveValue('Lightning Bolt');
  await expect(suggestions).toHaveCount(0);
});

test('Spoilers opens from the sidebar or mobile Search header', async ({ page }, info) => {
  const nav = page.locator('.app > .app-navigation');
  await nav.getByRole('button',{name:'Search',exact:true}).click();
  const desktop=info.project.name==='desktop';
  const spoilers = desktop ? railLink(page,'spoilers') : page.locator('#spoilersBtn');
  await expect(spoilers.locator('svg[stroke="currentColor"]')).toBeVisible();
  await expect(page.locator('.searchbar #spoilersBtn')).toHaveCount(0);
  if (desktop) await expect(page.locator('#spoilersBtn')).toHaveCount(0);
  else {
    await expect(spoilers).toHaveCSS('border-top-width','0px');
    await expect(spoilers).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    const title = await page.locator('#brandTitle').boundingBox();
    expect((await spoilers.boundingBox()).x).toBeGreaterThanOrEqual(title.x + title.width);
  }
  await page.evaluate(()=>{state.searchSel=new Map([['fixture',{}]]);updateSearchSelFab();});
  await expect(spoilers).toBeVisible();
  await spoilers.click();
  await expect(page.locator('#brandTitle')).toHaveText('SPOILERS');
  await expect(page.locator('#spoilersBtn')).toHaveCount(0);
});

test('Spoilers show preview set icons beneath the advanced filter controls', async ({ page }, info) => {
  const errors = [];
  page.on('pageerror', error=>errors.push(error.message));
  await page.route('**/api/scryfall/sets*', route=>route.fulfill({json:{object:'list',has_more:false,
    data:[{code:'tst',name:'Preview fixture',set_type:'expansion',digital:false,released_at:'2099-01-01'}]}}));
  await page.locator('.app > .app-navigation').getByRole('button',{name:'Search',exact:true}).click();
  const searchIcon = await page.locator('#qChev svg').evaluate(el=>el.outerHTML);
  await page.evaluate(()=>{
    autoSets.previewMeta = {}; autoSets.previewSeen = {};
    state.allSetsRaw = [{code:'tst',name:'Preview fixture',set_type:'expansion',digital:false,released_at:'2099-01-01'}];
    state._spoilerAutoFresh = Date.now();
    state._spSetsLoading = false;
    state._spoilerCache = {tst:{t:Date.now(),cards:[
      {id:'fixture-dragon',name:'Preview Dragon',type_line:'Creature — Dragon',colors:['R'],color_identity:['R'],rarity:'rare',set:'tst',layout:'normal',collector_number:'1'},
      {id:'fixture-artifact',name:'Preview Artifact',type_line:'Artifact',colors:[],color_identity:[],rarity:'common',set:'tst',layout:'normal',collector_number:'2'}
    ]}};
  });
  await (info.project.name==='desktop' ? railLink(page,'spoilers') : page.locator('#spoilersBtn')).click();
  await expect(page.locator('#spBody .sc-tile')).toHaveCount(2);
  await expect(page.locator('#spMainPage [data-spjump]')).toHaveCount(0);
  await expect(page.locator('#spFq, #spMainPage .searchbar')).toHaveCount(0);
  const filters=page.getByRole('button',{name:'Advanced spoiler filters'});
  if(info.project.name==='desktop'){
    await expect(page.locator('.app-header .page-order .deck-order')).toHaveCount(2);
    await page.locator('#spSort').click();
    await page.locator('#tileMenuPop button').filter({hasText:'Name ↑'}).click();
    await expect(page.locator('#spBody .sc-tile').first()).toHaveAttribute('data-spn','Preview Artifact');
    await page.locator('#spGroup').click();
    await page.locator('#tileMenuPop button').filter({hasText:'Color'}).click();
    await expect(page.locator('#spSort')).toHaveAccessibleName('Sort spoilers: Name · Asc');
    await expect(page.locator('#spGroup')).toHaveAccessibleName('Group spoilers: Group · Color');
    await expect(page.locator('#spBody .sp-group')).toHaveCount(2);
    await page.locator('#spGroup').click();
    await page.locator('#tileMenuPop button').filter({hasText:'Default grouping'}).click();
  } else {
    await expect(page.locator('#spSort, #spGroup')).toHaveCount(0);
  }
  await expect(filters).toBeVisible();
  expect(await filters.locator('svg').evaluate(el=>el.outerHTML)).toBe(searchIcon);
  await expect(filters).toHaveCSS('border-top-width','0px');
  await expect(page.locator('#spMainPage > #spAdvToggle, #spMainPage > #spAdvBox')).toHaveCount(0);
  await filters.click();
  const dialog = page.getByRole('dialog',{name:'Spoiler filters',exact:true});
  await expect(dialog).toBeVisible();
  await expect(filters).toHaveAttribute('aria-expanded','true');
  if(info.project.name==='desktop'){
    await expect(dialog).toHaveClass(/desktop-tool-panel/);
  }else{
    await expect.poll(async()=>Math.round((await dialog.boundingBox()).x)).toBe(0);
    await expect.poll(()=>dialog.boundingBox()).toEqual({x:0,y:0,...page.viewportSize()});
  }
  expect(await page.evaluate(()=>getComputedStyle(document.querySelector('#advancedSearchScreen')).position)).toBe('fixed');
  await expect(dialog.locator('#spFq, input[placeholder="Card name…"]')).toHaveCount(0);
  if(info.project.name==='desktop')await expect(dialog.locator('#spAdvBox .adv-row').first()).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  const row = dialog.locator('.adv-row:has([data-cs="spCM"])');
  const rowHeight = await row.evaluate(el=>el.offsetHeight);
  await dialog.locator('[data-cs="spCM"]').click();
  await expect(dialog.locator('.cselect-panel')).toHaveCSS('position','absolute');
  expect(await row.evaluate(el=>el.offsetHeight)).toBe(rowHeight);
  await dialog.locator('[data-csopt="spCM"][data-val="all"]').click();
  await page.locator('#spTypeText').fill('Dragon');
  await page.locator('label.ccheck').filter({has:page.locator('[data-spcolor="R"]')}).click();
  await page.locator('label.rcheck').filter({has:page.locator('[data-sprarity="rare"]')}).click();
  const sets = dialog.getByRole('group',{name:'Sets',exact:true});
  const set = sets.getByRole('button',{name:'Preview fixture',exact:true});
  await expect(set).toHaveAttribute('aria-pressed','false');
  const rarity = dialog.locator('.rarity-row');
  expect((await sets.boundingBox()).y).toBeGreaterThan((await rarity.boundingBox()).y);
  await set.click();
  await expect(set).toHaveAttribute('aria-pressed','true');
  await expect(set).toBeFocused();
  await set.click();
  await expect(set).toHaveAttribute('aria-pressed','false');
  await set.click();
  await expect(page.locator('#spTypeText')).toHaveValue('Dragon');
  await expect(page.locator('[data-spcolor="R"]')).toBeChecked();
  await page.screenshot({path:`var/previews/spoiler-filters-${info.project.name}.png`});
  await page.goBack();
  await expect(dialog).toHaveCount(0);
  await expect(filters).toBeFocused();
  await expect(page.locator('#spBody .sc-tile')).toHaveCount(1);
  await expect(page.locator('#spBody .chip-label')).toContainText('Preview fixture');
  await filters.click();
  await expect(page.locator('#spFq')).toHaveCount(0);
  await page.getByRole('button',{name:'Search cards',exact:true}).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('#brandTitle')).toHaveText('SPOILERS');
  await filters.click();
  await page.locator('#advancedSearchReset').click();
  await expect(dialog).toBeVisible();
  await expect(page.locator('#spFq')).toHaveCount(0);
  await expect(page.locator('#spTypeText')).toHaveValue('');
  await expect(page.locator('[data-spcolor="R"]')).not.toBeChecked();
  await expect(set).toHaveAttribute('aria-pressed','false');
  await page.getByRole('button',{name:'Back to spoilers',exact:true}).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('#spBody .sc-tile')).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('pulling down refreshes the visible random card and its button sits below it', async ({ page }, info) => {
  await page.evaluate(async()=>{
    window.randomRefreshPulses = [];
    navigator.vibrate = pattern => { randomRefreshPulses.push(pattern); return true; };
    await bulkIndexReady();
    _bulkIdx = {cards:[{n:'Sol Ring',id:'aa-fixture',tl:'Artifact',ly:'normal',lg:'legal'}, {n:'Arcane Signet',id:'bb-fixture',tl:'Artifact',ly:'normal',lg:'legal'}]};
    state.cotd = {card:bulkToCardish(_bulkIdx.cards[0])};
  });
  await page.locator('.app > .app-navigation').getByRole('button',{name:'Search',exact:true}).click();
  const card = page.locator('#cotdImg');
  await expect(card).toHaveAttribute('alt','Sol Ring');
  const image = await card.boundingBox(), button = await page.locator('#cotdReroll').boundingBox();
  expect(button.y).toBeGreaterThanOrEqual(image.y + image.height);
  const touchSession = info.project.name === 'mobile' ? await page.context().newCDPSession(page) : null;
  const pull = async(dx,dy,cancel=false)=>{
    if(touchSession){
      await touchSession.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:150,y:200}]});
      await touchSession.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:150+dx,y:200+dy}]});
      await touchSession.send('Input.dispatchTouchEvent',{type:cancel?'touchCancel':'touchEnd',touchPoints:[]});
      return;
    }
    return page.evaluate(({dx,dy,cancel})=>{
    const target = document.getElementById('cotdImg');
    const fire = (type,x,y)=>{
      const touch = new Touch({identifier:1,target,clientX:x,clientY:y});
      target.dispatchEvent(new TouchEvent(type,{bubbles:true,cancelable:true,
        touches:type==='touchend'||type==='touchcancel'?[]:[touch],changedTouches:[touch]}));
    };
    fire('touchstart',150,200);fire('touchmove',150+dx,200+dy);
    fire(cancel?'touchcancel':'touchend',150+dx,200+dy);
    },{dx,dy,cancel});
  };
  await pull(0,30);
  await expect(card).toHaveAttribute('alt','Sol Ring');
  await pull(100,10);
  await expect(card).toHaveAttribute('alt','Sol Ring');
  await pull(0,100,true);
  await expect(card).toHaveAttribute('alt','Sol Ring');
  expect(await page.evaluate(() => randomRefreshPulses)).toEqual([]);
  const search = page.locator('#searchName');
  await search.focus();
  await expect(search).toBeFocused();
  await pull(0,100);
  await expect(card).toHaveAttribute('alt','Arcane Signet');
  await expect(search).not.toBeFocused();
  expect(await page.evaluate(() => randomRefreshPulses)).toEqual([70]);
  await page.locator('#cotdReroll').click();
  await expect(card).toHaveAttribute('alt','Sol Ring');
  await page.evaluate(()=>{state.searchRan=true;setCotdVisible(false);});
  await pull(0,100);
  expect(await page.evaluate(()=>state.cotd.card.name)).toBe('Sol Ring');
  expect(await page.evaluate(() => randomRefreshPulses)).toEqual([70]);
});

test('desktop scrolling down rerolls a visible random card in a narrow window without stretching', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'This checks mouse-wheel input.');
  await page.setViewportSize({ width: 850, height: 900 });
  await page.evaluate(async () => {
    await bulkIndexReady();
    _bulkIdx = { cards: [
      { n: 'Sol Ring', id: 'aa-fixture', tl: 'Artifact', ly: 'normal', lg: 'legal' },
      { n: 'Arcane Signet', id: 'bb-fixture', tl: 'Artifact', ly: 'normal', lg: 'legal' },
    ] };
    state.cotd = { card: bulkToCardish(_bulkIdx.cards[0]) };
    window.randomWheelRolls = 0;
    const fetchCard = fetchRandomCotd;
    fetchRandomCotd = (...args) => {
      randomWheelRolls++;
      return fetchCard(...args);
    };
  });
  await page.locator('.app > .app-navigation').getByRole('button', { name: 'Search', exact: true }).click();
  const card = page.locator('#cotdImg');
  await expect(card).toHaveAttribute('alt', 'Sol Ring');
  await card.hover();
  await page.mouse.wheel(0, -100);
  await page.mouse.wheel(100, 0);
  expect(await page.evaluate(() => randomWheelRolls)).toBe(0);
  const stretching = () => page.evaluate(() => document.getAnimations().some(a => a.id === 'scroll-edge-stretch'));
  await expect.poll(stretching).toBe(false);
  await page.evaluate(() => {
    const box = document.getElementById('cotdBox');
    const observer = new MutationObserver(() => {
      const card = box.querySelector('#cotdImg');
      if (card?.alt !== 'Arcane Signet') return;
      observer.disconnect();
      card.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 40 }));
    });
    observer.observe(box, { childList: true });
  });
  await page.mouse.wheel(0, 100);
  await expect(card).toHaveAttribute('alt', 'Arcane Signet');
  expect(await page.evaluate(() => randomWheelRolls)).toBe(1);
  expect(await stretching()).toBe(false);
  await page.evaluate(() => {
    state.searchRan = true;
    render();
  });
  await expect(card).toBeHidden();
  await page.locator('.search-content').hover();
  await page.mouse.wheel(0, 100);
  expect(await page.evaluate(() => randomWheelRolls)).toBe(1);
});

test('Packages has no settings, search, card action, or inspiration entry and is excluded from sync', async ({ page }) => {
  expect(await page.evaluate(()=>({editor:typeof openPackagesEditor, all:typeof pkgAll, synced:SYNC_KEYS.has('packages')}))).toEqual({editor:'undefined',all:'undefined',synced:false});
  const legacySync = await page.evaluate(async()=>{
    const previousState = state._syncSt, previousMeta = state._syncMeta;
    try{
      state._syncSt = {code:'TEST',sent:{}};
      state._syncMeta = {packages:{t:1}};
      localStorage.setItem('admiral_app:packages','legacy data');
      const pending = syncPending();
      await syncApply({packages:{t:2,v:'remote data'}});
      return {pending, stored:localStorage.getItem('admiral_app:packages')};
    }finally{state._syncSt=previousState;state._syncMeta=previousMeta;}
  });
  expect(legacySync).toEqual({pending:{},stored:'legacy data'});
  await openTool(page, 'settings');
  await expect(page.getByText(/packages|pakketten/i)).toHaveCount(0);
  await expect(page.locator('#pkgRow')).toHaveCount(0);
  await page.evaluate(() => {
    createNewDeck('No packages fixture', 'commander');
    getDeck(state.activeDeckId).admiral = {
      name: 'Fixture Commander',
      type_line: 'Legendary Creature — Human',
      color_identity: [],
      oracle_text: '',
    };
    render();
  });
  if (await page.evaluate(() => cardPanelEnabled())) {
    await page.locator('.deck-banner-tools #mInspiration').click();
  } else await page.getByRole('tab', { name: 'Inspiration', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Deck inspiration' })).toBeVisible();
  await expect(page.locator('#inspPackages')).toHaveCount(0);
  await page.evaluate(()=>openDeckPickPopup({name:'Sol Ring',type_line:'Artifact',color_identity:[]}, 'main'));
  await expect(page.locator('#deckPickScrim')).toBeVisible();
  await expect(page.locator('[data-topkg]')).toHaveCount(0);
});

test('idle startup skips unpublished files and speculative set searches', async ({ page }) => {
  const requests = [];
  await page.route('**/runtime-config.js', route => route.fulfill({ contentType: 'text/javascript',
    body: 'window.DECKHAND_CONFIG = {selfHosted:true,scryfallBase:"/api/scryfall",dataFiles:["bulk-meta.json","oracle-slim.jsonl.gz","rulings-slim.jsonl.gz"]};' }));
  page.on('request', request => requests.push(new URL(request.url())));
  await page.reload();
  await page.evaluate(async () => { await checkForNewSets(); await bulkSyncCheck(true); await dailyPricesCheck(); });
  await page.waitForTimeout(6500); // Includes the legacy six-second art prewarm timer.
  expect(requests.filter(url => /prices-meta|tags-slim|combos-slim|scryfall\/cards\/random/.test(url.pathname)
    || (url.pathname.endsWith('/cards/search') && /set:|is:universesbeyond/.test(url.searchParams.get('q') || '')))).toEqual([]);
});

test('deck controls stay above the deck list', async ({ page }) => {
  await page.evaluate(() => createNewDeck('Layout fixture', 'commander'));
  await expect(page.locator('#brandTitle')).toHaveText('Layout fixture');
  if (await page.evaluate(()=>cardPanelEnabled())) {
    await expect(page.locator('.app-header #deckMeterRow')).toBeVisible();
    await expect(page.locator('.builder-tabs')).toHaveCount(0);
    return;
  }
  await expect(page.locator('.page-content > .deck-inline-search')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  const header = await page.locator('.app-header').boundingBox();
  const controls = await page.locator('.deck-controls').boundingBox();
  expect(controls.y).toBeGreaterThanOrEqual(header.y + header.height);
  expect(controls.y).toBeLessThan(header.y + header.height + 30);
});

test('offline search finds restored paper cards and prefers a playable namesake', async ({ page }) => {
  const cards = [
    { n: 'Drowned', id: 'front', ly: 'front_card', tl: 'Card', st: 'fj25', lg: 'not_legal' },
    { n: 'Spawning Pit', id: 'pit', tl: 'Artifact', st: 'j22', lg: 'legal' },
    { n: 'Drowned', id: 'creature', tl: 'Creature', st: 'drk', lg: 'legal' },
    { n: 'Saw in Half', id: 'saw', tl: 'Instant', st: 'blc', lg: 'legal' },
  ];
  await page.route('**/bulk-meta.json', route => route.fulfill({
    json: { built: new Date().toISOString(), oracle: { count: cards.length }, rulings: { cards: 0 } },
  }));
  await page.route('**/oracle-slim.jsonl.gz', route => route.fulfill({
    body: gzipSync(cards.map(c => JSON.stringify(c)).join('\n') + '\n'),
  }));
  await page.route('**/rulings-slim.jsonl.gz', route => route.fulfill({ body: gzipSync('') }));
  const found = await page.evaluate(async () => {
    await bulkSyncCheck();
    await bulkIndexReady();
    return [(await bulkCardByName('Drowned'))?.id, allCardNamesFor('Spawning').includes('Spawning Pit')];
  });
  expect(found).toEqual(['creature', true]);
  await page.evaluate(() => switchPage('search'));
  for (const name of ['Spawning Pit', 'Drowned', 'Saw in Half']) {
    await page.locator('#searchName').fill(name);
    await page.locator('#searchName').press('Enter');
    await expect(page.locator('#searchResultsBox .sr-tile img[alt="' + name + '"]')).toBeVisible();
  }
});

test('PWA metadata is explicit and rejected service-worker updates are handled', async ({ page }) => {
  const errors=[];
  page.on('pageerror', error=>errors.push(error.message));
  const manifest=await (await page.request.get('/manifest.json')).json();
  expect(manifest.share_target.enctype).toBe('application/x-www-form-urlencoded');
  await expect(page.locator('meta[name="mobile-web-app-capable"]')).toHaveAttribute('content','yes');
  expect(await page.evaluate(async()=>{
    const failed=await updateServiceWorker({update:()=>Promise.reject(new Error('Server stopped'))});
    const updated=await updateServiceWorker({update:()=>Promise.resolve()});
    return {failed,updated};
  })).toEqual({failed:false,updated:true});
  await page.evaluate(()=>new Promise(resolve=>setTimeout(resolve,0)));
  expect(errors).toEqual([]);
});

test('life screen keeps the current orientation and releases both locks on exit', async ({page})=>{
  await page.evaluate(()=>{
    window.locks=[];
    Object.defineProperty(navigator,'wakeLock',{configurable:true,value:{async request(type){
      locks.push(type);
      return {addEventListener(){},release(){locks.push('released')}};
    }}});
    Object.defineProperty(screen,'orientation',{configurable:true,value:{
      type:'landscape-secondary', async lock(type){locks.push(type)},unlock(){locks.push('unlocked')}
    }});
    Object.assign(state.life,{count:2,layout:'2f',setupDone:true});
    openLifeOverlay();
  });
  await expect(page.locator('#lifeOverlay')).toBeVisible();
  expect(await page.evaluate(()=>window.locks)).toEqual(['screen','landscape-secondary']);
  await page.evaluate(()=>closeTopOverlay());
  await expect(page.locator('#lifeOverlay')).toHaveCount(0);
  expect(await page.evaluate(()=>window.locks)).toEqual(['screen','landscape-secondary','released','unlocked']);
});

test('menu offers only the Android download and suppresses web installation', async ({page})=>{
  expect(await page.evaluate(()=>!window.dispatchEvent(new Event('beforeinstallprompt',{cancelable:true})))).toBe(true);
  await openPreferencesEntry(page);
  await expect(page.locator('#menuInstallApp')).toHaveCount(0);
  const download=page.getByRole('link',{name:/Download for Android/});
  await expect(download).toHaveAttribute('href','/android/Deckhand.apk');
  await expect(download.locator('.apk-recommended')).toHaveText('Recommended');
  await expect(page.locator('main.hub-page .hub-card').first()).toHaveAttribute('download','Deckhand.apk');
  const box=await download.boundingBox();
  const next=await page.locator('main.hub-page .menu-tools .hub-card').first().boundingBox();
  expect(next.y-box.y-box.height).toBeGreaterThan(12);
});

test('menu on iOS stays in the browser', async ({page})=>{
  await page.evaluate(()=>Object.defineProperty(navigator,'userAgent',{value:'iPhone Safari',configurable:true}));
  await openPreferencesEntry(page);
  await expect(page.locator('#appFootNote')).toBeVisible();
  await expect(page.locator('#menuInstallApp,a[download$=".apk"]')).toHaveCount(0);
});

test('a stopped local server pauses API calls and recovers through the health endpoint', async ({ page }) => {
  const errors=[];
  page.on('pageerror', error=>errors.push(error.message));
  await page.evaluate(()=>resolveLegalSets());
  await page.clock.install();
  let requests=0,probes=0,serverStopped=true;
  await page.route('**/api/scryfall/cards/autocomplete*',route=>{requests++;return route.abort('connectionrefused');});
  await page.route('**/api/health',route=>{probes++;return serverStopped?route.abort('connectionrefused'):route.fulfill({json:{ok:true,storage:'sqlite'}});});
  const statuses=await page.evaluate(async()=>{
    const responses=await Promise.all([
      sfFetch(SF_BASE+'/cards/autocomplete?q=offline-first'),
      sfFetch(SF_BASE+'/cards/autocomplete?q=offline-queued')
    ]);
    responses.push(await sfFetch(SF_BASE+'/cards/autocomplete?q=offline-later'));
    return responses.map(r=>r.status);
  });
  expect(statuses).toEqual([503,503,503]);
  expect(requests).toBe(1);
  await expect(page.locator('.cap-tools #netChip')).toContainText('Server offline');
  await page.evaluate(async()=>{
    state.setsResolved=false;
    state.allSetsRaw=[{code:'keep',name:'Saved set'}];
    await resolveLegalSets(true);
  });
  expect(await page.evaluate(()=>state.allSetsRaw)).toEqual([{code:'keep',name:'Saved set'}]);
  expect(await page.evaluate(()=>state.setsResolved)).toBe(false);
  serverStopped=false;
  await page.clock.fastForward(12001);
  await expect.poll(()=>probes).toBeGreaterThan(0);
  await expect(page.locator('#netChip')).toHaveCount(0);
  await expect.poll(()=>page.evaluate(()=>state.setsResolved)).toBe(true);
  expect(errors).toEqual([]);
});

test('the browser does not retry or drain more network jobs after a Scryfall rate limit', async ({ page }) => {
  let requests = 0;
  await page.route('**/api/scryfall/cards/autocomplete*', route => {
    requests++;
    return route.fulfill({ status: 429, headers: { 'retry-after': '120' }, json: { code: 'rate_limited' } });
  });
  const results = await page.evaluate(async () => {
    const a = sfFetch(SF_BASE + '/cards/autocomplete?q=first');
    const b = sfFetch(SF_BASE + '/cards/autocomplete?q=second');
    const statuses = await Promise.all([a, b]).then(items => items.map(x => x.status));
    statuses.push((await sfFetch(SF_BASE + '/cards/autocomplete?q=third')).status);
    return statuses;
  });
  expect(results).toEqual([429, 429, 429]);
  expect(requests).toBe(1);
});

test.describe('installed PWA',()=>{
  test.use({serviceWorkers:'allow'});
  test('the real service worker opens the cached shell offline without unhandled updates', async ({page,context})=>{
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.evaluate(()=>navigator.serviceWorker.ready);
    await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
    expect(await page.evaluate(async()=>{
      const cache=await caches.match(location.origin+'/index.html');
      return !!cache;
    })).toBe(true);
    await context.setOffline(true);
    await page.reload({waitUntil:'domcontentloaded'});
    await expect(page.locator('.app > .app-navigation')).toBeVisible();
    expect(await page.evaluate(async()=>updateServiceWorker(await navigator.serviceWorker.ready))).toBe(false);
    await context.setOffline(false);
    await page.reload();
    await expect(page.locator('.app > .app-navigation')).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test('desktop sidebar tools and page search follow the active page', async ({page},info) => {
  test.skip(info.project.name !== 'desktop');
  const rail = page.locator('.app > nav');
  await expect(rail.locator('.rail-tools [data-rail-page="life"]')).toBeVisible();
  await expect(rail.locator('.rail-library [data-rail-page="spoilers"]')).toBeVisible();
  expect((await rail.locator('[data-jump]').boundingBox()).y).toBeLessThan((await railLink(page,'home').boundingBox()).y);
  for(const [screen,id] of [['decks','deckFilter'],['collection','colSearchQ'],['search','searchName'],['browse','bsName'],['decklist','deckQuickSearch']]){
    await page.evaluate(screen=>{
      if(screen==='decklist') createNewDeck('Header fixture','modern');
      else switchPage(screen,true);
    },screen);
    const input=page.locator(screen==='decklist' ? '#'+id : '.app-header #'+id);
    await expect(input).toBeVisible();
    await page.keyboard.press('Control+f');
    await expect(input).toBeFocused();
    const box=await input.boundingBox();
    expect(box.x).toBeGreaterThan(640);
    expect(box.width).toBeGreaterThan(120);
    if(screen!=='decklist') expect(box.y+box.height).toBeLessThanOrEqual(64);
    await page.screenshot({path:'var/previews/title-'+screen+'.png'});
  }
  await railLink(page,'banlists').click();
  await page.locator('.ban-format').click();
  await page.locator('#tileMenuPop button').filter({hasText:'Premodern'}).click();
  await expect(page.locator('[data-banbox="premodern"]')).toContainText('Brainstorm');
  await expect(page.locator('.ban-subtitle')).toHaveText('Premodern');
  await page.screenshot({path:'var/previews/reference-desktop.png'});
  await railLink(page,'life').click();
  await expect(page.locator('#life-panel')).toHaveAttribute('data-panel-side','left');
  await page.locator('#lifeNewGame').click();
  await expect(page.locator('#lifeSetupScreen')).toBeVisible();
});

test('Life setup locks Duel Commander to two seats and starts without overlapping screens', async ({page}) => {
  await page.locator('.app > .app-navigation').getByRole('button',{name:'Life',exact:true}).click();
  await page.locator('#lifeNewGame').click();
  const setup = page.locator('#lifeSetupScreen');
  await setup.locator('[data-setup-lay="5q"]').click();
  await setup.locator('[data-lifefmt="duel"]').click();
  await expect(setup.locator('.life-layout-section')).toBeHidden();
  await setup.locator('[data-lifefmt="paupercommander"]').click();
  await expect(setup.locator('[data-setup-lay="5q"]')).toHaveAttribute('aria-pressed','true');
  await setup.locator('[data-lifefmt="duel"]').click();
  await expect(page.locator('#lifeOverlay')).toHaveCount(0);
  expect(await page.evaluate(() => {
    document.getElementById('startGameBtn').click();
    return [!!document.getElementById('lifeSetupScreen'),state.life.layout,state.life.players.length];
  })).toEqual([false,'2f',2]);
  await expect(page.locator('#lifeGrid .life-card-v2')).toHaveCount(2);
});

test('Life setup with a previous game does not flash the old table', async ({page}) => {
  await page.evaluate(() => {
    Object.assign(state.life, {count:4,layout:'4q',setupDone:true});
    ensureLifePlayers();
    localStorage.setItem(LS_PREFIX+'lifeFmt','constructed');
  });
  await page.locator('.app > .app-navigation').getByRole('button',{name:'Life',exact:true}).click();
  await page.locator('#lifeNewGame').click();
  await expect(page.locator('#inAppConfirm')).toBeVisible();
  await expect(page.locator('#lifeOverlay')).toHaveCount(0);
  await page.locator('#iacOk').click();
  await expect(page.locator('#lifeSetupScreen')).toBeVisible();
  await expect(page.locator('.life-layout-section')).toBeHidden();
  await expect(page.locator('#lifeOverlay')).toHaveCount(0);
  await page.locator('#startGameBtn').click();
  await expect(page.locator('#lifeGrid .life-card-v2')).toHaveCount(2);
});

test('Inspiration appends EDHREC pages on scroll and keeps rising cards separate', async ({page},info)=>{
  await page.setViewportSize({width:info.project.name==='desktop'?1000:390,height:650});
  const requests=[];
  await page.route('https://json.edhrec.com/pages/**', route=>{
    const path=new URL(route.request().url()).pathname;
    const match=path.match(/^\/pages\/(commanders|top)\/week(-pastweek-1)?\.json$/);
    if (!match) return route.fallback();
    requests.push(path);
    const [,kind,next]=match;
    const cardviews=Array.from({length:next?5:72},(_,i)=>({
      name:kind+' '+(i+(next?71:0)),trend_zscore:i===1?-2:1,
    }));
    const list={cardviews,more:next?null:kind+'/week-pastweek-1.json'};
    return route.fulfill({headers:{'access-control-allow-origin':'*'},json:next?list:{container:{json_dict:{cardlists:[list]}}}});
  });
  await page.route('**/api/scryfall/cards/collection', route=>{
    const data=route.request().postDataJSON().identifiers.map(({name})=>({
      name,id:name,set:'tst',type_line:'Artifact',image_uris:{normal:'/icon-192.png'},legalities:{commander:'legal'},
    }));
    return route.fulfill({json:{data:data.reverse()}});
  });
  await page.locator('.app-navigation').getByRole('button',{name:'Inspiration',exact:true}).click();
  await expect(page.locator('#bsName')).toHaveAttribute('placeholder','Card name...');
  const viewport=page.locator('.inspiration-page .tab-viewport');
  const tiles=page.locator('#inspFeed .if-tile');
  for(const kind of ['commanders','top']){
    if(kind==='top') {
      const trending = page.getByRole('tab',{name:'Trending'});
      await expect(trending).toBeInViewport({ratio:0.99});
      await trending.click();
      await expect(trending).toHaveAttribute('aria-selected','true');
    }
    await expect(tiles.first()).toHaveAttribute('title',kind+' 0');
    await expect(tiles.nth(1)).toHaveAttribute('title',kind+(kind==='top'?' 2':' 1'));
    expect(requests).not.toContain('/pages/'+kind+'/week-pastweek-1.json');
    await expect.poll(async()=>{
      await viewport.evaluate(el=>el.scrollTop=el.scrollHeight);
      return tiles.count();
    }).toBe(kind==='top'?74:76);
    await expect(tiles.last()).toHaveAttribute('title',kind+' 75');
    expect(requests.filter(path=>path.includes(kind+'/week-pastweek'))).toHaveLength(1);
  }
  await tiles.last().click();
  await expect(page.locator('#cardRecoOverlay')).toBeVisible();
});

test('Inspiration stops automatic pagination after consecutive empty trend pages',async ({page})=>{
  let pages = 0;
  await page.route('https://json.edhrec.com/pages/top/*.json',route=>{
    pages++;
    const list={cardviews:[{name:'Not rising',trend_zscore:-1}],more:'top/week-pastweek-'+pages+'.json'};
    return route.fulfill({headers:{'access-control-allow-origin':'*'},json:pages===1?{container:{json_dict:{cardlists:[list]}}}:list});
  });
  await page.evaluate(()=>{ _inspFeed.data['commander|week']={cards:[{name:'Test',image_uris:{normal:'/icon-192.png'}}]}; });
  await page.locator('.app-navigation').getByRole('button',{name:'Inspiration',exact:true}).click();
  await page.getByRole('tab',{name:'Trending'}).click();
  await expect.poll(()=>pages).toBeGreaterThanOrEqual(3);
  await expect(page.locator('#inspFeed [data-more]')).toContainText('No more matches');
  await expect(page.locator('#inspFeed .edh-more')).toHaveCount(0);
  expect(pages).toBe(3);
});

test('Inspiration uses one result group and filters rising cards by identity',async({page},info)=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.evaluate(()=>{
    const blue={name:'Blue pick',color_identity:['U'],legalities:{commander:'legal'},image_uris:{normal:'/icon-192.png'}};
    window.rising=[blue,{...blue,name:'Red pick',color_identity:['R']}];
    _inspFeed.data['commander|week']={cards:[blue]};
  });
  const cards=await page.evaluate(()=>window.rising);
  await page.route('https://json.edhrec.com/pages/top/blue/upgraded/week.json',route=>route.fulfill({headers:{'access-control-allow-origin':'*'},json:{cardviews:[{name:'Blue pick',trend_zscore:-2}]}}));
  await page.route('https://json.edhrec.com/pages/top/*.json',route=>route.fulfill({headers:{'access-control-allow-origin':'*'},json:{cardviews:cards.map(c=>({name:c.name,trend_zscore:1}))}}));
  await page.route('**/api/scryfall/cards/collection',route=>route.fulfill({json:{data:cards}}));
  await page.locator('.app-navigation').getByRole('button',{name:'Inspiration',exact:true}).click();
  await page.getByRole('tab',{name:'Trending'}).click();
  await page.locator('#bsChev').click();
  await page.locator('[data-inspiration-color="u"] + .mana-check').click();
  await page.locator('#advancedSearchClose').click();
  await expect(page.locator('#inspFeed .if-tile')).toHaveCount(1);
  await expect(page.locator('#inspFeed .if-tile')).toHaveAttribute('title','Blue pick');
  await page.evaluate(()=>{
    const key=browseKey();
    state.browseCache[key]=Object.assign([rising[0]],{_complete:true});
    state.browseCache[colorStaplesKey(key)]={staples:[rising[1]],mana:[rising[0]]};
    state.browseCache[pairsCacheKey(key)]=[];
    state.browseCache[edhrecDeckCountsKey(key)]={};
  });
  await page.getByRole('tab',{name:'Commanders'}).click();
  await expect(page.locator('#browseResults .sr-tile img').first()).toHaveAttribute('alt','Blue pick');
  await page.locator('#bsChev').click();
  await page.locator('[data-cs=bsGroup]').click();
  await page.locator('[data-csopt=bsGroup][data-val=staples]').click();
  await page.locator('#advancedSearchClose').click();
  await expect(page.locator('#browseResults .sr-tile img').first()).toHaveAttribute('alt','Red pick');
  await expect(page.locator('#browseResults .edh-more')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Trending resolves each monocolor using its top cards page', async ({page})=>{
  const colors = {w:'white',u:'blue',b:'black',r:'red',g:'green'};
  const cards = Object.entries(colors).map(([key,name])=>({
    name, color_identity:[key.toUpperCase()], legalities:{commander:'legal'}, image_uris:{normal:'/icon-192.png'}
  }));
  await page.route('https://json.edhrec.com/pages/top/*/upgraded/week.json',route=>{
    const name=new URL(route.request().url()).pathname.split('/')[3];
    return route.fulfill({headers:{'access-control-allow-origin':'*'},json:{cardviews:[{name}]}});
  });
  await page.route('**/api/scryfall/cards/collection',route=>route.fulfill({json:{data:cards}}));
  await page.evaluate(()=>{
    _inspTab='trending';
    state.browseSel={count:'1',combo:'w'};
    switchPage('browse');
  });
  for (const [combo,name] of Object.entries(colors)){
    await page.evaluate(combo=>{
      state.browseSel.combo=combo;
      loadInspFeed();
    },combo);
    await expect(page.locator('#inspFeed .if-tile')).toHaveAttribute('title',name);
  }
});

test('Dimir trending requests the scoped month list and merges its sections',async({page},info)=>{
  const paths=[];
  await page.route('https://json.edhrec.com/pages/top/**',route=>{
    paths.push(new URL(route.request().url()).pathname);
    const cardlists=[{cardviews:[{name:'Talisman of Dominance',trend_zscore:-1}]},{cardviews:[{name:'Talisman of Dominance'},{name:'Baleful Strix'},{name:'Forbidden Alchemy'},{name:'403 Forbidden'}]}];
    return route.fulfill({headers:{'access-control-allow-origin':'*'},json:{container:{json_dict:{cardlists}}}});
  });
  await page.route('**/api/scryfall/cards/collection',route=>route.fulfill({json:{data:route.request().postDataJSON().identifiers.map(({name})=>({name,color_identity:['U','B'],legalities:{commander:'legal'},image_uris:{normal:'/icon-192.png'}}))}}));
  await page.evaluate(()=>{
    _inspFeedWin='month';
    state.browseSel={count:'2',combo:'ub',theme:'',tribe:''};
    _inspTab='trending';
    switchPage('browse');
  });
  await expect(page.locator('#inspFeed .if-tile')).toHaveCount(3);
  await expect(page.locator('#inspFeed .if-tile').last()).toHaveAttribute('title','Forbidden Alchemy');
  expect(paths).toEqual(['/pages/top/dimir/upgraded/month.json']);
  if(info.project.name==='mobile'){
    const swipe=async(x,y)=>page.locator('.inspiration-page .tab-viewport').evaluate((node,[start,end])=>{
      for(const [type,clientX] of [['touchstart',start],['touchmove',end],['touchend',end]]){
        const touch=new Touch({identifier:1,target:node,clientX,clientY:280});
        node.dispatchEvent(new TouchEvent(type,{touches:type==='touchend'?[]:[touch],changedTouches:[touch],bubbles:true}));
      }
    },[x,y]);
    await swipe(80,270);
    await expect(page.locator('#insp-commander')).toHaveAttribute('aria-selected','true');
    await swipe(270,80);
    await expect(page.locator('#insp-trending')).toHaveAttribute('aria-selected','true');
    await swipe(270,80);
    await expect(page.locator('#insp-decks')).toHaveAttribute('aria-selected','true');
    await swipe(80,270);
    await expect(page.locator('#insp-trending')).toHaveAttribute('aria-selected','true');
  }
});

test('desktop Inspiration right-click offers actions for the clicked card', async ({page},info)=>{
  test.skip(info.project.name !== 'desktop');
  await page.evaluate(()=>{
    const base={layout:'normal',colors:[],color_identity:[],legalities:{commander:'legal'},
      image_uris:{normal:'/icon-192.png',large:'/icon-192.png',small:'/icon-192.png'}};
    const leader={...base,id:'menu-leader',name:'Menu Commander',type_line:'Legendary Creature — Wizard'};
    const ring={...base,id:'menu-ring',name:'Sol Ring',type_line:'Artifact'};
    _inspFeed.data['commander|week']={cards:[leader]};
    _inspFeed.data['trending|week']={cards:[ring,leader]};
    state._recoCache[recoCacheKey(leader,null)]={pool:[ring],themes:[],edhrecSourced:true,
      sections:[{header:'Top Cards',names:[ring.name]}]};
    edhrecFetchJson=async()=>({container:{json_dict:{cardlists:[]}}});
    switchPage('browse');
  });
  const tile=page.locator('#inspFeed .if-tile').first();
  const menu=page.locator('#tileMenuPop');
  const right={button:'right'};
  await tile.click(right);
  await expect(menu.locator('button')).toHaveText(['As commander','Played with','Add to deck…','Add to collection…']);
  await expect(page.locator('#recoOverlay')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await tile.click(right);
  await menu.getByText('Add to deck…').click();
  await expect(page.locator('#deckPickPopup')).toContainText('Add 1 card');
  await page.locator('#dpCancel').click();
  await page.locator('[data-insp-tab="trending"]:visible').click();
  await tile.locator('img').click(right);
  await expect(menu.locator('button')).toHaveText(['Played with','Add to deck…','Add to collection…']);
  await menu.getByText('Add to collection…').click();
  await expect(page.locator('#addCollOverlay')).toContainText('Sol Ring');
  await page.locator('#acCancel').click();
  await page.locator('#inspFeed .if-tile').nth(1).click(right);
  await menu.getByText('As commander').click();
  await expect(page.locator('#recoOverlay')).toContainText('Menu Commander');
  await page.locator('#recoBody .sr-tile').first().click(right);
  await menu.getByText('Played with').click();
  await expect(page.locator('#cardRecoOverlay .app-titlebar')).toContainText('Sol Ring');
});

test('Inspiration selects feed and Similar cards with single-card mobile shortcuts', async ({page},info)=>{
  const mobile=info.project.name==='mobile';
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.evaluate(()=>{
    const base={layout:'normal',colors:[],color_identity:[],legalities:{commander:'legal'},
      image_uris:{normal:'/icon-192.png',large:'/icon-192.png',small:'/icon-192.png'}};
    const leader={...base,id:'chief',name:'Captain',type_line:'Legendary Creature — Wizard'};
    const ring={...base,id:'ring',name:'Sol Ring',type_line:'Artifact'};
    _inspFeed.data['commander|week']={cards:[leader]};
    _inspFeed.data['trending|week']={cards:[ring,leader]};
    state._recoCache[recoCacheKey(leader,null)]={pool:[ring],themes:[],edhrecSourced:true,
      sections:[{header:'Top Cards',names:[ring.name]}]};
    edhrecFetchJson=async()=>({similar:['Sol Ring'],container:{json_dict:{cardlists:[]}}});
    namesToLegalCards=async()=>[ring];
    switchPage('browse');
  });
  const tiles=page.locator('#inspFeed .if-tile');
  const fab=page.locator('.inspiration-page .ov-pick-fab');
  const actions=page.locator('#fabMenu');
  const hold=async tile=>{
    await tile.click({delay:560});
    await expect(tile).toHaveClass(/selected/);
    await expect(tile.locator('img')).toHaveCSS('filter','brightness(0.72)');
  };
  await hold(tiles.first());
  await expect(fab).toHaveText('1');
  await fab.click();
  if (mobile) {
    await expect(actions.getByText('Played with')).toBeVisible();
    await actions.getByText('As commander').click();
  } else {
    await expect(actions.getByText('As commander')).toHaveCount(0);
    await actions.getByText('Deselect all').click();
    await tiles.first().click();
  }
  const checkSimilar=async overlay=>{
    await overlay.getByRole('tab',{name:'Similar'}).click();
    if(mobile){
      const glass=await overlay.locator('.detail-tabs').evaluate(el=>getComputedStyle(el,'::before').backdropFilter);
      expect(glass).toContain('blur');
      const inset=await overlay.locator('main').evaluate(el=>parseFloat(getComputedStyle(el).marginTop));
      const height=await overlay.locator('.app-titlebar, .detail-tabs').evaluateAll(nodes=>nodes.reduce((sum,n)=>sum+n.offsetHeight,0));
      expect(Math.abs(inset + height)).toBeLessThan(2);
    }
    await hold(overlay.locator('[role=tabpanel]:visible .sr-tile').first());
    const plus=overlay.locator('.ov-pick-fab');
    await expect(plus).toHaveText('1');
    await plus.click();
    await expect(actions.getByText('As commander')).toHaveCount(0);
    await expect(actions.getByText('Played with')).toHaveCount(mobile?1:0);
    await actions.getByText('Deselect all').click();
    await expect(plus).toBeHidden();
  };
  await checkSimilar(page.locator('#recoOverlay'));
  await page.goBack();
  await page.locator('[data-insp-tab="trending"]:visible').click();
  await hold(tiles.first());
  await tiles.nth(1).click();
  await expect(fab).toHaveText('2');
  await fab.click();
  await expect(actions.locator('.fab-action')).toHaveCount(3);
  await actions.locator('.fab-menu-close').click();
  await tiles.nth(1).click();
  await fab.click();
  await expect(actions.getByText('As commander')).toHaveCount(0);
  if(mobile) await actions.getByText('Played with').click();
  else {
    await actions.getByText('Deselect all').click();
    await tiles.first().click();
  }
  await checkSimilar(page.locator('#cardRecoOverlay'));
});

test('dark mobile reference category titles stay legible', async ({page},info)=>{
  test.skip(info.project.name==='desktop');
  for(const screen of ['formatrules','banlists']){
    await page.evaluate(screen=>{
      state.theme='dark';
      state.guild='dimir';
      applyTheme();
      switchPage(screen);
    },screen);
    const labels=page.locator('.reference-page .sub-fold');
    await expect(labels.first()).toBeVisible();
    const samples=await auditContrast(page,'.reference-page');
    const titles=samples.filter(s=>s.selector.includes('sub-fold'));
    expect(titles.length).toBeGreaterThan(0);
    expect(titles.filter(s=>s.ratio<s.minimum)).toEqual([]);
  }
});

test('Individual price watches keep their schedule without a general Wants setting',async({page})=>{
  await openTool(page,'settings');
  await page.locator('#notificationsRow').click();
  await expect(page.locator('#wantsNotifyEnabled,#wantsNotifySystem')).toHaveCount(0);
  await expect(page.locator('#wantsNotifyTime, #wantsNotifyDays')).toHaveCount(0);
  await expect(page.locator('.notice-options')).toContainText('Daily at 13:00');
  expect(await page.evaluate(()=>{
    state.decksIndex=[];
    state.collection.items=[];
    state.collection.wantsManual=[];
    const check=(day,hour=12,minute=0)=>checkWantsNotice(new Date(Date.UTC(2026,2,day,hour,minute))) || null;
    const empty=check(28);
    state.collection.wantsManual=[{name:'Sol Ring',qty:2,type_line:'Artifact'}];
    const unwatched=check(28);
    pwAll()['Sol Ring']={max:0.01};
    return [empty,unwatched,check(28,11,59),check(28),check(28,19),check(29,10,59),check(29,11)];
  })).toEqual([null,null,null,'2 cards on your Wants list.',null,null,'2 cards on your Wants list.']);
  await page.evaluate(()=>localStorage.setItem(WANTS_NOTICE_KEY,JSON.stringify({enabled:false})));
  expect(await page.evaluate(()=>checkWantsNotice(new Date(2026,3,7,18)))).toBeUndefined();
});

test('Wants notification permission is optional and device delivery uses the fixed schedule',async({page})=>{
  await page.evaluate(()=>{
    Object.defineProperty(window,'Notification',{value:{
      permission:'default',requestPermission:async()=>'denied'
    }, configurable:true});
    window.notices=[];
    Object.defineProperty(navigator,'serviceWorker',{value:{controller:{},ready:Promise.resolve({
      showNotification:(title, options)=>window.notices.push({title,...options})
    })},configurable:true});
  });
  await openTool(page,'settings');
  await page.locator('#notificationsRow').click();
  expect(await page.evaluate(()=>requestDeviceNotificationPermission())).toBe(false);
  await page.evaluate(()=>{
    Notification.permission='granted';
    localStorage.setItem(WANTS_NOTICE_KEY,JSON.stringify({enabled:true,system:true}));
  });
  await page.evaluate(()=>{
    state.decksIndex=[];
    state.collection.items=[];
    state.collection.wantsManual=[{name:'Sol Ring',qty:1,type_line:'Artifact'}];
    pwAll()['Sol Ring']={max:0.01};
    checkWantsNotice(new Date(2027,0,9,10));
    checkWantsNotice(new Date(2027,0,9,15));
  });
  expect(await page.evaluate(()=>window.notices)).toEqual([
    expect.objectContaining({tag:'deckhand-wants',body:'1 card on your Wants list.'})
  ]);
});

test('desktop Inspiration tabs stay rounded when hovered in either state', async ({page},info) => {
  test.skip(info.project.name !== 'desktop');
  await page.locator('.app-navigation').getByRole('button', {name:'Inspiration',exact:true}).click();
  const tabs = page.locator('.app-header .inspiration-tabs');
  for (const active of ['Commanders', 'Trending', 'Decks']) {
    await tabs.getByRole('tab', {name:active}).click();
    await expect(tabs.getByRole('tab', {name:active})).toHaveAttribute('aria-selected', 'true');
    for (const name of ['Commanders', 'Trending', 'Decks']) {
      const tab = tabs.getByRole('tab', {name});
      await page.mouse.move(1,1);
      await expect(tab).toHaveCSS('border-radius','24px');
      await tab.hover();
      await expect(tab).toHaveCSS('border-radius','24px');
    }
  }
});

test('desktop Played with keeps the sidebar usable when card details were open',async({page},info)=>{
  test.skip(info.project.name!=='desktop');
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.evaluate(()=>{
    const card=name=>({id:name,name,type_line:'Artifact',color_identity:[],colors:[],layout:'normal',
      legalities:{commander:'legal'},image_uris:{normal:'/icon-192.png',large:'/icon-192.png',small:'/icon-192.png'}});
    const cards=[card('Sol Ring'),card('Arcane Signet')];
    _inspTab='trending';
    _inspFeed.data['trending|week']={cards};
    edhrecFetchJson=async()=>({container:{json_dict:{cardlists:[]}}});
    switchPage('browse');
    openCardInfo(cards[0],{pool:cards});
  });
  await expect(page.locator('.card-details-panel')).toBeVisible();
  await page.locator('#inspFeed .if-tile').nth(1).click({button:'right'});
  await page.locator('#tileMenuPop').getByText('Played with').click();
  await expect(page.locator('#cardRecoOverlay .app-titlebar')).toContainText('Arcane Signet');
  await expect(page.locator('.card-details-panel:visible')).toHaveCount(0);
  await page.locator('#crImg').click();
  await expect(page.locator('#cardSheetOverlay.card-details-panel')).toBeVisible();
  await expect(page.locator('.card-details-panel:visible')).toHaveCount(1);
  await page.locator('.app > .app-navigation').getByRole('button',{name:'Decks',exact:true}).click();
  await expect(page.locator('#cardRecoOverlay')).toHaveCount(0);
  await expect(page.locator('#brandTitle')).toHaveText('MY DECKS');
  expect(errors).toEqual([]);
});

test('Inspiration browses public deck boxes, loads more and opens the shared deck view', async ({
  page,
}, info) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const deck = (i) => ({
    id: i===2 ? 'stef-'+'a'.repeat(32) : 'deck'+i,
    name: 'Deck ' + i,
    format: 'commander',
    author: 'Mage <3',
    bracket: 4,
    colors: 'UR',
    coverId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
  });
  const calls = [];
  await page.route('**/api/public-decks**', (route) => {
    const url = new URL(route.request().url());
    calls.push(url.pathname + url.search);
    if (url.searchParams.has('q'))
      return route.fulfill({ json:{decks:url.searchParams.get('q')==='Mage'?[deck(7)]:[], next:null} });
    if (url.searchParams.get('sort') === 'likes')
      return route.fulfill({ json:{decks:[{...deck(5), likes: 8}], next:null} });
    if (url.pathname.endsWith('/deck1'))
      return route.fulfill({
        json: {
          payload: { n: 'Deck 1', by: 'Mage <3', f: 'commander', c: ['Island'], m: [], s: [] },
        },
      });
    if (url.search)
      return route.fulfill({
        json: { decks: [deck(36), { ...deck(37), id: 'mx-test' }], next: null },
      });
    return route.fulfill({
      json: { decks: Array.from({ length: 36 }, (_, i) => deck(i + 1)), next: '42' },
    });
  });
  await page
    .locator('.app-navigation')
    .getByRole('button', { name: 'Inspiration', exact: true })
    .click();
  await expect(page.locator('.inspiration-tabs .b-tab')).toHaveText([
    'Commanders',
    'Trending',
    'Decks',
  ]);
  await page.locator('#insp-commander').press('End');
  await expect(page.locator('.public-deck-order #bsChev')).toBeVisible();
  const tiles = page.locator('#inspFeed .deck-grid .deck-tile.library-tile');
  await expect(tiles).toHaveCount(36);
  await expect(tiles.nth(1)).toContainText('Mage <3');
  await expect(tiles.nth(1)).not.toContainText('Deckhand ·');
  await expect(tiles.first()).toContainText('Mage <3');
  await expect(tiles.first().locator('.tile-bracket')).toHaveText('B4');
  await expect(tiles.first().locator('.pips-mini svg')).toHaveCount(2);
  await expect(tiles.first().locator('.library-tile-art')).toHaveAttribute('src', /art_crop/);
  await expect(tiles.first()).toBeInViewport({ ratio: 0.99 });
  await tiles.first().click();
  await expect(page.locator('#sharedDeck')).toBeVisible();
  await expect(page.locator('#sharedDeck')).toContainText('Deck 1');
  await expect(page.locator('#sharedComments')).toHaveCount(0);
  await page.locator('#sharedDeckBack').click();
  await expect(page.locator('#sharedDeck')).toHaveCount(0);
  await expect(page.locator('#insp-decks')).toHaveAttribute('aria-selected', 'true');
  await page
    .locator('.inspiration-page .tab-viewport')
    .evaluate((el) => (el.scrollTop = el.scrollHeight));
  await expect(tiles).toHaveCount(37);
  await expect(tiles.last()).toContainText('Moxfield');
  expect(calls).toEqual([
    '/api/public-decks',
    '/api/public-decks/deck1',
    '/api/public-decks?cursor=42',
  ]);
  if (info.project.name === 'desktop') {
    await expect(page.locator('.app-header #publicDeckQuery')).toBeVisible();
    const scale = await page.locator('.app-header .card-size-slider').boundingBox();
    const tabs = await page.locator('.app-header .inspiration-tabs').boundingBox();
    expect(scale.x + scale.width).toBeLessThanOrEqual(tabs.x);
    await expect(page.locator('.app-header #bsChev')).toBeVisible();
    await expect(page.locator('.app-header .card-size-slider')).toBeVisible();
    const original = page.viewportSize();
    for (const width of [1000,1200,1302,1500,original.width]) {
      await page.setViewportSize({width,height:original.height});
      await expect(page.locator('.app-header #bsChev')).toBeInViewport({ratio:1});
      await expect(page.locator('.app-header #insp-decks')).toBeInViewport({ratio:1});
      const title = page.locator('#brandTitleInner');
      expect(await title.evaluate(el=>el.scrollWidth-el.clientWidth), 'Inspiration at '+width).toBeLessThan(2);
    }
    const slider = page.locator('.app-header .card-size-slider input');
    const before = (await tiles.first().boundingBox()).width;
    await slider.press('End');
    await expect.poll(async () => (await tiles.first().boundingBox()).width).toBeGreaterThan(before);
    await page.locator('.app-header #publicDeckSortBtn').click();
    await page.locator('#tileMenuPop button').filter({hasText:'Most liked'}).click();
  } else await page.getByLabel('Sort public decks').selectOption('likes');
  await expect(tiles).toHaveCount(1);
  const likes = tiles.first().locator('.deck-tile-title .nm + .pg-like-total');
  await expect(likes).toHaveText('8');
  await expect(likes.locator('svg')).toHaveCSS('fill','none');
  expect(await likes.evaluate(el => {
    const title = el.parentElement;
    return title.getBoundingClientRect().right - parseFloat(getComputedStyle(title).paddingRight) - el.getBoundingClientRect().right;
  })).toBeLessThan(2);
  expect(calls.at(-1)).toBe('/api/public-decks?sort=likes');
  const search=page.getByRole('searchbox',{name:'Search public decks'});
  await search.fill('Mage');
  await expect(tiles.first()).toContainText('Deck 7');
  expect(calls.at(-1)).toBe('/api/public-decks?sort=likes&q=Mage');
  await search.fill('No matches');
  await expect(page.locator('#inspFeed')).toContainText('No matching public decks.');
  await search.clear();
  await expect(likes).toHaveText('8');
  await page.screenshot({path:'var/previews/public-search-'+info.project.name+'.png'});
  await page.locator('.public-deck-order #bsChev').click();
  await page.locator('[data-inspiration-color="u"] + .mana-check').click();
  await page.locator('[data-inspiration-color="r"] + .mana-check').click();
  for (const [id,value] of [['publicFormat','commander'],['publicDate','month'],['publicCompletion','complete']]) {
    await page.locator('[data-cs="'+id+'"]').click();
    await page.locator('[data-csopt="'+id+'"][data-val="'+value+'"]').click();
  }
  await page.locator('#advGo').click();
  await expect.poll(()=>Object.fromEntries(new URL(calls.at(-1),page.url()).searchParams)).toEqual({
    sort:'likes', format:'commander', color:'ur', date:'month', completion:'complete'
  });
  await page.locator('#bsChev').click();
  await page.locator('#advancedSearchReset').click();
  await page.locator('#advGo').click();
  await expect(page.locator('#advancedSearchScreen')).toHaveCount(0);
  await expect.poll(()=>calls.at(-1)).toBe('/api/public-decks?sort=likes');
  await page.locator('#insp-decks').press('ArrowLeft');
  await expect(page.locator('#insp-trending')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#bsName')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Inspiration public deck feed retries and handles an empty library', async ({ page }) => {
  let failed = false;
  await page.route('**/api/public-decks', (route) => {
    if (!failed) {
      failed = true;
      return route.fulfill({ status: 503, json: {} });
    }
    return route.fulfill({ json: { decks: [], next: null } });
  });
  await page
    .locator('.app-navigation')
    .getByRole('button', { name: 'Inspiration', exact: true })
    .click();
  await page.locator('#insp-decks').click();
  await page.getByRole('button', { name: 'Could not load decks. Retry' }).click();
  await expect(page.locator('#inspFeed [data-more]')).toHaveText('No public decks yet.');
});

test('Draft selects the booster size and supports guest requests by code or link', async ({page})=>{
  await page.evaluate(()=>{
    state.allSetsRaw=[
      {code:'otj',name:'Outlaws',set_type:'expansion'},
      {code:'cmr',name:'Commander Legends',set_type:'draft_innovation'},
    ];
    state.setsResolved=true;
    state.draft=draftNew();
    switchPage('draft');
  });
  await page.locator('#drSet + .nsel-btn').click();
  await page.locator('#nselPop').getByText('Commander Legends').click();
  await expect(page.locator('[data-dr="pack-auto"]')).toHaveText('20');
  await page.locator('#drSet + .nsel-btn').click();
  await page.locator('#nselPop').getByText('Outlaws').click();
  await expect(page.locator('[data-dr="pack14"]')).toHaveClass('active');
  await page.getByText('Join a draft with a code').click();
  await page.getByLabel('Event code').fill('abl4zj38');
  let key;
  let entered;
  const event={id:'ABL4ZJ38',kind:'draft',guests:true,phase:'lobby',name:'Friday',organizer:'Host',rev:1,status:'visitor',players:[],ready:[],matches:[],seats:[],standings:[],startAt:Date.now()};
  await page.route('**/api/events/guest',async route=>{
    const body=route.request().postDataJSON();
    const token=route.request().headers()['x-draft-guest'];
    if(!key)key=token;
    expect(token).toBe(key);
    if(body.op==='list')return route.fulfill({json:{events:[event],now:Date.now()}});
    expect(body.id).toBe(event.id);
    if(body.op==='join'){
      entered=body.username;
      event.rev++;
      event.status='requested';
    }
    await route.fulfill({json:{event,now:Date.now()}});
  });
  await page.getByRole('button',{name:'Open event'}).click();
  await expect(page).toHaveURL(/\?event=ABL4ZJ38#limited$/);
  const submit=page.getByRole('button',{name:'Request a seat'});
  await page.getByLabel('Username').fill('   ');
  await expect(submit).toBeDisabled();
  await page.getByLabel('Username').fill('  Kay  ');
  await submit.click();
  await expect(page.getByText(/Waiting for the organizer/)).toBeVisible();
  expect(entered).toBe('Kay');
  expect(key).toMatch(/^[a-f0-9]{32}$/);
  Object.assign(event,{rev:3,status:'in',phase:'pick',me:'me',players:[{id:'me',name:'Kay'},{id:'b',name:'Bob'}],
    pack:1,packs:3,pickTimer:true,pick:1,remaining:30000,seats:['me','b'],matches:[]});
  await page.reload();
  await expect(page.getByText('Pass to Bob')).toBeVisible();
  await expect(page.locator('time')).toHaveText('00:30 ⏸');
});
