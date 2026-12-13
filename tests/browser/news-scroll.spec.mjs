import { test, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { markCurrentReleaseSeen } from './helpers/version.mjs';

test.beforeEach(async ({ page }) => {
  await markCurrentReleaseSeen(page);
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/news-thumb.png')
      return route.fulfill({ path: new URL('../../icon-192.png', import.meta.url).pathname });
    if (url.pathname === '/api/news')
      return route.fulfill({
        json: {
          items: Array.from({ length: 20 }, (_, i) => ({
            t: `News article ${i + 1}: new cards and deck ideas`,
            u: `https://example.com/news/${i}`,
            src: 'Deckhand news',
            img: 'https://example.com/news-thumb.png',
            d: '2026-11-09',
          })),
        },
      });
    if (url.pathname.startsWith('/assets/scanner/')) return route.abort();
    if (url.pathname.startsWith('/api/'))
      return route.fulfill({ json: { object: 'list', data: [], items: [], has_more: false } });
    return url.origin === 'http://127.0.0.1:3100' ? route.continue() : route.abort();
  });
  await page.goto('/');
  await expect(page.locator('#homeNews .news-item')).toHaveCount(20);
});

test('news scrolls with the page and the logo leaves while title and tabs stay fixed', async ({
  page,
}, info) => {
  const viewport = page.locator('.home-page .tab-viewport');
  const news = page.locator('#homeNews');
  const header = await page.locator('.app-header').boundingBox();
  const nav = await page.locator('.app-navigation').boundingBox();
  const style = await news.evaluate((el) => ({
    overflow: getComputedStyle(el).overflowY,
    border: getComputedStyle(el).borderTopWidth,
    scrollbar: getComputedStyle(el.closest('.tab-viewport')).scrollbarWidth,
  }));
  expect(style).toEqual({ overflow: 'visible', border: '0px', scrollbar: 'none' });
  await viewport.hover();
  await page.mouse.wheel(0, 1000);
  await expect.poll(() => viewport.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await expect
    .poll(() =>
      page.locator('.home-branding').evaluate((el) => Number(getComputedStyle(el).opacity)),
    )
    .toBe(0);
  expect(await news.evaluate((el) => el.scrollTop)).toBe(0);
  expect(await page.locator('.app-header').boundingBox()).toEqual(header);
  expect(await page.locator('.app-navigation').boundingBox()).toEqual(nav);
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({ path: `var/previews/news-page-scroll-${info.project.name}.png` });
  await viewport.evaluate((el) => {
    el.scrollTop = 0;
  });
  await expect
    .poll(() =>
      page.locator('.home-branding').evaluate((el) => Number(getComputedStyle(el).opacity)),
    )
    .toBe(1);
});

async function edgeProgress(viewport) {
  return viewport.evaluate((el) =>
    Math.max(
      0,
      ...el
        .getAnimations({ subtree: true })
        .filter((animation) => animation.id === 'scroll-edge-stretch')
        .map((animation) => animation.currentTime || 0),
    ),
  );
}

test('continuous scrolling keeps elastic motion on the content and leaves the viewport fixed', async ({
  page,
}) => {
  const viewport = page.locator('.home-page .tab-viewport');
  const bounds = await viewport.boundingBox();
  const header = await page.locator('.app-header').boundingBox();
  const nav = await page.locator('.app-navigation').boundingBox();
  const height = await viewport.evaluate((el) => el.scrollHeight);
  await expect(viewport).toHaveCSS('overscroll-behavior-y', 'none');
  await viewport.hover();
  for (const direction of [-1, 1]) {
    await viewport.evaluate((el, dir) => {
      el.scrollTop = dir < 0 ? 0 : el.scrollHeight;
    }, direction);
    await page.mouse.wheel(0, direction * 24);
    await expect.poll(() => edgeProgress(viewport)).toBeGreaterThan(20);
    const layers = await viewport.evaluateHandle((el) =>
      el
        .getAnimations({ subtree: true })
        .filter((animation) => animation.id === 'scroll-edge-stretch'),
    );
    for (let step = 0; step < 6; step++) {
      await page.mouse.wheel(0, direction * 16);
      await page.waitForTimeout(85);
      expect(await edgeProgress(viewport)).toBeGreaterThan(20);
    }
    expect(
      await viewport.evaluate((el, items) => {
        const animations = el.getAnimations({ subtree: true });
        return items.length > 0 && items.every((item) => animations.includes(item));
      }, layers),
    ).toBe(true);
    expect(
      await viewport.evaluate((el, direction) => {
        return el.getAnimations({ subtree: true }).some((animation) => {
          if (animation.id !== 'scroll-edge-stretch') return false;
          const offset = parseFloat(
            getComputedStyle(animation.effect.target).translate.split(' ')[1],
          );
          return offset * -direction > 1;
        });
      }, direction),
    ).toBe(true);
    expect(await viewport.boundingBox()).toEqual(bounds);
    expect(await viewport.evaluate((el) => el.scrollHeight)).toBe(height);
    expect(await page.locator('.app-header').boundingBox()).toEqual(header);
    expect(await page.locator('.app-navigation').boundingBox()).toEqual(nav);
    await expect.poll(() => edgeProgress(viewport)).toBe(0);
  }
});

test('one wheel event that crosses the edge responds when native scrolling reaches it', async ({
  page,
}) => {
  const viewport = page.locator('.home-page .tab-viewport');
  await viewport.hover();
  await viewport.evaluate((el) => {
    el.scrollTop = el.scrollHeight - el.clientHeight - 20;
  });
  await page.mouse.wheel(0, 110);
  await expect.poll(() => edgeProgress(viewport)).toBeGreaterThan(20);
  await page.mouse.wheel(0, -130);
  await expect
    .poll(() => viewport.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop))
    .toBeGreaterThan(30);
  await expect.poll(() => edgeProgress(viewport)).toBe(0);
});

test('dialog scrolling stretches its own content without moving the page behind it', async ({
  page,
}) => {
  const viewport = page.locator('.home-page .tab-viewport');
  await page.evaluate(() =>
    openLibraryCoverPicker({
      title: 'Cover choices',
      cards: Array.from({ length: 90 }, (_, i) => ({
        id: 'cover-' + i,
        name: 'Cover card ' + i,
        img: '/icon-192.png',
      })),
      onSelect() {},
    }),
  );
  const dialog = page.locator('.library-cover-results');
  expect(await dialog.evaluate((el) => getComputedStyle(el).scrollbarWidth)).toBe('none');
  await dialog.hover();
  await dialog.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await page.mouse.wheel(0, 300);
  await expect.poll(() => edgeProgress(dialog)).toBeGreaterThan(30);
  expect(await viewport.evaluate((el) => el.scrollTop)).toBe(0);
  expect(await edgeProgress(viewport)).toBe(0);
  await expect(page.locator('#tileCoverAutomatic')).toBeInViewport();
});

test('reduced motion, horizontal gestures and programmatic scrolling do not stretch', async ({
  page,
}) => {
  const viewport = page.locator('.home-page .tab-viewport');
  await viewport.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await viewport.hover();
  await page.mouse.wheel(200, 0);
  expect(await edgeProgress(viewport)).toBe(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.mouse.wheel(0, 200);
  expect(await edgeProgress(viewport)).toBe(0);
});

test('touch at either edge reacts to a short pull, holds, and eases back on release', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'mobile', 'Touchscreen behavior');
  const viewport = page.locator('.home-page .tab-viewport');
  const box = await viewport.boundingBox();
  const session = await page.context().newCDPSession(page);
  const touch = (type, y) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: y == null ? [] : [{ x: 160, y }],
    });
  for (const direction of [-1, 1]) {
    await viewport.evaluate((el, dir) => {
      el.scrollTop = dir < 0 ? 0 : el.scrollHeight;
    }, direction);
    const y = box.y + box.height / 2;
    await touch('touchStart', y);
    await touch('touchMove', y - direction * 16);
    await expect.poll(() => edgeProgress(viewport)).toBeGreaterThan(8);
    await touch('touchMove', y - direction * 38);
    await expect.poll(() => edgeProgress(viewport)).toBeGreaterThan(40);
    await page.waitForTimeout(350);
    expect(await edgeProgress(viewport)).toBeGreaterThan(40);
    expect(await viewport.boundingBox()).toEqual(box);
    await touch('touchEnd');
    await expect.poll(() => edgeProgress(viewport)).toBe(0);
  }
  await touch('touchStart', box.y + 100);
  await touch('touchMove', box.y + box.height - 70);
  await touch('touchEnd');
  await expect
    .poll(() => viewport.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop))
    .toBeGreaterThan(0);
  await session.detach();
});

test('a page shorter than its viewport still responds from its content and its blank area', async ({
  page,
}) => {
  const viewport = page.locator('.home-page .tab-viewport');
  await viewport.evaluate((el) => {
    el.querySelectorAll('.news-item').forEach((item, index) => {
      if (index > 0) item.remove();
    });
  });
  const box = await viewport.boundingBox();
  expect(await viewport.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height - 18);
  await page.mouse.wheel(0, -55);
  await expect.poll(() => edgeProgress(viewport)).toBeGreaterThan(20);
  await expect.poll(() => edgeProgress(viewport)).toBe(0);
});

test('reversing a wheel gesture before the next frame keeps the edge animation valid', async ({
  page,
}) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const viewport = page.locator('.home-page .tab-viewport');
  const edges = await viewport.evaluate((el) => {
    el.querySelectorAll('.news-item').forEach((item, index) => {
      if (index > 0) item.remove();
    });
    const wheel = (deltaY) => el.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY }));
    wheel(-80);
    const firstLayers = el
      .getAnimations({ subtree: true })
      .filter((animation) => animation.id === 'scroll-edge-stretch');
    wheel(80);
    return {
      firstCount: firstLayers.length,
      canceled: firstLayers.every((animation) => animation.playState === 'idle'),
    };
  });
  expect(edges.firstCount).toBeGreaterThan(0);
  expect(edges.canceled).toBe(true);
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      }),
  );
  expect(errors).toEqual([]);
  await expect.poll(() => edgeProgress(viewport)).toBeGreaterThan(20);
  await expect.poll(() => edgeProgress(viewport)).toBe(0);
  expect(errors).toEqual([]);
});

test('desktop news cards move together at both limits without shifting the sidebar or header', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop');
  const view = page.locator('.home-page .tab-viewport');
  const rail = page.locator('.app > .app-navigation');
  const header = page.locator('.app > .app-header');
  const sidebar = await rail.boundingBox(),
    title = await header.boundingBox();
  for (const direction of [-1, 1]) {
    const cards = await view.evaluateHandle((el, dir) => {
      el.scrollTop = dir < 0 ? 0 : el.scrollHeight;
      const bounds = el.getBoundingClientRect();
      return [...el.querySelectorAll('.news-item')]
        .filter((card) => {
          const r = card.getBoundingClientRect();
          return r.top >= bounds.top && r.bottom <= bounds.bottom;
        })
        .map((card) => ({ card, rect: card.getBoundingClientRect() }));
    }, direction);
    await view.hover();
    await page.mouse.wheel(0, direction * 150);
    await expect
      .poll(() =>
        view.evaluate(
          (el, { cards, dir }) => {
            const bounds = el.getBoundingClientRect();
            const anchor = dir < 0 ? bounds.bottom : bounds.top;
            if (cards.length < 2) return false;
            const ratios = cards.map(({ card, rect }) => {
              const current = card.getBoundingClientRect();
              return (current.top - anchor) / (rect.top - anchor);
            });
            return Math.max(...ratios) < 0.998 && Math.max(...ratios) - Math.min(...ratios) < 0.002;
          },
          { cards, dir: direction },
        ),
      )
      .toBe(true);
    expect(await rail.boundingBox()).toEqual(sidebar);
    expect(await header.boundingBox()).toEqual(title);
    await expect.poll(() => edgeProgress(view)).toBe(0);
    await cards.dispose();
  }
});

test('desktop wheel stays inside the open settings panel and leaves navigation still', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop');
  await page.setViewportSize({ width: 1280, height: 500 });
  const rail = page.locator('.app > .app-navigation');
  const view = page.locator('.home-page .tab-viewport');
  await rail.hover();
  await page.mouse.wheel(0, -150);
  await page.waitForTimeout(80);
  expect(await edgeProgress(rail)).toBe(0);
  await rail.getByRole('button', { name: 'Open Settings' }).click();
  const panel = page.locator('#settings-panel main');
  await expect(panel).toBeVisible();
  await panel.hover();
  await page.mouse.wheel(0, -120);
  await expect.poll(() => edgeProgress(panel)).toBeGreaterThan(20);
  expect(await edgeProgress(view)).toBe(0);
  expect(await edgeProgress(rail)).toBe(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(() => edgeProgress(panel)).toBe(0);
});

test('desktop reflow clears a held stretch and accepts the next wheel gesture', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop');
  const view = page.locator('.home-page .tab-viewport');
  await view.hover();
  await page.keyboard.down('ArrowUp');
  await expect.poll(() => edgeProgress(view)).toBeGreaterThan(20);
  await page.locator('[data-rail-page="settings"]').click();
  await expect(page.locator('#settings-panel')).toBeVisible();
  await expect.poll(() => edgeProgress(view)).toBe(0);
  await page.keyboard.up('ArrowUp');
  await view.hover();
  await page.mouse.wheel(0, -100);
  await expect.poll(() => edgeProgress(view)).toBeGreaterThan(20);
  await page.setViewportSize({ width: 1100, height: 720 });
  await expect.poll(() => edgeProgress(view)).toBe(0);
  expect(await view.evaluate((el) => el.scrollTop)).toBe(0);
});

test('the fixed title bar shows the changing colors of content scrolling behind it', async ({ page }) => {
  const view = page.locator('.home-page .tab-viewport');
  await view.evaluate((el) => {
    const strip = document.createElement('div');
    strip.style.cssText = 'flex:none;height:1200px;background:linear-gradient(red 50%,blue 50%)';
    el.prepend(strip);
  });
  const bounds = await view.boundingBox();
  const header = page.locator('.app-header');
  const original = await header.boundingBox();
  const sample = async (scrollTop) => {
    await view.evaluate((el, y) => { el.scrollTop = y; }, scrollTop);
    await expect.poll(() => view.evaluate(el => el.scrollTop)).toBe(scrollTop);
    const png = await page.screenshot({
      clip: { x: Math.round(bounds.x + bounds.width / 2), y: 8, width: 4, height: 4 },
    });
    return page.evaluate(async (data) => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + data;
      await image.decode();
      const ctx = document.createElement('canvas').getContext('2d');
      ctx.drawImage(image, 0, 0);
      const [red, , blue] = ctx.getImageData(1, 1, 1, 1).data;
      return red - blue;
    }, png.toString('base64'));
  };
  expect(await sample(260)).toBeGreaterThan(20);
  expect(await sample(860)).toBeLessThan(-20);
  expect(await header.boundingBox()).toEqual(original);
});
