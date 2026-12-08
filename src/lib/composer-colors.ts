// Fixed credits keep their color when the library is filtered or reordered.
export const COMPOSER_COLORS: Record<string, string> = {
  Mitsukiyo: '#83dbff',
  KARUT: '#ffbc80',
  Nor: '#c7a0ff',
  EmoCosine: '#ff94ca',
  Synthion: '#86f0c0',
  'Aiobahn +81': '#f6e398',
  Aiobahn: '#ded779',
  Airuei: '#8caaff',
  "YUC'e": '#ff888f',
  '7mai': '#91e1df',
  Unknown: '#a7b5cb',
};

export function composerColor(composer: string): string {
  return COMPOSER_COLORS[composer] ?? COMPOSER_COLORS.Unknown;
}

export const COMPOSER_GLOW_STOPS = Object.values(COMPOSER_COLORS).map((color, index) => ({
  id: `star-glow-${index}`,
  color,
}));

const GLOW_ID_BY_COLOR = new Map(COMPOSER_GLOW_STOPS.map(({ id, color }) => [color, id]));

export function composerGlowId(composer: string): string {
  return GLOW_ID_BY_COLOR.get(composerColor(composer)) ?? COMPOSER_GLOW_STOPS[COMPOSER_GLOW_STOPS.length - 1].id;
}
