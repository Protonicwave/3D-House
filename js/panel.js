// The controls on the screen: the dock and what opens from it, and how they show the light.

import { colour, height, path, shadow } from "./sky.js";

const PLAIN = [255, 214, 160]; // the lamps' own colour on the switches
const WARM = [255, 180, 90];
const COOL = [210, 230, 255];

export class Panel {
  /** opened is told which part is open, or null. */
  constructor(document, opened) {
    this.document = document;
    this.opened = opened;
    this.part = null;
    this.buttons = [...document.querySelectorAll("[data-part]")];
    this.menu = document.querySelector("#menu");
    this.more = document.querySelector("#more");
    for (const button of this.buttons) {
      button.addEventListener("click", () => this.open(this.part === button.dataset.part ? null : button.dataset.part));
    }
    this.more.addEventListener("click", () => this.openMenu(this.menu.hidden));
    document.querySelector("#path").setAttribute("d", path(300, 100));
  }

  get busy() {
    return this.part !== null || !this.menu.hidden;
  }

  open(part) {
    this.part = part;
    for (const button of this.buttons) {
      const on = button.dataset.part === part;
      button.setAttribute("aria-expanded", String(on));
      this.document.querySelector(`#${button.dataset.part}`).hidden = !on;
    }
    this.openMenu(false);
    this.opened(part);
  }

  openMenu(open) {
    this.menu.hidden = !open;
    this.more.setAttribute("aria-expanded", String(open));
  }

  press(name, value) {
    for (const button of this.document.querySelectorAll(`[data-${name}]`)) {
      button.setAttribute("aria-pressed", String(button.dataset[name] === value));
    }
  }

  showTime(time) {
    const slider = this.document.querySelector("#time");
    slider.value = time;
    for (const button of this.document.querySelectorAll("[data-time]")) {
      const now = Number(button.dataset.time) === Math.round(time);
      button.classList.toggle("now", now);
      if (now) {
        this.document.querySelector("#hour").textContent = button.getAttribute("aria-label") ?? button.textContent;
      }
    }
    slider.setAttribute("aria-valuetext", this.document.querySelector("#hour").textContent);
    const { style } = this.document.querySelector("#orb");
    style.left = `${(time / 3) * 100}%`;
    style.top = `${(1 - height(time)) * 100}%`;
    style.setProperty("--colour", colour(time));
    style.setProperty("--shadow", shadow(time));
  }

  showWarmth(warmth) {
    const end = warmth < 0 ? WARM : COOL;
    const lamp = PLAIN.map((value, i) => Math.round(value + (end[i] - value) * Math.abs(warmth)));
    this.document.documentElement.style.setProperty("--lamp", `rgb(${lamp.join(" ")})`);
  }
}
