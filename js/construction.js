// Shows the house being built while the pictures load, and never holds them up.

import { fetchKept } from "./pictures.js";

export const STAGES = [
  "Foundations",
  "Ground floor",
  "Ground floor",
  "First floor",
  "First floor",
  "Roof",
  "Finishes",
  "Garden",
  "Lights on",
];
const LAST = STAGES.length - 1; // the app's own first picture, which is not loaded here
const OVERLAP = 0.3; // of a stage, for which it goes on after the next has begun
const END = LAST + 1 + OVERLAP;
// ms the drawing stays, and ms from the start of one stage to the next
const STEADY = { drawing: 2200, stage: 900 };
const HURRIED = { drawing: 350, stage: 140 }; // the fastest, when little is left to wait for
const LIGHTING = 600; // the same for the last stage, however little is left
const EASE = 400; // ms for the pace to settle
const OWN_SHARE = 0.07; // of the whole download, for the pictures of the building work

export class Construction {
  /** folder is where the pictures of the design are. */
  constructor({ painter, deps, folder, still }) {
    Object.assign(this, { painter, deps, folder, still });
    this.frames = [];
    this.loaded = false;
    this.drawing = 0; // how long the drawing has been up, as a share of its time
    this.position = -1; // the stage now begun, and how far the building has got towards the next
    this.speed = 0; // stages per ms
    this.elapsed = 0;
  }

  /** Settles when the pictures of the building work are ready, or cannot be had. */
  async load() {
    await Promise.allSettled(Array.from({ length: LAST }, (_, i) => this.loadStage(i)));
    this.loaded = true;
  }

  async loadStage(i) {
    // Nothing stands before the first stage, so it has no plan to rise by.
    const [view, plan] = await Promise.all([this.picture(`${i}-view`), i > 0 && this.picture(`${i}-rise`)]);
    const frame = this.painter.surface(view.width, view.height);
    this.painter.split(view, frame);
    view.close();
    if (plan) {
      this.painter.plan(plan, frame);
      plan.close();
    }
    this.frames[i] = frame;
  }

  async picture(name) {
    const response = await fetchKept(`${this.folder}building/${name}.webp`, this.deps);
    return this.deps.createImageBitmap(await response.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  }

  get stage() {
    return Math.min(Math.floor(this.position), LAST);
  }

  get name() {
    return STAGES[this.stage] ?? "Drawing the plans";
  }

  get done() {
    return this.position === END;
  }

  /** How far up a stage is, 0 to 1. */
  risen(stage) {
    return Math.min(Math.max((this.position - stage) / (1 + OVERLAP), 0), 1);
  }

  /** Go on building for some ms, at a pace that ends with the loading. hurry is for when nothing is left to wait for. */
  advance(elapsed, progress, hurry) {
    this.elapsed += elapsed;
    this.drawing += elapsed / (hurry ? HURRIED : STEADY).drawing;
    // Without any pictures of the building work the drawing stays until the house is ready.
    const first = this.frames.some(Boolean) ? 0 : LAST;
    if (this.still) {
      if (this.loaded && progress === 1) this.position = END;
      else if (this.loaded && !first) this.position = Math.max(progress * LAST, 0);
    } else if (this.position >= 0) this.build(elapsed, progress, hurry);
    else if (this.drawing >= 1 && this.loaded && (!first || progress === 1)) this.position = first;
  }

  build(elapsed, progress, hurry) {
    const left = LAST - this.position;
    const pace = progress === 1 ? this.finalPace(left, hurry) : left / this.wait(progress);
    this.speed += (Math.min(pace, 1 / HURRIED.stage) - this.speed) * (1 - Math.exp(-elapsed / EASE));
    // Until all is loaded, slow down towards the last stage and never quite reach it.
    const speed = progress === 1 ? this.speed : Math.min(this.speed, left / EASE);
    this.position = Math.min(this.position + speed * elapsed, END);
  }

  finalPace(left, hurry) {
    if (!hurry) return 1 / STEADY.stage;
    return 1 / (left > 0 ? HURRIED.stage : LIGHTING);
  }

  /** ms the rest of the loading should take, going by what has come so far. */
  wait(progress) {
    const loaded = OWN_SHARE + (1 - OWN_SHARE) * progress;
    if (loaded !== this.seen) {
      this.seen = loaded;
      this.expected = this.elapsed / loaded;
    }
    // The later a download is, the longer it may still take.
    return Math.max(this.expected - this.elapsed, (1 - loaded) * this.elapsed);
  }

  /** Draw the stages going up over the last one that stands. finished is the app's own first picture. */
  paint(finished, ...place) {
    if (this.stage < 0) return;
    const frames = this.frames.slice(0, LAST);
    frames[LAST] = finished;
    const begun = frames.map((frame, stage) => ({ frame, stage, risen: this.risen(stage) }));
    const shown = begun.filter(({ frame, stage }) => frame && stage <= this.stage);
    const standing = Math.max(shown.findLastIndex(({ risen }) => risen === 1), 0);
    shown.slice(standing).forEach(({ frame, stage, risen }, i) => {
      this.painter.drawFrame(frame, ...place, i ? risen : 1, i && stage < LAST ? "rising" : "plain");
    });
  }

  /** Give back the room the stages took. */
  clear() {
    this.frames.forEach((frame) => this.painter.drop(frame));
    this.frames = [];
  }
}
