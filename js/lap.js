// Keeps a finished picture of every angle on the graphics chip, in the light now chosen.

import { neededLayers } from "./light.js";

export const AHEAD = 10; // angles kept at medium size, each way
const AT_ONCE = { small: 8, medium: 2 }; // angles being loaded before no more of that size are asked for

export const viewName = (index, angles) => String(((index % angles) + angles) % angles).padStart(2, "0");

export class Lap {
  constructor({ painter, pictures, angles, closeUps, changed, failed }) {
    Object.assign(this, { painter, pictures, angles, closeUps, changed, failed });
    this.frames = { small: new Map(), medium: new Map() };
    this.jobs = [];
    this.light = 0;
  }

  /** Change the light. Frames made in the old light no longer count. */
  relight(gains) {
    this.gains = gains;
    this.light += 1;
    [...this.jobs].forEach((job) => this.forget(job));
  }

  fresh(view, size) {
    const frame = this.frames[size].get(view);
    return frame?.light === this.light ? frame.surface : undefined;
  }

  best(view) {
    return this.fresh(view, "medium") ?? this.fresh(view, "small");
  }

  /** The finished angle closest to this one, if there is any. */
  closest(index) {
    for (let off = 1; off <= this.angles / 2; off++) {
      const near = this.best(viewName(index - off, this.angles)) ?? this.best(viewName(index + off, this.angles));
      if (near) return near;
    }
    return undefined;
  }

  /** How much is ready, 0 to 1, of the whole lap and of the first medium angles from index onwards. */
  progress(index, count) {
    const names = (length, from) => Array.from({ length }, (_, i) => viewName(from + i, this.angles));
    const ready = [
      ...names(this.angles, 0).map((view) => this.fresh(view, "small")),
      ...names(count, index).map((view) => this.fresh(view, "medium")),
    ];
    return ready.filter(Boolean).length / ready.length;
  }

  /**
   * Finish loaded angles while there are pixels left to send this frame, and ask for the next ones.
   * direction is 1 or -1, the way the house is turning.
   */
  work(index, direction, closeUp, pixels) {
    const angle = (off) => viewName(index + off * direction, this.angles);
    const steps = Array.from({ length: AHEAD }, (_, i) => i + 1);
    const near = [0, ...steps, ...steps.map((off) => -off)].map(angle);
    this.finish(near, pixels);

    const wishes = [
      ...(closeUp ? [[closeUp, "small"]] : []),
      ...Array.from({ length: this.angles }, (_, i) => [angle(i % 2 ? (i + 1) / 2 : -i / 2), "small"]),
      ...near.map((view) => [view, "medium"]),
      ...this.closeUps.map((view) => [view, "small"]),
    ];
    for (const [view, size] of wishes) {
      if (this.jobs.length >= AT_ONCE[size]) break;
      if (!this.fresh(view, size) && !this.jobs.some((job) => job.view === view && job.size === size)) this.start(view, size);
    }
  }

  /** True while loaded pictures are waiting to be sent. */
  get busy() {
    return this.jobs.some((job) => job.images);
  }

  start(view, size) {
    const layers = neededLayers(this.gains);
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

  finish(near, pixels) {
    let left = pixels;
    while (left > 0) {
      // One angle at a time, because they all pass through the same textures.
      const job = this.jobs.find(({ sent }) => sent) ?? this.jobs.find(({ images }) => images);
      if (!job) return;
      if (job.size === "medium" && !near.includes(job.view)) {
        this.forget(job);
        continue;
      }
      const image = job.images[job.sent];
      this.painter.load(job.layers[job.sent], image);
      left -= image.width * image.height;
      job.sent += 1;
      if (job.sent === job.layers.length) {
        const surface = this.surfaceFor(job, near);
        this.painter.bake(this.gains, surface);
        this.frames[job.size].set(job.view, { surface, light: this.light });
        this.forget(job);
      }
    }
  }

  /** Somewhere to put a finished angle, reusing a medium one that is no longer near. */
  surfaceFor({ view, size, images }, near) {
    const frames = this.frames[size];
    const used = frames.get(view);
    if (used) return used.surface;
    if (size === "medium" && frames.size === near.length) {
      const far = [...frames.keys()].find((name) => !near.includes(name));
      const { surface } = frames.get(far);
      frames.delete(far);
      return surface;
    }
    return this.painter.surface(images[0].width, images[0].height);
  }
}
