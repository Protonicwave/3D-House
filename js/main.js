// Connects the controls and gestures to the pictures and the painter.

import { Lap, viewName } from "./lap.js";
import { LAMPS, LAYERS, SKIES, layerGains, neededLayers } from "./light.js";
import { Live } from "./live.js";
import { Pictures, fetchKept, keepAll, pictureUrl } from "./pictures.js";
import { Turn } from "./turn.js";
import { Walk } from "./walk.js";

const OPENING = { from: -6, speed: 0.028 }; // a slow turn that comes to rest on the front
const FADE = 320; // ms for a lamp to come up, like a dimmer
const TAP = { distance: 8, time: 300 };
const REST = 100; // ms on one view, or in one light, before working on it in full
const SHARPEN = 200; // ms for the sharp picture to fade in
const LIGHT_UP = 700; // ms for the loading screen to light the house, at the quickest
const LIGHTING_ORDER = ["rooms", "ceiling", "walls", "garden"]; // on the loading screen
// Pixels sent to the graphics chip in one frame. The last picture sent may run over.
const SEND = 2e6;
const SEND_AT_REST = 1e7;
const SAVED = "ghar-saved-2"; // changed when there are more pictures to save

export function allPictures(angles, closeUps) {
  const views = [...Array(angles).keys()].map((view) => viewName(view, angles)).concat(closeUps);
  const urls = (size) => LAYERS.flatMap((layer) => views.map((view) => pictureUrl(layer, view, size)));
  return { small: urls("small"), large: urls("large") };
}

export class App {
  constructor({ window, painter, facts, deps }) {
    this.window = window;
    this.document = window.document;
    this.painter = painter;
    this.deps = deps;
    this.megabytes = facts.megabytes;
    this.picture = { width: facts.size[0], height: facts.size[1] };
    this.turn = new Turn(facts.angles, this.picture);
    this.walk = new Walk(this.turn, facts.closeUps);
    const closeUps = Object.keys(facts.closeUps);
    const shared = {
      painter,
      pictures: new Pictures(deps),
      changed: () => this.refresh(),
      failed: () => this.fail(),
    };
    this.lap = new Lap({ ...shared, angles: facts.angles, closeUps });
    this.live = new Live(shared);
    this.urls = allPictures(facts.angles, closeUps);
    this.kept = 0;
    this.time = 2;
    this.warmth = 0;
    this.lamps = Object.fromEntries(LAMPS.map((lamp) => [lamp, 1]));
    this.levels = { ...this.lamps };
    this.pointers = new Map();
    this.still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.canvas = this.find("#house");
    this.notice = this.find("#notice");
    this.pending = false;
    this.last = 0;
    this.loading = true;
    this.lit = 0;
    this.viewSince = 0;
    this.lightSince = 0;
  }

  find(selector) {
    return this.document.querySelector(selector);
  }

  start() {
    this.window.addEventListener("resize", () => this.resize());
    this.canvas.addEventListener("webglcontextlost", () => this.window.location.reload());
    if (!this.still) this.turn.position = OPENING.from;
    this.showSaved();
    this.keepSmall();
    this.relight();
    this.resize();
    this.refresh();
  }

  /** Have the small pictures on the phone, so that the first change of light has something to show at once. */
  async keepSmall() {
    const report = (done, all) => {
      this.kept = done / all;
      this.refresh();
    };
    // One that is missing is asked for again when it is needed.
    await keepAll(this.urls.small, this.deps, report).catch(() => report(1, 1));
  }

  /** Everything needed to turn the house is ready: hand it over. */
  finishLoading() {
    this.loading = false;
    this.notice.textContent = "";
    this.find("#controls").removeAttribute("inert");
    this.listen();
    if (!this.still) this.turn.speed = OPENING.speed;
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
    this.gains = layerGains(this.time, this.lamps, this.warmth);
    this.lap.relight(this.gains);
    this.relit = true;
    this.refresh();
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
    if (this.walk.moving) this.walk.advance(elapsed);
    else if (this.turn.moving && !this.pointers.size) this.turn.glide(elapsed);
    const fading = !this.loading && this.fadeLamps(elapsed);
    const waiting = this.prepare(now, fading);
    const sharpening = this.sharpen(elapsed);
    this.paint();
    // Last, because nothing else would ask for another frame once the last picture is in.
    const lighting = this.loading && this.lightUp(elapsed);
    if (this.turn.moving || this.walk.moving || fading || lighting || waiting || sharpening) this.refresh();
  }

  /** On the loading screen dusk falls back from night as the lamps come on, in step with the loading. */
  lightUp(elapsed) {
    const ready = this.shownView ? Math.min(this.lap.progress(), this.kept) : 0;
    this.lit = Math.min(this.lit + (this.still ? 1 : elapsed / LIGHT_UP), ready);
    if (this.lit === 1) this.finishLoading();
    return this.lit < ready;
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
    const resting = this.loading || (rested && !walk.moving);
    const steady = this.loading || now - this.lightSince >= REST;
    const moving = turn.moving || walk.moving || fading || this.pointers.size > 0;
    let left = this.loading || !moving ? SEND_AT_REST : SEND;
    if (resting) {
      live.follow(view);
      this.askForLayers();
      left = live.send(left);
    }
    // On the loading screen only the full pictures count.
    const sizes = this.loading ? ["large"] : ["small", "large"];
    if (steady) lap.work(turn.landing, turn.speed < 0 ? -1 : 1, walk.goal, sizes, left);
    return !resting || !steady || live.waiting.length > 0 || lap.busy;
  }

  /** What the view at rest needs next: something to show in any light, then sharpness, then that in any light. */
  askForLayers() {
    const { live } = this;
    const needed = neededLayers(this.gains);
    const wanted = this.loading ? needed : LAYERS;
    if (!live.has(wanted, "small")) live.ask(wanted, "small");
    else if (!live.has(needed, "large")) live.ask(needed, "large");
    else live.ask(wanted, "large");
  }

  /** Fade the sharp picture in over the finished frame. True while it is fading. */
  sharpen(elapsed) {
    const { live } = this;
    if (live.view !== this.view || !live.has(neededLayers(this.gains), "large")) return false;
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

  /** The light on show, and the layers it cannot be drawn without. */
  shownLight() {
    if (!this.loading) {
      const gains = layerGains(this.time, this.levels, this.warmth);
      return { gains, needed: neededLayers(gains) };
    }
    const lamps = LIGHTING_ORDER.map((lamp, i) => [lamp, Math.min(Math.max(this.lit * LAMPS.length - i, 0), 1)]);
    const gains = layerGains(3 - this.lit, Object.fromEntries(lamps), 0);
    return { gains, needed: neededLayers(gains).filter((layer) => SKIES.includes(layer)) };
  }

  paint() {
    if (this.walk.near && this.walk.depth < 1) this.paintWalk();
    else this.paintView();
    if (this.shownView) this.find("#poster").hidden = true;
  }

  paintWalk() {
    const { lap, turn, painter, walk, angle } = this;
    const { spin, closeUp, opacity } = walk.places();
    painter.drawFrame(lap.latest(angle), spin.corner, spin.scale, this.picture, turn.stage, 1);
    painter.drawFrame(lap.latest(walk.near), closeUp.corner, closeUp.scale, this.picture, turn.stage, opacity);
    this.shownView = angle;
  }

  paintView() {
    const { live, lap, turn, painter, view } = this;
    const { gains, needed } = this.shownLight();
    const place = [turn.corner, turn.scale, this.picture, turn.stage];
    const exact = this.loading ? undefined : lap.best(view);
    const complete = live.view === view && live.has(needed, "small");
    if (complete && !exact) live.opacity = 1;
    // A view already on show stays there until it is ready in the new light.
    const standIn = view === this.angle && this.shownView !== view ? lap.closest(turn.view) : undefined;
    const frame = this.loading ? undefined : (exact ?? standIn ?? lap.latest(view));
    const mixing = complete && live.opacity > 0;
    if (!mixing && !frame) return;
    if (!mixing || live.opacity < 1) painter.drawFrame(frame, ...place, 1);
    if (mixing) painter.draw(gains, ...place, live.opacity);
    if (mixing || exact) this.shownView = view;
  }

  fail() {
    if (this.loading) this.notice.textContent = "The pictures could not be loaded. Check the connection, then open the app again.";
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
    for (const button of this.document.querySelectorAll("[data-light]")) {
      button.addEventListener("click", () => this.toggle(button));
    }
    for (const button of this.document.querySelectorAll("[data-time]")) {
      button.addEventListener("click", () => this.setTime(Number(button.dataset.time)));
    }
    this.find("#time").addEventListener("input", (event) => this.setTime(Number(event.target.value)));
    this.find("#warmth").addEventListener("input", (event) => {
      this.warmth = Number(event.target.value);
      this.relight();
    });
    this.find("#save").addEventListener("click", () => this.save());
    this.showTime();
  }

  resize() {
    const ratio = Math.min(this.window.devicePixelRatio, 3);
    const box = this.canvas.getBoundingClientRect();
    this.ratio = ratio;
    this.canvas.width = Math.round(box.width * ratio);
    this.canvas.height = Math.round(box.height * ratio);
    this.turn.resize(this.canvas.width, this.canvas.height);
    // Resizing clears the canvas, so draw again before the browser shows it empty.
    this.paint();
  }

  setTime(time) {
    this.time = time;
    this.showTime();
    this.relight();
  }

  showTime() {
    const { time } = this;
    this.find("#time").value = time;
    for (const button of this.document.querySelectorAll("[data-time]")) {
      button.classList.toggle("now", Number(button.dataset.time) === Math.round(time));
    }
    this.find("#time").setAttribute("aria-valuetext", this.find(".now").textContent);
  }

  toggle(button) {
    const { light } = button.dataset;
    this.lamps[light] = 1 - this.lamps[light];
    button.setAttribute("aria-pressed", String(this.lamps[light] === 1));
    this.relight();
  }

  look(view) {
    for (const button of this.document.querySelectorAll("[data-view]")) {
      button.setAttribute("aria-pressed", String(button.dataset.view === view));
    }
    this.walk.go(view === "spin" ? null : view, this.still);
    this.refresh();
  }

  quiet() {
    this.document.body.classList.toggle("quiet");
    this.resize();
  }

  // Gestures, in screen pixels

  point(event) {
    const box = this.canvas.getBoundingClientRect();
    return { x: (event.clientX - box.left) * this.ratio, y: (event.clientY - box.top) * this.ratio, time: event.timeStamp };
  }

  press(event) {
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
    if (this.walk.moving) return;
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
    if (!actions[event.key]) return;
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
      await keepAll(Object.values(this.urls).flat(), this.deps, (done, all) => {
        button.textContent = `Saving ${Math.floor((done / all) * 100)}%`;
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
