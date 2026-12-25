import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const html = readFileSync('index.html', 'utf8');
const meta = (name: string) => html.match(new RegExp(`<meta (?:property|name)="${name}" content="([^"]*)"`))?.[1] ?? '';

// What a chat app or a search result shows for a link to the site. A picture of another size is cropped or left out.
test('a link to the site previews with a title, a description and a real picture', () => {
  const home = html.match(/<link rel="canonical" href="([^"]*)"/)?.[1] ?? '';
  expect(meta('og:url')).toBe(home);
  expect(meta('og:title').length).toBeLessThanOrEqual(60);
  expect(meta('og:description').length).toBeLessThanOrEqual(160);
  const picture = readFileSync(`public/${meta('og:image').slice(home.length)}`);
  expect([picture.readUInt32BE(16), picture.readUInt32BE(20)]).toEqual([1200, 630]);
  expect([meta('og:image:width'), meta('og:image:height')]).toEqual(['1200', '630']);
});

test('the page says what it is before any script has run', () => {
  const body = html.slice(html.indexOf('<body>')).replace(/<noscript>.*?<\/noscript>/s, '');
  expect(body.match(/<h1>/g)).toHaveLength(1);
  expect(body.replace(/<!--.*?-->|<[^>]*>/gs, ' ').split(/\s+/).length).toBeGreaterThan(25);
});
