// Writes the sample dataset. Every order, branch and number is made up, and the mess is put in
// on purpose. The generator is seeded, so running it again gives the same file.
import { writeFileSync } from 'node:fs';

let state = 20261223;
const random = () => {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = (list) => list[Math.floor(random() * list.length)];
const weighted = (pairs) => {
  let r = random() * pairs.reduce((a, [, w]) => a + w, 0);
  for (const [value, w] of pairs) if ((r -= w) < 0) return value;
  return pairs[0][0];
};
const chance = (p) => random() < p;

const products = [
  ['House blend 250g', 9.5, 30], ['House blend 1kg', 32, 14], ['Single origin 250g', 13, 20],
  ['Decaf 250g', 10.5, 10], ['Cold brew bottle', 4.75, 18], ['Pour-over kit', 38, 5], ['Gift box', 45, 4],
];
const branches = [['Harbour', 34], ['Old Town', 28], ['Station', 22], ['Hillside', 16]];
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const two = (n) => String(n).padStart(2, '0');

const rows = [];
const start = Date.UTC(2025, 0, 1);
for (let day = 0; day < 365; day++) {
  const date = new Date(start + day * 86400000);
  const month = date.getUTCMonth();
  const season = 1 + 0.35 * Math.cos(((month - 11) / 12) * 2 * Math.PI) + day / 900;
  const orders = Math.floor(season * 1.7 + random() * 1.8);
  for (let i = 0; i < orders; i++) {
    const [product, price] = weighted(products.map((p) => [p, p[0] === 'Cold brew bottle' ? p[2] * (month > 4 && month < 9 ? 2.6 : 0.6) : p[0] === 'Gift box' ? p[2] * (month > 9 ? 4 : 1) : p[2]]));
    const channel = weighted([['In store', 50], ['Online', 30 + day / 12], ['Wholesale', 9]]);
    const units = channel === 'Wholesale' ? 8 + Math.floor(random() * 18) : 1 + Math.floor(random() * random() * 5);
    const unit = channel === 'Wholesale' ? price * 0.8 : price;
    rows.push({ date, branch: weighted(branches), product, channel, units, unit, wait: channel === 'In store' ? 2 + random() * 6 : 24 + random() * 60, member: chance(0.42) });
  }
}

const writeDate = (d) => {
  const [y, m, day] = [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()];
  return weighted([[`${y}-${two(m + 1)}-${two(day)}`, 84], [`${two(day)}/${two(m + 1)}/${y}`, 11], [`${day} ${months[m]} ${y}`, 5]]);
};
const money = (n) => (n >= 1000 ? n.toLocaleString('en-US', { minimumFractionDigits: 2 }) : n.toFixed(2));
const rating = (r) => Math.max(1, Math.min(5, Math.round(4.7 - (r.channel === 'Online' ? (r.wait - 24) / 45 : 0) + (random() - 0.5) * 1.6)));

const lines = rows.map((r, i) => {
  let { branch, product, channel } = r;
  if (chance(0.05)) branch = pick([branch.toLowerCase(), branch.toUpperCase(), `${branch} `, ` ${branch}`]);
  if (chance(0.03)) product = product.toLowerCase();
  if (chance(0.05) && channel === 'In store') channel = 'in-store';
  const total = r.units * r.unit;
  return [
    `RO-${10001 + i}`,
    chance(0.004) ? '31/02/2025' : writeDate(r.date),
    chance(0.012) ? 'N/A' : branch,
    product,
    channel,
    chance(0.006) ? 'two' : String(r.units),
    `$${money(r.unit)}`,
    chance(0.015) ? '' : `$${money(total)}`,
    chance(0.3) ? pick(['', '', 'n/a', '-']) : String(rating(r)),
    r.member ? 'Yes' : 'No',
    '',
  ];
});
for (let i = 0; i < 14; i++) {
  const at = 20 + Math.floor(random() * (lines.length - 40));
  lines.splice(at + 1, 0, lines[at]);
}
lines.splice(300, 0, Array(11).fill(''));

const quote = (v) => (/[",\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);
const header = ['Order ID', 'Order date', 'Branch', 'Product', 'Channel', 'Units', 'Unit price', 'Order total', 'Rating', 'Member', 'Notes'];
const csv = [header, ...lines].map((l) => l.map(quote).join(',')).join('\n') + '\n';
writeFileSync(new URL('../src/samples/roastery-orders.csv', import.meta.url), csv);
console.log(`${lines.length} rows written`);
