import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

/** Fails a test on any page error, blocked resource or request to another site. */
function watch(page: Page) {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`error: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text()}`));
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (url.protocol.startsWith('http') && url.host !== 'localhost:4173') problems.push(`request: ${r.url()}`);
  });
  return problems;
}

const openSample = async (page: Page) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Try the sample' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'roastery-orders.csv' })).toBeVisible();
};

const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test('the sample opens, charts respond to the pointer and nothing leaves the page', async ({ page }) => {
  const problems = watch(page);
  await openSample(page);
  await expect(page.getByRole('article')).toHaveCount(7);
  const chart = page.getByRole('group', { name: /Line chart by month/ }).first();
  await chart.hover({ position: { x: 300, y: 100 } });
  await expect(page.locator('.tooltip')).toBeVisible();
  // The browser itself refuses connections, so the privacy promise does not rest on the code alone.
  const blocked = await page.evaluate(() => fetch('/favicon.svg').then(() => false, () => true));
  expect(blocked).toBe(true);
  expect(problems.filter((p) => !p.includes('Content Security Policy') && !p.includes('connect'))).toEqual([]);
});

test('labels never overlap or run out of a chart', async ({ page }) => {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await openSample(page);
    const faults = () => page.evaluate(() =>
      [...document.querySelectorAll('.plot svg')].flatMap((svg) => {
        const box = svg.getBoundingClientRect();
        const texts = [...svg.querySelectorAll('text')].map((t) => ({ t: t.textContent, r: t.getBoundingClientRect() }));
        const name = svg.getAttribute('aria-label')!.slice(0, 40);
        const out = texts.filter(({ r }) => r.left < box.left - 1 || r.right > box.right + 1 || r.bottom > box.bottom + 1).map(({ t }) => `${name}: “${t}” runs out`);
        const clash = texts.flatMap((a, i) => texts.slice(i + 1).filter((b) => a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 3 && b.r.top < a.r.bottom - 3).map((b) => `${name}: “${a.t}” over “${b.t}”`));
        return [...out, ...clash];
      }),
    );
    expect(await faults(), `at ${width}px`).toEqual([]);
    // A filter changes every axis, so the same has to hold for the new labels.
    await page.getByRole('button', { name: 'Filter' }).click();
    await page.getByRole('button', { name: 'Branch' }).click();
    await page.getByRole('button', { name: 'None' }).click();
    await page.getByRole('checkbox', { name: /Harbour/ }).check();
    await expect(page.getByText('312 of 888 rows')).toBeVisible();
    expect(await faults(), `filtered, at ${width}px`).toEqual([]);
  }
});

test('a chart saves as a real PNG at twice its size', async ({ page }) => {
  const problems = watch(page);
  await openSample(page);
  const card = page.getByRole('article', { name: 'Order total by Branch' });
  await card.getByRole('button', { name: 'Save chart' }).click();
  const [file] = await Promise.all([page.waitForEvent('download'), card.getByRole('button', { name: 'PNG picture' }).click()]);
  expect(file.suggestedFilename()).toBe('order-total-by-branch.png');
  const bytes = await readFile(await file.path());
  expect(bytes.subarray(1, 4).toString()).toBe('PNG');
  const shown = await card.locator('.plot svg').getAttribute('width');
  expect(bytes.readUInt32BE(16)).toBe((Number(shown) + 40) * 2);
  expect(problems).toEqual([]);
});

test('a big file is read off the main thread and can be scrolled to the end', async ({ page }) => {
  const problems = watch(page);
  await page.goto('/');
  const rows = Array.from({ length: 60_000 }, (_, i) => `${i},2025-0${(i % 9) + 1}-11,city ${i % 7},${(i * 7) % 1000}`);
  await page.getByLabel('CSV file').setInputFiles({ name: 'big.csv', mimeType: 'text/csv', buffer: Buffer.from(`Row ID,Date,City,Amount\n${rows.join('\n')}`) });
  await expect(page.getByText('60,000 rows, 4 columns')).toBeVisible({ timeout: 20_000 });
  await page.getByRole('tab', { name: 'Rows' }).click();
  await page.getByRole('region', { name: 'Cleaned rows' }).evaluate((node) => node.scrollTo(0, node.scrollHeight));
  await expect(page.getByRole('cell', { name: '60001' })).toBeVisible();
  expect(problems).toEqual([]);
});

test('every view fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  expect(await fits(page)).toBe(true);
  await openSample(page);
  for (const name of ['Charts', 'Clean', 'Columns', 'Rows']) {
    await page.getByRole('tab', { name }).click();
    expect(await fits(page), name).toBe(true);
  }
  await page.getByRole('button', { name: 'Export' }).click();
  expect(await fits(page), 'export menu').toBe(true);
});
