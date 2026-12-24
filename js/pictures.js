// Loads the rendered pictures, and can store them all for offline use.

export const STORE = "ghar-pictures-1";
const AT_ONCE = 6;

/** size is "small", "medium" or "large". */
export const pictureUrl = (layer, view, size) =>
  `pictures/${size === "large" ? "" : `${size}/`}${layer}/${view}.webp`;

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

/** Loads decoded pictures. Whoever asks for one closes it. */
export class Pictures {
  constructor(deps) {
    this.deps = deps;
    this.files = new Map();
  }

  async load(layer, view, size) {
    const url = pictureUrl(layer, view, size);
    const file = this.files.get(url) ?? (await (await fetchKept(url, this.deps)).blob());
    // Every change of light needs all the small files again, and together they take only a few megabytes.
    if (size === "small") this.files.set(url, file);
    return this.deps.createImageBitmap(file, { colorSpaceConversion: "none", premultiplyAlpha: "none" });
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

/** Fetch every url into the store, a few at a time, reporting how many are done. */
export async function keepAll(urls, deps, report) {
  const queue = [...urls];
  let done = 0;
  let failed = false;
  const worker = async () => {
    while (queue.length && !failed) {
      try {
        await fetchKept(queue.shift(), deps);
      } catch (error) {
        failed = true;
        throw error;
      }
      done += 1;
      if (!failed) report(done, urls.length);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
}
