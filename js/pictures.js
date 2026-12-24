// Loads the rendered pictures, which come several to a file, and keeps the files on the phone.

import { COLOURS, LAYERS } from "./light.js";

export const STORE = "ghar-pictures-2";
const OPEN = 4; // files kept open besides the small ones

/** Fetch a file, from this phone if it is already saved here. */
export async function fetchKept(url, { caches, fetch }) {
  const store = await caches?.open(STORE);
  const kept = await store?.match(url);
  if (kept) return kept;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  await store?.put(url, response.clone());
  return response;
}

/** Cut a file made by house3d/packs.py back into its pictures. */
export async function unpack(file) {
  const number = async (at) => new DataView(await file.slice(at * 4, at * 4 + 4).arrayBuffer()).getUint32(0, true);
  const count = await number(0);
  const sizes = await Promise.all(Array.from({ length: count }, (_, i) => number(i + 1)));
  let end = (count + 1) * 4;
  return sizes.map((size) => file.slice(end, (end += size), "image/webp"));
}

const finishedUrl = (group) => `pictures/finished/${group}.pack`;
const smallUrl = (layer) => `pictures/small/${layer}.pack`;
const viewUrl = (view) => `pictures/views/${view}.pack`;
const coloursUrl = (view) => `pictures/colours/${view}.pack`;

/** Loads decoded pictures. Whoever asks for one closes it. */
export class Pictures {
  /** views lists every view in the order they were packed; group is how many finished ones share a file. */
  constructor(deps, { views, group }) {
    Object.assign(this, { deps, views, group });
    this.groups = Math.ceil(views.length / group);
    this.fetching = new Map();
    this.open = new Map();
  }

  /** size is "small" or "large", or "finished" for the picture already mixed for the light the app opens in. */
  async load(layer, view, size) {
    const place = this.views.indexOf(view);
    const [url, index] = {
      finished: [finishedUrl(Math.floor(place / this.group)), place % this.group],
      small: [smallUrl(layer), place],
      large: COLOURS.includes(layer) ? [coloursUrl(view), COLOURS.indexOf(layer)] : [viewUrl(view), LAYERS.indexOf(layer)],
    }[size];
    const opening = this.parts(url);
    const next = Math.floor(place / this.group) + 1;
    // Have the next file on its way before this one is used up. If that fails, it is asked for again in its turn.
    if (size === "finished" && next < this.groups) this.parts(finishedUrl(next)).catch(() => {});
    const parts = await opening;
    return this.deps.createImageBitmap(parts[index], { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  }

  parts(url) {
    if (!this.open.has(url)) {
      const parts = this.file(url).then(unpack);
      this.open.set(url, parts);
      parts.catch(() => this.open.delete(url));
      // Every change of light needs the small ones again, and together they take only a few megabytes.
      const others = [...this.open.keys()].filter((key) => !key.startsWith("pictures/small/"));
      if (others.length > OPEN) this.open.delete(others[0]);
    }
    return this.open.get(url);
  }

  /** One download, however many ask for the file while it runs. */
  file(url) {
    if (!this.fetching.has(url)) {
      const file = fetchKept(url, this.deps).then((response) => response.blob());
      this.fetching.set(url, file);
      const done = () => this.fetching.delete(url);
      file.then(done, done);
    }
    return this.fetching.get(url);
  }

  /** The files the app opens with. */
  get opening() {
    return Array.from({ length: this.groups }, (_, i) => finishedUrl(i));
  }

  /** The files for every other light: the first view in full, all of them small, then the rest in full. */
  lights([first, ...rest]) {
    return [viewUrl(first), ...LAYERS.map(smallUrl), ...rest.map(viewUrl)];
  }

  /** The files for painting the house, the small ones first. */
  colours(views) {
    return [...COLOURS.map(smallUrl), ...views.map(coloursUrl)];
  }

  /** Have the files on the phone, a few at a time, reporting how many are done. */
  async keep(urls, atOnce, report) {
    const queue = [...urls];
    let done = 0;
    let failed = false;
    const worker = async () => {
      while (queue.length && !failed) {
        try {
          await this.file(queue.shift());
        } catch (error) {
          failed = true;
          throw error;
        }
        done += 1;
        if (!failed) report(done / urls.length);
      }
    };
    await Promise.all(Array.from({ length: atOnce }, worker));
  }
}

/** A createImageBitmap that shares the work between workers running decode.js. */
export function decoder(workers) {
  const waiting = new Map();
  let count = 0;
  for (const worker of workers) {
    worker.onmessage = ({ data: { id, image, error } }) => {
      const { resolve, reject } = waiting.get(id);
      waiting.delete(id);
      if (error) reject(new Error(error));
      else resolve(image);
    };
  }
  return (blob, options) =>
    new Promise((resolve, reject) => {
      count += 1;
      waiting.set(count, { resolve, reject });
      workers[count % workers.length].postMessage({ id: count, blob, options });
    });
}
