// Where the viewer is: which way round the house, how close, and how far off centre.

const TURN_PER_WIDTH = 0.6; // of a full circle, for a drag across the whole stage
const GLIDE = 0.0042; // how quickly a flick dies away, per millisecond
const STOPPED = 0.004; // pictures per millisecond
const MAX_ZOOM = 2;
const ZOOM_OUT = 90; // ms for the zoom to shrink to about a third
const HOUSE_WIDTH = 0.92; // share of the picture's width that the house can fill

const clamp = (value, low, high) => Math.min(Math.max(value, low), high);

export class Turn {
  constructor(angles, picture) {
    this.angles = angles;
    this.picture = picture;
    this.position = 0;
    this.speed = 0;
    this.stage = { width: 1, height: 1 };
    this.foot = 0; // how far above the bottom of the stage the picture stands, if there is sky to spare
    this.reset();
  }

  /** The number of the picture to show. */
  get view() {
    return ((Math.round(this.position) % this.angles) + this.angles) % this.angles;
  }

  get moving() {
    return this.speed !== 0;
  }

  reset() {
    this.zoom = 1;
    this.x = 0;
    this.y = 0;
  }

  resize(width, height) {
    this.stage = { width, height };
    this.pan(0, 0);
  }

  drag(dx, elapsed) {
    const step = (dx / this.stage.width) * TURN_PER_WIDTH * this.angles;
    this.position += step;
    this.speed = elapsed > 0 ? step / elapsed : 0;
  }

  hold() {
    this.speed = 0;
  }

  /** Let a flick carry on and settle on a whole picture. */
  glide(elapsed) {
    this.position += this.speed * elapsed;
    this.speed *= Math.exp(-GLIDE * elapsed);
    if (Math.abs(this.speed) < STOPPED) {
      this.speed = 0;
      this.position = Math.round(this.position);
    }
  }

  /** Where the house will come to rest if left alone. */
  get landing() {
    const left = Math.max(Math.abs(this.speed) - STOPPED, 0) / GLIDE;
    return Math.round(this.position + Math.sign(this.speed) * left);
  }

  step(pictures) {
    this.speed = 0;
    this.position = Math.round(this.position) + pictures;
  }

  /** Screen pixels per picture pixel. The whole house fits; the sky fills what is left. */
  get scale() {
    const { width, height } = this.stage;
    const across = width / this.picture.width;
    const cover = Math.max(across, height / this.picture.height);
    return Math.min(cover, across / HOUSE_WIDTH) * this.zoom;
  }

  /** Top left corner of the picture on the stage. */
  get corner() {
    const width = this.picture.width * this.scale;
    const height = this.picture.height * this.scale;
    const spare = this.stage.height - height;
    // A picture shorter than the stage stands on its foot, below open sky.
    return { x: (this.stage.width - width) / 2 + this.x, y: (spare > 0 ? spare - this.foot : spare / 2) + this.y };
  }

  pan(dx, dy) {
    const over = (size, stage) => Math.max(0, (size * this.scale - stage) / 2);
    const sideways = this.zoom > 1 ? over(this.picture.width, this.stage.width) : 0;
    const upright = this.zoom > 1 ? over(this.picture.height, this.stage.height) : 0;
    this.x = clamp(this.x + dx, -sideways, sideways);
    this.y = clamp(this.y + dy, -upright, upright);
  }

  /** Ease back towards the whole picture. */
  zoomOut(elapsed) {
    this.zoom = 1 + (this.zoom - 1) * Math.exp(-elapsed / ZOOM_OUT);
    if (this.zoom < 1.01) this.reset();
    else this.pan(0, 0);
  }

  /** Zoom by a factor, keeping the point under the fingers where it is. */
  zoomAt(factor, px, py) {
    const before = this.scale;
    const { x, y } = this.corner;
    this.zoom = clamp(this.zoom * factor, 1, MAX_ZOOM);
    const ratio = this.scale / before;
    const now = this.corner;
    this.pan(px - (px - x) * ratio - now.x, py - (py - y) * ratio - now.y);
  }
}
