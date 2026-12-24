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
// ms the drawing stays, and ms for each stage to go up
const STEADY = { drawing: 2200, stage: 900 };
const HURRIED = { drawing: 350, stage: 140 }; // once everything has loaded

export class Construction {
  constructor({ painter, deps, still }) {
    Object.assign(this, { painter, deps, still });
    this.frames = [];
    this.stage = -1; // the drawing
    this.risen = 0; // how far up the stage is, 0 to 1
  }

  /** Settles when the pictures of the building work are ready, or cannot be had. */
  async load() {
    const last = STAGES.length - 1; // the app's own first picture, which is not loaded here
    await Promise.allSettled(Array.from({ length: last }, (_, i) => this.loadStage(i)));
  }

  async loadStage(i) {
    const response = await fetchKept(`pictures/building/${i}.webp`, this.deps);
    const image = await this.deps.createImageBitmap(await response.blob(), {
      colorSpaceConversion: "none",
      premultiplyAlpha: "none",
    });
    this.frames[i] = this.painter.surface(image.width, image.height);
    this.painter.split(image, this.frames[i]);
    image.close();
  }

  get name() {
    return STAGES[this.stage] ?? "Drawing the plans";
  }

  get done() {
    return this.stage === STAGES.length - 1 && this.risen === 1;
  }

  /** Go on building for some ms, as far as the loading allows. hurry is for when nothing is left to wait for. */
  advance(elapsed, progress, hurry) {
    const pace = hurry ? HURRIED : STEADY;
    this.risen = this.still ? 1 : Math.min(this.risen + elapsed / (this.stage < 0 ? pace.drawing : pace.stage), 1);
    while (this.risen === 1 && this.next(progress) > this.stage) {
      this.stage = this.next(progress);
      this.risen = this.still ? 1 : 0;
    }
  }

  /** The stage to build next, or the present one if it has to wait. */
  next(progress) {
    const last = STAGES.length - 1;
    const loaded = (stage) => (stage === last ? progress === 1 : this.frames[stage] && progress >= stage / last);
    const ahead = STAGES.map((_, stage) => stage).filter((stage) => stage > this.stage && loaded(stage));
    return (this.still ? ahead.at(-1) : ahead[0]) ?? this.stage;
  }

  /** Draw the stage going up over the one before. finished is the app's own first picture. */
  paint(finished, ...place) {
    if (this.stage < 0) return;
    const { painter, frames, stage, risen } = this;
    const last = stage === STAGES.length - 1;
    const under = frames.slice(0, stage).findLast(Boolean);
    if (under) painter.drawFrame(under, ...place, 1, "plain");
    painter.drawFrame(last ? finished : frames[stage], ...place, under ? risen : 1, last || !under ? "plain" : "rising");
  }

  /** Give back the room the stages took. */
  clear() {
    this.frames.forEach((frame) => this.painter.drop(frame));
    this.frames = [];
  }
}
