// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { App } from '../src/App';
import { compareCells, originalOf } from '../src/ui/RowsView';

const saved: { name: string; blob: Blob }[] = [];

beforeEach(() => {
  saved.length = 0;
  const blobs = new Map<string, Blob>();
  URL.createObjectURL = (blob: Blob) => {
    const url = `blob:${blobs.size}`;
    blobs.set(url, blob);
    return url;
  };
  URL.revokeObjectURL = () => {};
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    saved.push({ name: this.download, blob: blobs.get(this.href)! });
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

async function openText(csv: string, name = 'shop.csv') {
  const user = userEvent.setup();
  render(<App />);
  await user.upload(screen.getByLabelText('CSV file'), new File([csv], name, { type: 'text/csv' }));
  const heading = await screen.findByRole('heading', { level: 1, name });
  await waitFor(() => expect(document.activeElement).toBe(heading));
  return user;
}

const CSV = 'City,Date,Sales\n Oslo ,2025-01-04,$10\noslo,2025-02-04,$20\nRome,2025-03-09,$5\nRome,2025-03-09,$5\nBergen,2025-04-01,n/a\nRome,2025-05-01,$7';

describe('App', () => {
  test('opens the sample on a board of charts', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Try the sample' }));
    expect(await screen.findByText(/removed 14 duplicate rows/)).toBeTruthy();
    expect(screen.getAllByRole('article').map((a) => a.getAttribute('aria-label'))).toMatchInlineSnapshot(`
      [
        "Order total by month",
        "Order total by Branch",
        "Order total by Product and Channel",
        "Rows by month and Channel",
        "Spread of Order total",
        "Order total against Units by Channel",
        "How the numbers move together",
      ]
    `);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('explains a file it cannot read and stays usable', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.upload(screen.getByLabelText('CSV file'), new File(['only,a,header\n'], 'x.csv', { type: 'text/csv' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/no data under it/);
    await user.click(screen.getByRole('button', { name: 'Paste text' }));
    fireEvent.change(screen.getByLabelText(/Paste rows/), { target: { value: 'a\tb\n1\t2\n3\t4' } });
    await user.click(screen.getByRole('button', { name: 'Use this data' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'pasted-data.csv' })).toBeTruthy();
  });

  test('takes the focus to the name of each file that is opened', async () => {
    await openText(CSV);
    fireEvent.drop(document.body, { dataTransfer: { files: [new File(['A,B\n1,2\n3,4'], 'second.csv', { type: 'text/csv' })] } });
    const heading = await screen.findByRole('heading', { level: 1, name: 'second.csv' });
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });

  test('opens a file dropped on the page', async () => {
    render(<App />);
    fireEvent.drop(document.body, { dataTransfer: { files: [new File([CSV], 'dropped.csv')] } });
    expect(await screen.findByRole('heading', { level: 1, name: 'dropped.csv' })).toBeTruthy();
  });

  test('a fix can be switched off and the table follows', async () => {
    const user = await openText(CSV);
    expect(screen.getByText('5 rows, 3 columns')).toBeTruthy();
    await user.click(screen.getByRole('tab', { name: 'Clean' }));
    await user.click(screen.getByRole('switch', { name: /Duplicate rows/ }));
    await waitFor(() => expect(screen.getByText('6 rows, 3 columns')).toBeTruthy());
    await user.selectOptions(screen.getByLabelText('Missing values in Sales'), 'median');
    await waitFor(() => expect(screen.getByText(/Sales: gaps filled with the median, 7/)).toBeTruthy());
    await user.click(screen.getByLabelText('Keep Date'));
    await waitFor(() => expect(screen.getByText('6 rows, 2 columns')).toBeTruthy());
  });

  test('a filter scopes the tiles, the charts, the rows and the export', async () => {
    const user = await openText(CSV);
    await user.click(screen.getByRole('button', { name: 'Filter' }));
    await user.click(screen.getByRole('button', { name: 'City' }));
    await user.click(screen.getByRole('button', { name: 'None' }));
    await user.click(screen.getByRole('checkbox', { name: /Rome/ }));
    await user.keyboard('{Escape}');
    expect(screen.getByRole('button', { name: 'City: Rome' })).toBeTruthy();
    expect(screen.getByText('2 of 5 rows')).toBeTruthy();
    expect(screen.getByText('Total Sales').nextElementSibling!.textContent).toContain('$12');
    await user.click(screen.getByRole('button', { name: 'Export' }));
    await user.click(screen.getByRole('button', { name: 'Filtered rows, CSV' }));
    expect(saved[0]!.name).toBe('shop-filtered.csv');
    expect(await saved[0]!.blob.text()).toBe('City,Date,Sales\r\nRome,2025-03-09,5\r\nRome,2025-05-01,7\r\n');
    await user.click(screen.getByRole('tab', { name: 'Rows' }));
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(6);
  });

  test('charts can be added, edited, read as a table, saved and removed', async () => {
    const user = await openText(CSV);
    const before = screen.getAllByRole('article').length;
    await user.click(screen.getByRole('button', { name: 'Add a chart' }));
    const card = () => within(screen.getAllByRole('article').at(-1)!);
    await user.selectOptions(card().getByLabelText('Show'), 'max');
    expect(card().getByRole('heading').textContent).toBe('Highest Sales by City');
    await user.click(card().getByRole('button', { name: 'Show as table' }));
    expect(card().getAllByRole('row').map((r) => r.textContent)).toEqual(['Highest Sales', 'Oslo$20', 'Rome$7'].map((t, i) => (i ? t : 'Highest Sales')));
    await user.click(card().getByRole('button', { name: 'Save chart' }));
    await user.click(card().getByRole('button', { name: 'SVG picture' }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]!.name).toBe('highest-sales-by-city.svg');
    expect(await saved[0]!.blob.text()).toContain('Highest Sales by City');
    await user.selectOptions(card().getByLabelText('Chart'), 'line');
    expect(card().getByRole('heading').textContent).toMatch(/^Highest Sales by (day|week|month)$/);
    await user.click(card().getByRole('button', { name: 'Remove chart' }));
    expect(screen.getAllByRole('article')).toHaveLength(before);
  });

  test('a chart can be read with the keyboard', async () => {
    const user = await openText('City,N\nOslo,3\nRome,2\nOslo,4\nRome,1\nOslo,9');
    const chart = screen.getAllByRole('group', { name: /Bar chart/ })[0]!;
    chart.focus();
    await user.keyboard('{ArrowRight}{ArrowRight}');
    expect(screen.getByText(/^Rome: Total N 3$/)).toBeTruthy();
    await user.keyboard('{Escape}');
    expect(screen.queryByText(/^Rome: Total N/)).toBeNull();
  });

  test('the report and the recipe can be saved, and the recipe loaded again', async () => {
    const user = await openText(CSV);
    const choose = async (name: string) => {
      await user.click(screen.getByRole('button', { name: 'Export' }));
      await user.click(screen.getByRole('button', { name }));
    };
    await choose('Report with charts, HTML');
    const html = await saved[0]!.blob.text();
    expect(html).toContain('The file had 6 rows. After cleaning, 5 rows and 3 columns are left.');
    expect((html.match(/<figure>/g) ?? []).length).toBeGreaterThan(1);
    await user.click(screen.getByRole('tab', { name: 'Clean' }));
    await user.click(screen.getByRole('switch', { name: /Duplicate rows/ }));
    await choose('Save cleaning recipe');
    const recipe = await saved[1]!.blob.text();
    expect(JSON.parse(recipe)).toMatchObject({ chartdrop: 1, options: { dropDuplicates: false } });
    await user.click(screen.getByRole('switch', { name: /Duplicate rows/ }));
    await user.upload(screen.getByLabelText('Recipe file'), new File([recipe], 'r.json', { type: 'application/json' }));
    expect(await screen.findByText('Recipe loaded.')).toBeTruthy();
    expect((screen.getByRole('switch', { name: /Duplicate rows/ }) as HTMLInputElement).checked).toBe(false);
  });

  test('columns are profiled and the theme is remembered', async () => {
    const user = await openText(CSV);
    await user.click(screen.getByRole('tab', { name: 'Columns' }));
    const card = within(screen.getByRole('article', { name: 'Sales' }));
    expect(card.getByText('Median').nextElementSibling!.textContent).toBe('$8.50');
    expect(card.getByText(/1 missing \(20%\)/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Use dark colours' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem('chartdrop-theme')).toBe('dark');
    // Only the theme is stored. The data is not.
    expect(localStorage).toHaveLength(1);
  });

  test('rows sort both ways with blanks last', async () => {
    const user = await openText(CSV);
    await user.click(screen.getByRole('tab', { name: 'Rows' }));
    const column = () => within(screen.getByRole('table')).getAllByRole('row').slice(1).map((r) => r.lastElementChild!.textContent);
    await user.click(screen.getByRole('button', { name: /^Sales/ }));
    expect(column()).toEqual(['$5', '$7', '$10', '$20', '–']);
    await user.click(screen.getByRole('button', { name: /^Sales/ }));
    expect(column()).toEqual(['$20', '$10', '$7', '$5', '–']);
  });
});

test('row helpers', () => {
  expect(['b10', 'b2', 'A'].sort(compareCells)).toEqual(['A', 'b2', 'b10']);
  expect([originalOf(' Oslo', 'Oslo'), originalOf('$5', 5), originalOf('n/a', null), originalOf('x', null), originalOf('', 3)]).toEqual([' Oslo', null, null, 'x', '(blank)']);
});
