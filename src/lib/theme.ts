export interface ChartTheme {
  surface: string;
  ink: string;
  muted: string;
  grid: string;
  axis: string;
  other: string;
  neutral: string;
  /** Eight hues in a fixed order that keeps neighbours apart for colour-blind readers. */
  series: readonly string[];
  negative: readonly string[];
  positive: readonly string[];
}

export const LIGHT: ChartTheme = {
  surface: '#ffffff',
  ink: '#191919',
  muted: '#666666',
  grid: '#e7e7e7',
  axis: '#c2c2c2',
  other: '#9a9a9a',
  neutral: '#efefef',
  series: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'],
  negative: ['#f9d3d1', '#f3a6a3', '#ee7674', '#ec4647'],
  positive: ['#cce3fd', '#9dc8f7', '#6aabf1', '#257de0'],
};

export const DARK: ChartTheme = {
  surface: '#191919',
  ink: '#efefef',
  muted: '#9c9c9c',
  grid: '#303030',
  axis: '#474747',
  other: '#7d7d7d',
  neutral: '#383838',
  series: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
  negative: ['#54393a', '#7d4445', '#b25354', '#eb6263'],
  positive: ['#303f50', '#2f5275', '#316fb2', '#338ced'],
};

export const seriesColor = (theme: ChartTheme, slot: number) => (slot < 0 ? theme.other : theme.series[slot % theme.series.length]!);

/** Black or white, whichever reads better on a fill. */
export function inkOn(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  return 1.05 / (luminance + 0.05) >= (luminance + 0.05) / 0.05 ? '#ffffff' : '#0b0b0b';
}
