// Keeps a finished picture of every view on the graphics chip, in the light now chosen.

import { COLOURS, neededLayers } from "./light.js";

// Views being loaded before no more of that size are asked for.
const AT_ONCE = { small: 8, large: 2, finished: 4 };

export const viewName = (index, angles) => String(((index % angles) + angles) % angles).padStart(2, "0");

export class Lap {
  /** spare holds the room of frames that are no longer needed, by size, to be used again. */
  constructor({ painter, pictures, angles, closeUps, spare, changed, failed }) {
    Object.assign(this, { painter, pictures, angles, closeUps, spare, changed, failed });
    this.frames = { small: new Map(), large: new Map() };
    this.jobs = [];
    this.light = 0;
  }

  /**
   * Change the light, or the colours of the house. Frames made in the old ones no longer count.
   * ready is true if it comes already mixed. coat gives the painter what it needs to paint a view.
   */
  relight(gains, ready, coat) {
    this.gains = gains;
    this.coat = coat;
    this.sizes = ready ? ["finished"] : ["small", "large"];
    this.light += 1;
    this.stop();
  }

  stop() {
    [...this.jobs].forEach((job) => this.forget(job));
  }

  /** Use the room of another lap that is over, as there is not enough for two. */
  takeOver(other) {
    for (const [size, frames] of Object.entries(other.frames)) {
      this.spare[size].push(...[...frames.values()].map(({ surface }) => surface));
    }
  }

  fresh(view, size) {
    const frame = this.framesOf(size).get(view);
    return frame?.light === this.light ? frame.surface : undefined;
  }

  framesOf(size) {
    return size === "small" ? this.frames.small : this.frames.large;
  }

  best(view) {
    return this.fresh(view, "large") ?? this.fresh(view, "small");
  }

  /** The view in full, even if the light has changed since. */
  latest(view) {
    return this.best(view) ?? this.frames.large.get(view)?.surface;
  }

  /** The finished angle closest to this one, if there is any. */
  closest(index) {
    for (let off = 1; off <= this.angles / 2; off++) {
      const near = this.best(viewName(index - off, this.angles)) ?? this.best(viewName(index + off, this.angles));
      if (near) return near;
    }
    return undefined;
  }

  /** How much of the lap and the close-ups is ready in full, 0 to 1. */
  progress() {
    const views = this.order(0, 1);
    return views.filter((view) => this.fresh(view, "large")).length / views.length;
  }

  /** Every view: outwards from index, starting on the side the house is turning to, then the close-ups. */
  order(index, direction) {
    const angle = (_, i) => viewName(index + direction * (i % 2 ? (i + 1) / 2 : -i / 2), this.angles);
    return [...Array.from({ length: this.angles }, angle), ...this.closeUps];
  }

  /**
   * Finish loaded views while there are pixels left to send this frame, and ask for the next ones,
   * all of them small before any in full.
   * direction is 1 or -1, the way the house is turning.
   */
  work(index, direction, closeUp, pixels) {
    this.finish(pixels);
    const views = [...(closeUp ? [closeUp] : []), ...this.order(index, direction)];
    for (const size of this.sizes) {
      for (const view of views) {
        if (this.jobs.length >= AT_ONCE[size]) return;
        const ready = size === "small" ? this.best(view) : this.fresh(view, size);
        if (!ready && !this.jobs.some((job) => job.view === view && job.size === size)) this.start(view, size);
      }
    }
    if (!this.jobs.length) this.painter.release();
  }

  /** True while loaded pictures are waiting to be sent. */
  get busy() {
    return this.jobs.some((job) => job.images);
  }

  /** True while the pictures of a view are only partly sent. */
  get halfway() {
    return this.jobs.some((job) => job.sent);
  }

  start(view, size) {
    const layers = size === "finished" ? [size] : [...(this.coat ? COLOURS : []), ...neededLayers(this.gains)];
    const job = { view, size, layers, sent: 0 };
    this.jobs.push(job);
    Promise.allSettled(layers.map((layer) => this.pictures.load(layer, view, size))).then((results) => {
      const images = results.filter(({ value }) => value).map(({ value }) => value);
      const whole = images.length === layers.length;
      if (whole && this.jobs.includes(job)) {
        job.images = images;
        this.changed();
        return;
      }
      images.forEach((image) => image.close());
      this.forget(job);
      if (!whole) this.failed();
    });
  }

  forget(job) {
    job.images?.forEach((image) => image.close());
    this.jobs = this.jobs.filter((other) => other !== job);
  }

  finish(pixels) {
    let left = pixels;
    while (left > 0) {
      // One view at a time, because they all pass through the same textures.
      const job = this.jobs.find(({ sent }) => sent) ?? this.jobs.find(({ images }) => images);
      if (!job) return;
      const image = job.images[job.sent];
      if (job.size !== "finished") this.painter.load(job.layers[job.sent], image);
      left -= image.width * image.height;
      job.sent += 1;
      if (job.sent === job.layers.length) {
        const frames = this.framesOf(job.size);
        const spare = this.spare[job.size === "small" ? "small" : "large"];
        const surface = frames.get(job.view)?.surface ?? spare.pop() ?? this.painter.surface(image.width, image.height);
        if (job.size === "finished") this.painter.split(image, surface);
        else this.painter.bake(this.gains, surface, this.coat?.(job.view));
        frames.set(job.view, { surface, light: this.light });
        this.forget(job);
      }
    }
  }
}
