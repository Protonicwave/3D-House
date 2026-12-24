// Connects the controls and gestures to the pictures and the painter.

import { Construction } from "./construction.js";
import { Lap, viewName } from "./lap.js";
import { COLOURS, LAMPS, LAYERS, layerGains, neededLayers } from "./light.js";
import { Live } from "./live.js";
import { Mixer } from "./mixer.js";
import { Panel } from "./panel.js";
import { Pictures, fetchKept } from "./pictures.js";
import { slide } from "./slide.js";
import { Turn } from "./turn.js";
import { Walk } from "./walk.js";

const OPENING = 0.028; // speed of a short, slow turn towards the front door, to show that the house turns
const FADE = 320; // ms for a lamp to come up, like a dimmer
const TAP = { distance: 8, time: 300 };
const REST = 100; // ms on one view, or in one light, before working on it in full
const SHARPEN = 200; // ms for the sharp picture to fade in
const SWEEP = { least: 500, hour: 250 }; // ms for the sun to reach another hour, and more for each hour between
const FOOT = 74; // how far the house stands above the bottom of the screen, clear of the dock, in screen points
const LIFTS = { views: 118, colours: 118, mixer: 108, lights: 66 }; // and how much further while one of these is open
const LIFTING = 90; // ms for about two thirds of the way
// Pixels sent to the graphics chip in one frame. The last picture sent may run over.
const SEND = 2e6;
const SEND_AT_REST = 1e7;
const SAVED = "ghar-saved-4"; // changed when there are more pictures to save

export class App {
  constructor({ window, painter, facts, deps }) {
    this.window = window;
    this.document = window.document;
    this.painter = painter;
    this.deps = deps;
    this.megabytes = facts.megabytes;
    this.schemes = facts.schemes;
    this.boxes = facts.boxes;
    this.picture = { width: facts.size[0], height: facts.size[1] };
    this.turn = new Turn(facts.angles, this.picture);
    this.walk = new Walk(this.turn, facts.closeUps);
    const closeUps = Object.keys(facts.closeUps);
    this.pictures = new Pictures(deps, facts);
    const shared = {
      painter,
      pictures: this.pictures,
      changed: () => this.refresh(),
      failed: () => this.fail(),
    };
    this.lap = new Lap({ ...shared, angles: facts.angles, closeUps });
    this.live = new Live(shared);
    this.time = 2;
    this.scheme = "original";
    this.lamps = Object.fromEntries(LAMPS.map((lamp) => [lamp, 1]));
    this.levels = { ...this.lamps };
    this.pointers = new Map();
    this.still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.canvas = this.find("#house");
    this.notice = this.find("#notice");
    const looks = { original: facts.original, ...facts.schemes };
    this.mixer = new Mixer(this.document, looks, deps.storage, () => this.dress("own"));
    this.panel = new Panel(this.document, () => this.refresh());
    this.pending = false;
    this.last = 0;
    this.lift = 0;
    this.viewSince = 0;
    this.lightSince = 0;
  }

  find(selector) {
    return this.document.querySelector(selector);
  }

  start() {
    this.window.addEventListener("resize", () => this.resize());
    this.canvas.addEventListener("webglcontextlost", () => this.window.location.reload());
    this.showSaved();
    this.listen();
    this.relight();
    this.build();
    this.resize();
  }

  /** Show the house being built, from the drawing on. replay is for when everything is already here. */
  async build(replay = false) {
    this.building = true;
    this.replay = replay;
    this.ready = replay;
    this.shownView = undefined;
    this.document.body.classList.remove("opened", "quiet");
    this.find("#controls").setAttribute("inert", "");
    const { painter, deps, still } = this;
    this.construction = new Construction({ painter, deps, still });
    this.refresh();
    await this.construction.load();
    // The pictures of the building work come first, so that there is something to watch.
    this.ready = true;
    this.refresh();
  }

  watchAgain() {
    this.look("spin", true);
    this.turn.position = 0;
    // A new address, because a drawing that has been shown does not draw itself again.
    this.find("#drawing").src = `pictures/blueprint.svg?${this.last}`;
    this.build(true);
  }

  /** The house stands and everything needed to turn it is ready: hand it over. */
  open() {
    this.building = false;
    this.construction.clear();
    this.notice.textContent = "";
    this.document.body.classList.add("opened");
    this.find("#controls").removeAttribute("inert");
    if (!this.still) this.turn.speed = OPENING;
    this.deps.keepApp();
    this.keepLights();
  }

  /** Quietly have every other light on the phone, starting with the views nearest to where the house will rest. */
  async keepLights() {
    if (!this.deps.caches) return;
    const views = this.lap.order(this.turn.landing, 1);
    // One that is missing is asked for again when it is needed.
    const { pictures } = this;
    await pictures.keep([...pictures.lights(views), ...pictures.colours(views)], 2, () => {}).catch(() => {});
  }

  // Drawing

  refresh() {
    if (this.pending) return;
    this.pending = true;
    this.window.requestAnimationFrame((now) => this.frame(now));
  }

  /** The light the controls ask for, which the lamps on show may still be fading towards. */
  relight() {
    // Hold the house still, because the new light shows first on the view at rest.
    this.turn.step(0);
    this.gains = layerGains(this.time, this.lamps);
    const { time, lamps, coat } = this;
    this.lap.relight(this.gains, time === 2 && !coat && LAMPS.every((lamp) => lamps[lamp] === 1), coat);
    this.relit = true;
    this.refresh();
  }

  /** What the painter needs to paint a view in the colours chosen, or nothing for the house as it was designed. */
  get coat() {
    const chosen = this.scheme === "own" ? this.mixer.look : this.schemes[this.scheme];
    return chosen && ((view) => ({ ...chosen, box: this.boxes[view] }));
  }

  /** The pictures that the view at rest needs in the light and colours given. */
  needed(gains) {
    return [...(this.coat ? COLOURS : []), ...neededLayers(gains)];
  }

  get view() {
    const { near, depth } = this.walk;
    return depth === 1 ? near : this.angle;
  }

  /** The name of the angle the house is turned to. */
  get angle() {
    return viewName(this.turn.view, this.turn.angles);
  }

  frame(now) {
    this.pending = false;
    // The first frame after a rest has no meaningful time since the last one.
    const elapsed = Math.min(now - this.last, 50);
    this.last = now;
    if (this.building) this.workOnSite(elapsed);
    else this.showHouse(now, elapsed);
  }

  /** One frame of the building work, which keeps step with the loading. */
  workOnSite(elapsed) {
    const { construction, lap } = this;
    // One picture a frame, so that sending them does not make the building work stutter.
    if (this.ready) lap.work(0, 1, null, SEND);
    const progress = lap.latest("00") ? (this.replay ? 1 : lap.progress()) : 0;
    if (!this.failed) construction.advance(elapsed, progress, progress === 1 && !this.replay);
    if (!this.failed) this.notice.textContent = construction.name;
    this.paint();
    if (construction.done) this.open();
    this.refresh();
  }

  showHouse(now, elapsed) {
    if (this.sweep) this.sweepTime(elapsed);
    if (this.walk.moving) this.walk.advance(elapsed);
    else if (this.turn.moving && !this.pointers.size) this.turn.glide(elapsed);
    const lifting = this.raise(elapsed);
    const fading = this.fadeLamps(elapsed);
    const waiting = this.prepare(now, fading);
    const sharpening = this.sharpen(elapsed);
    this.paint();
    if (this.turn.moving || this.walk.moving || this.sweep || lifting || fading || waiting || sharpening) this.refresh();
  }

  /** Move the house up out of the way of what is open. True while it is on its way. */
  raise(elapsed) {
    const goal = LIFTS[this.panel.part] ?? 0;
    this.lift = goal + (this.lift - goal) * (this.still ? 0 : Math.exp(-elapsed / LIFTING));
    if (Math.abs(this.lift - goal) < 0.5) this.lift = goal;
    this.turn.foot = (FOOT + this.lift) * this.ratio;
    return this.lift !== goal;
  }

  /** Load and send what the view needs. True if there is more to do without waiting for a download. */
  prepare(now, fading) {
    const { live, lap, turn, walk, view } = this;
    if (view !== this.lastView) {
      this.lastView = view;
      this.viewSince = now;
    }
    const rested = this.relit || live.view === view || now - this.viewSince >= REST;
    if (this.relit) {
      this.relit = false;
      this.lightSince = now;
    }
    const resting = rested && !walk.moving;
    const steady = now - this.lightSince >= REST;
    const moving = turn.moving || walk.moving || fading || this.pointers.size > 0;
    let left = moving ? SEND : SEND_AT_REST;
    if (resting) {
      live.follow(view);
      // This light first, then any other the controls may ask for.
      const needed = this.needed(this.gains);
      live.ask(live.has(needed) ? LAYERS : needed);
      left = live.send(left);
    }
    if (steady) lap.work(turn.landing, turn.speed < 0 ? -1 : 1, walk.goal, left);
    return !resting || !steady || live.waiting.length > 0 || lap.busy;
  }

  /** Fade the sharp picture in over the finished frame. True while it is fading. */
  sharpen(elapsed) {
    const { live } = this;
    if (live.view !== this.view || !live.has(this.needed(this.gains))) return false;
    live.opacity = Math.min(live.opacity + (this.still ? 1 : elapsed / SHARPEN), 1);
    return live.opacity < 1;
  }

  fadeLamps(elapsed) {
    const step = this.still ? 1 : elapsed / FADE;
    let fading = false;
    for (const lamp of LAMPS) {
      const gap = this.lamps[lamp] - this.levels[lamp];
      this.levels[lamp] += Math.sign(gap) * Math.min(Math.abs(gap), step);
      fading ||= this.levels[lamp] !== this.lamps[lamp];
    }
    return fading;
  }

  paint() {
    if (this.building) this.paintSite();
    else if (this.walk.near && this.walk.depth < 1) this.paintWalk();
    else this.paintView();
  }

  paintSite() {
    const { construction, turn, lap } = this;
    construction.paint(lap.latest("00"), turn.corner, turn.scale, this.picture, turn.stage);
    this.find("#opening").classList.toggle("done", construction.stage >= 0);
  }

  paintWalk() {
    const { lap, turn, painter, walk, angle } = this;
    const { spin, closeUp, opacity } = walk.places();
    painter.drawFrame(lap.latest(angle), spin.corner, spin.scale, this.picture, turn.stage, 1, "plain");
    painter.drawFrame(lap.latest(walk.near), closeUp.corner, closeUp.scale, this.picture, turn.stage, opacity, "soft");
    this.shownView = angle;
  }

  paintView() {
    const { live, lap, turn, painter, view } = this;
    const gains = layerGains(this.time, this.levels);
    const place = [turn.corner, turn.scale, this.picture, turn.stage];
    const exact = lap.best(view);
    const complete = live.view === view && live.has(this.needed(gains));
    if (complete && !exact) live.opacity = 1;
    // A view already on show stays there until it is ready in the new light.
    const standIn = view === this.angle && this.shownView !== view ? lap.closest(turn.view) : undefined;
    const frame = exact ?? standIn ?? lap.latest(view);
    const mixing = complete && live.opacity > 0;
    if (!mixing || live.opacity < 1) painter.drawFrame(frame, ...place, 1, "plain");
    if (mixing) painter.draw(gains, ...place, live.opacity, this.coat?.(view));
    if (mixing || exact) this.shownView = view;
  }

  fail() {
    if (!this.building) return;
    this.failed = true;
    this.notice.textContent = "The pictures could not be loaded. Check the connection, then open the app again.";
  }

  // Controls

  listen() {
    const { canvas } = this;
    canvas.addEventListener("pointerdown", (event) => this.press(event));
    canvas.addEventListener("pointermove", (event) => this.move(event));
    canvas.addEventListener("pointerup", (event) => this.release(event));
    canvas.addEventListener("pointercancel", (event) => this.release(event));
    canvas.addEventListener("wheel", (event) => this.wheel(event), { passive: false });
    canvas.addEventListener("keydown", (event) => this.key(event));
    for (const button of this.document.querySelectorAll("[data-view]")) {
      button.addEventListener("click", () => this.look(button.dataset.view));
    }
    for (const button of this.document.querySelectorAll("[data-scheme]")) {
      button.addEventListener("click", () => this.dress(button.dataset.scheme));
    }
    this.find("#own").addEventListener("click", () => {
      this.mixer.start(this.scheme);
      this.dress("own");
    });
    for (const button of this.document.querySelectorAll("[data-light]")) {
      button.addEventListener("click", () => this.toggle(button));
    }
    for (const button of this.document.querySelectorAll("[data-time]")) {
      button.addEventListener("click", () => this.moveTo(Number(button.dataset.time)));
    }
    slide(this.find(".arc"), this.find("#time"), (time) => {
      this.sweep = null;
      this.setTime(time);
    });
    this.find("#save").addEventListener("click", () => this.save());
    this.find("#replay").addEventListener("click", () => this.watchAgain());
    this.panel.showTime(this.time);
  }

  resize() {
    const ratio = Math.min(this.window.devicePixelRatio, 3);
    const box = this.canvas.getBoundingClientRect();
    this.ratio = ratio;
    this.canvas.width = Math.round(box.width * ratio);
    this.canvas.height = Math.round(box.height * ratio);
    this.turn.resize(this.canvas.width, this.canvas.height);
    this.turn.foot = (FOOT + this.lift) * ratio;
    this.placeDrawing();
    // Resizing clears the canvas, so draw again before the browser shows it empty.
    this.paint();
  }

  /** Lay the drawing exactly over the pictures that follow it. */
  placeDrawing() {
    const { corner, scale } = this.turn;
    const { style } = this.find("#drawing");
    const { width, height } = this.picture;
    const box = { left: corner.x, top: corner.y, width: width * scale, height: height * scale };
    for (const [side, value] of Object.entries(box)) style[side] = `${value / this.ratio}px`;
  }

  setTime(time) {
    this.time = time;
    this.panel.showTime(time);
    this.relight();
  }

  /** Let the sun travel to another hour. */
  moveTo(time) {
    const { least, hour } = SWEEP;
    const length = this.still ? 0 : least + hour * Math.abs(time - this.time);
    this.sweep = { from: this.time, to: time, length, gone: 0 };
    this.refresh();
  }

  sweepTime(elapsed) {
    const { sweep } = this;
    sweep.gone += elapsed;
    const t = sweep.gone < sweep.length ? sweep.gone / sweep.length : 1;
    if (t === 1) this.sweep = null;
    this.setTime(sweep.from + (sweep.to - sweep.from) * t * t * (3 - 2 * t));
  }

  toggle(button) {
    const { light } = button.dataset;
    this.lamps[light] = 1 - this.lamps[light];
    button.setAttribute("aria-pressed", String(this.lamps[light] === 1));
    this.relight();
  }

  /** Show the house in other colours: a scheme, the original, or his own mix. */
  dress(scheme) {
    this.scheme = scheme;
    this.panel.press("scheme", scheme);
    this.find("#own").setAttribute("aria-pressed", String(scheme === "own"));
    this.relight();
  }

  look(view, atOnce = this.still) {
    this.panel.press("view", view);
    this.walk.go(view === "spin" ? null : view, atOnce);
    this.refresh();
  }

  /** A tap on the house puts away what is open, or else hides all the controls. */
  quiet() {
    if (this.panel.busy) this.panel.open(null);
    else this.document.body.classList.toggle("quiet");
  }

  // Gestures, in screen pixels

  point(event) {
    const box = this.canvas.getBoundingClientRect();
    return { x: (event.clientX - box.left) * this.ratio, y: (event.clientY - box.top) * this.ratio, time: event.timeStamp };
  }

  press(event) {
    if (this.building) return;
    this.canvas.setPointerCapture(event.pointerId);
    this.pointers.set(event.pointerId, this.point(event));
    this.turn.hold();
    this.tap = this.pointers.size === 1 ? this.point(event) : null;
    this.refresh();
  }

  move(event) {
    const before = this.pointers.get(event.pointerId);
    if (!before) return;
    const now = this.point(event);
    if (this.tap && Math.hypot(now.x - this.tap.x, now.y - this.tap.y) > TAP.distance * this.ratio) this.tap = null;
    this.pointers.set(event.pointerId, now);
    if (this.walk.moving) return;
    if (this.pointers.size === 2) this.pinch(event.pointerId, before, now);
    else if (this.turn.zoom > 1) this.turn.pan(now.x - before.x, now.y - before.y);
    else if (!this.walk.goal) this.turn.drag(now.x - before.x, now.time - before.time);
    this.refresh();
  }

  pinch(id, before, now) {
    const [other] = [...this.pointers].filter(([key]) => key !== id).map(([, point]) => point);
    const apart = (point) => Math.hypot(point.x - other.x, point.y - other.y);
    this.turn.pan((now.x - before.x) / 2, (now.y - before.y) / 2);
    this.turn.zoomAt(apart(now) / Math.max(apart(before), 1), (now.x + other.x) / 2, (now.y + other.y) / 2);
  }

  release(event) {
    const last = this.pointers.get(event.pointerId);
    this.pointers.delete(event.pointerId);
    if (this.tap && event.type === "pointerup" && event.timeStamp - this.tap.time < TAP.time) this.quiet();
    this.tap = null;
    // A finger that rested before lifting should not send the house spinning.
    if (!last || event.timeStamp - last.time > 80 || this.still) this.turn.step(0);
    this.refresh();
  }

  wheel(event) {
    event.preventDefault();
    if (this.building || this.walk.moving) return;
    const { x, y } = this.point(event);
    this.turn.zoomAt(Math.exp(-event.deltaY / 400), x, y);
    this.refresh();
  }

  key(event) {
    const middle = [this.canvas.width / 2, this.canvas.height / 2];
    const actions = {
      ArrowLeft: () => this.step(-1),
      ArrowRight: () => this.step(1),
      "+": () => this.turn.zoomAt(1.25, ...middle),
      "=": () => this.turn.zoomAt(1.25, ...middle),
      "-": () => this.turn.zoomAt(0.8, ...middle),
      Enter: () => this.quiet(),
    };
    if (this.building || !actions[event.key]) return;
    event.preventDefault();
    if (!this.walk.moving) actions[event.key]();
    this.refresh();
  }

  step(angles) {
    if (!this.walk.goal) this.turn.step(angles);
  }

  // Offline

  showSaved() {
    const button = this.find("#save");
    const saved = this.deps.storage.getItem(SAVED) === "yes";
    button.disabled = saved || !this.deps.caches;
    button.hidden = !this.deps.caches;
    button.textContent = saved ? "Saved on this phone" : `Save for offline, ${this.megabytes} MB`;
  }

  async save() {
    const button = this.find("#save");
    button.disabled = true;
    try {
      await this.window.navigator.storage?.persist?.();
      const { pictures } = this;
      const views = this.lap.order(0, 1);
      await pictures.keep([...pictures.opening, ...pictures.lights(views), ...pictures.colours(views)], 6, (done) => {
        button.textContent = `Saving ${Math.floor(done * 100)}%`;
      });
      this.deps.storage.setItem(SAVED, "yes");
      this.showSaved();
    } catch {
      button.disabled = false;
      button.textContent = "Saving stopped. Try again";
    }
  }
}

/** The look picture as raw pixels, untouched by the browser's own colour handling. */
export async function lookPixels(deps, document) {
  const response = await fetchKept("pictures/look.png", deps);
  const image = await deps.createImageBitmap(await response.blob(), { colorSpaceConversion: "none" });
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.drawImage(image, 0, 0);
  return context.getImageData(0, 0, image.width, image.height).data;
}
