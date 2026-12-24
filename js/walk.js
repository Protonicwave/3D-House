// Walks between the spin and the close-ups: turn to the matching angle, move in, and blend across.

const MOVE_IN = 900; // ms
const TURNING = { slowest: 0.01, fastest: 0.045, easing: 120 }; // angles per ms, and ms to slow down over
const BLEND_FROM = 0.5; // how far in the close-up starts to appear

const between = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);
const within = (t) => Math.min(Math.max(t, 0), 1);

export class Walk {
  /** closeUps gives each close-up's angle, how much it magnifies, and one point of the house in both pictures. */
  constructor(turn, closeUps) {
    this.turn = turn;
    this.closeUps = closeUps;
    this.goal = null;
    this.near = null;
    this.depth = 0; // from 0, at the spin, to 1, at the close-up called near
    this.moving = false;
  }

  /** Set off for a close-up, or for the spin if goal is null. */
  go(goal, atOnce) {
    this.turn.step(0);
    this.goal = goal;
    this.moving = true;
    while (atOnce && this.moving) this.advance(Infinity);
  }

  /** Move on by some milliseconds. */
  advance(elapsed) {
    const { turn, goal } = this;
    if (turn.zoom > 1) {
      turn.zoomOut(elapsed);
    } else if (this.near && this.near !== goal) {
      this.depth = within(this.depth - elapsed / MOVE_IN);
      if (!this.depth) this.near = null;
    } else if (!goal) {
      this.moving = false;
    } else if (!this.near) {
      if (this.turnTo(this.closeUps[goal].angle, elapsed)) this.near = goal;
    } else {
      this.depth = within(this.depth + elapsed / MOVE_IN);
      this.moving = this.depth < 1;
    }
  }

  /** Turn the short way round. True on arrival. */
  turnTo(angle, elapsed) {
    const { turn } = this;
    const gap = angle - turn.position - Math.round((angle - turn.position) / turn.angles) * turn.angles;
    const speed = Math.min(Math.max(Math.abs(gap) / TURNING.easing, TURNING.slowest), TURNING.fastest);
    const step = Math.min(speed * elapsed, Math.abs(gap));
    turn.position += Math.sign(gap) * step;
    return step === Math.abs(gap);
  }

  /** Where to draw the spin and the close-up over it, so that the house lines up, and how solid the close-up is. */
  places() {
    const { corner, scale, picture } = this.turn;
    const { zoom, from, to } = this.closeUps[this.near];
    const way = smooth(this.depth);
    const size = [picture.width * scale, picture.height * scale];
    const point = [corner.x, corner.y].map((edge, i) => edge + between(from[i], to[i], way) * size[i]);
    const place = (spot, grown) => ({
      corner: { x: point[0] - spot[0] * size[0] * grown, y: point[1] - spot[1] * size[1] * grown },
      scale: scale * grown,
    });
    return {
      spin: place(from, zoom ** way),
      closeUp: place(to, zoom ** (way - 1)),
      opacity: smooth(within((way - BLEND_FROM) / (1 - BLEND_FROM))),
    };
  }
}
