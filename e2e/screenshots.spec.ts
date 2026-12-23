import { expect, test } from '@playwright/test';

// Pictures for the README, taken from the real build. Run with SCREENSHOTS=1.
test.skip(!process.env['SCREENSHOTS'], 'only when pictures are wanted');
test.use({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2 });

const shot = (name: string) => ({ path: `docs/${name}.png`, animations: 'disabled' as const });

test('take the pictures', async ({ page }) => {
  await page.goto('/');
  await page.screenshot(shot('landing'));
  await page.getByRole('button', { name: 'Try the sample' }).click();
  await expect(page.getByRole('article')).toHaveCount(6);
  await page.getByRole('group', { name: /Line chart by month/ }).first().hover({ position: { x: 760, y: 120 } });
  await page.screenshot({ ...shot('charts'), fullPage: true });
  await page.mouse.move(0, 0);
  await page.getByRole('tab', { name: 'Clean' }).click();
  await page.screenshot({ ...shot('clean'), fullPage: true });
  await page.getByRole('tab', { name: 'Columns' }).click();
  await page.screenshot({ ...shot('columns'), fullPage: true });
  await page.getByRole('tab', { name: 'Rows' }).click();
  await page.getByRole('button', { name: 'Filter' }).click();
  await page.getByRole('group', { name: 'Filters' }).getByRole('button', { name: 'Branch' }).click();
  await page.getByRole('button', { name: 'None' }).click();
  await page.getByRole('checkbox', { name: /Harbour/ }).check();
  await page.screenshot(shot('rows'));
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Use dark colours' }).click();
  await page.getByRole('tab', { name: 'Charts' }).click();
  await page.screenshot({ ...shot('charts-dark'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot(shot('phone'));
});
