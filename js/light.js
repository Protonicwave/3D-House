// Turns the controls into a brightness and colour for each rendered light layer.

export const SKIES = ["morning", "golden", "dusk"];
export const LAMPS = ["ceiling", "walls", "garden", "rooms"];
export const LAYERS = [...SKIES, ...LAMPS];

// Exposure in stops, and a colour balance, as a camera would set them at that hour.
// Night reuses the dusk sky, turned right down and slightly blue.
const HOURS = [
  { sky: "morning", stops: 0, balance: [1, 1, 1], level: 1 },
  { sky: "golden", stops: 0.3, balance: [1, 1, 1], level: 1 },
  { sky: "dusk", stops: 0.95, balance: [1.13, 0.98, 0.84], level: 1 },
  { sky: "dusk", stops: 1.9, balance: [0.75, 0.88, 1.1], level: 0.05 },
];
// The dusk sky is so blue that walls in its shade turn teal, so its colour is softened.
export const SATURATION = { dusk: 0.8 };
const WARM = [1.12, 0.93, 0.62];
const COOL = [0.87, 1.04, 1.41];

const mix = (a, b, t) => a + (b - a) * t;

/**
 * time runs 0 (morning) to 3 (night); warmth -1 (warm) to 1 (cool);
 * lamps maps each lamp group to its level, 0 to 1.
 */
export function layerGains(time, lamps, warmth) {
  const from = Math.min(Math.floor(time), HOURS.length - 2);
  const part = time - from;
  const gains = Object.fromEntries(LAYERS.map((name) => [name, [0, 0, 0]]));
  for (const [hour, share] of [[HOURS[from], 1 - part], [HOURS[from + 1], part]]) {
    hour.balance.forEach((balance, i) => {
      gains[hour.sky][i] += share * hour.level * 2 ** hour.stops * balance;
    });
  }
  const exposure = 2 ** mix(HOURS[from].stops, HOURS[from + 1].stops, part);
  const tint = (warmth < 0 ? WARM : COOL).map((value) => mix(1, value, Math.abs(warmth)));
  for (const name of LAMPS) gains[name] = tint.map((value) => value * lamps[name] * exposure);
  return gains;
}

/** The layers that add any light, so that the others need not be loaded. */
export function neededLayers(gains) {
  return LAYERS.filter((name) => gains[name].some((value) => value > 0));
}
