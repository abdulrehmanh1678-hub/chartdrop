import { monthName } from './format';

export const BUCKETS = ['day', 'week', 'month', 'quarter', 'year'] as const;
export type Bucket = (typeof BUCKETS)[number];

const DAY = 86_400_000;

export function bucketStart(ms: number, bucket: Bucket): number {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  switch (bucket) {
    case 'day':
      return Math.floor(ms / DAY) * DAY;
    case 'week': {
      const day = Math.floor(ms / DAY);
      // 1 January 1970 was a Thursday; weeks here start on Monday.
      return (day - ((((day + 3) % 7) + 7) % 7)) * DAY;
    }
    case 'month':
      return Date.UTC(y, m, 1);
    case 'quarter':
      return Date.UTC(y, m - (m % 3), 1);
    case 'year':
      return Date.UTC(y, 0, 1);
  }
}

export function nextBucket(start: number, bucket: Bucket, by = 1): number {
  if (bucket === 'day') return start + DAY * by;
  if (bucket === 'week') return start + 7 * DAY * by;
  const d = new Date(start);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + { month: 1, quarter: 3, year: 12 }[bucket] * by, 1);
}

/** The finest bucket that still gives a readable line, at most about 60 points. */
export function autoBucket(min: number, max: number): Bucket {
  const days = (max - min) / DAY;
  return days <= 62 ? 'day' : days <= 200 ? 'week' : days <= 365 * 5 ? 'month' : days <= 365 * 15 ? 'quarter' : 'year';
}

export function bucketLabel(start: number, bucket: Bucket): string {
  const d = new Date(start);
  const y = d.getUTCFullYear();
  if (bucket === 'year') return String(y);
  if (bucket === 'quarter') return `Q${Math.floor(d.getUTCMonth() / 3) + 1} ${y}`;
  if (bucket === 'month') return `${monthName(start)} ${y}`;
  const day = `${d.getUTCDate()} ${monthName(start)} ${y}`;
  return bucket === 'week' ? `Week of ${day}` : day;
}

const TICK_STEPS: [Bucket, number][] = [
  ['day', 1], ['day', 2], ['week', 1], ['week', 2], ['month', 1], ['month', 2], ['month', 3], ['month', 6],
  ['year', 1], ['year', 2], ['year', 5], ['year', 10], ['year', 25], ['year', 50], ['year', 100],
];

/** Ticks on calendar boundaries. The year is written once, where it changes. */
export function timeTicks(min: number, max: number, most: number): { at: number; label: string }[] {
  for (const [bucket, by] of TICK_STEPS) {
    const span = { day: 1, week: 7, month: 30.4, quarter: 91, year: 365.25 }[bucket] * by * DAY;
    if ((max - min) / span > most) continue;
    let at = bucketStart(min, bucket);
    if (bucket === 'month') {
      const d = new Date(at);
      at = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - (d.getUTCMonth() % by), 1);
    } else if (bucket === 'year') {
      const y = new Date(at).getUTCFullYear();
      at = Date.UTC(y - (y % by), 0, 1);
    }
    const ticks: { at: number; label: string }[] = [];
    let year = NaN;
    for (; at <= max; at = nextBucket(at, bucket, by)) {
      if (at < min) continue;
      const y = new Date(at).getUTCFullYear();
      const day = bucket === 'day' || bucket === 'week' ? `${new Date(at).getUTCDate()} ` : '';
      const label = bucket === 'year' ? String(y) : `${day}${monthName(at)}${y === year ? '' : ` ${y}`}`;
      ticks.push({ at, label });
      year = y;
    }
    return ticks;
  }
  return [];
}
