// The path of the sun, which sets at dusk, and of the moon that follows it.

const HOURS = [
  // height above the horizon, how steeply it climbs, and the colour of the sun or moon
  { height: 0.75, climb: -0.13, colour: [255, 247, 222] },
  { height: 0.5, climb: -0.46, colour: [255, 196, 104] },
  { height: 0, climb: 0, colour: [255, 132, 72] },
  { height: 0.79, climb: 0.58, colour: [226, 232, 244] },
];
const MOONRISE = 2.2;

function around(time) {
  const from = Math.min(Math.floor(time), HOURS.length - 2);
  return [HOURS[from], HOURS[from + 1], time - from];
}

/** Height above the horizon, 0 to 1, on a smooth line through the hours. */
export function height(time) {
  const [a, b, t] = around(time);
  const left = 1 - t;
  return (
    a.height * (1 + 2 * t) * left ** 2 + a.climb * t * left ** 2 + b.height * t ** 2 * (3 - 2 * t) - b.climb * t ** 2 * left
  );
}

export function colour(time) {
  const [a, b, t] = around(time);
  return a.colour.map((value, i) => Math.round(value + (b.colour[i] - value) * t)).join(" ");
}

/** How much of the disc is in shadow: none for the sun, most of it for the moon. */
export const shadow = (time) => Math.max(time - MOONRISE, 0) / (HOURS.length - 1 - MOONRISE);

/** The whole path as an SVG line, in a box of this size with the horizon along its lower edge. */
export function path(width, high) {
  const points = Array.from({ length: 61 }, (_, i) => `${(i * width) / 60} ${((1 - height(i / 20)) * high).toFixed(1)}`);
  return `M${points.join("L")}`;
}
