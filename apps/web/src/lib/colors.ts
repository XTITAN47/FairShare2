/** Chart palette shared by groups, people and categories, readable with dark text on both themes. */
export const CHART_COLORS = ['#8E7DFF', '#F2A541', '#5EB8FF', '#FF7A9C', '#5EE0B5', '#C69CFF', '#FFD36E', '#7FD1E8'];

const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);

/** A stable colour per id, so a group or person looks the same on every screen. */
export function colorFor(id: string) {
    return CHART_COLORS[Math.abs(hash(id)) % CHART_COLORS.length]!;
}
