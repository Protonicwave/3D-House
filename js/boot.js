/* node:coverage disable - only hands the browser's own parts to tested code */
import { App, lookPixels } from "./main.js";
import { Painter } from "./painter.js";
import { decoder } from "./pictures.js";

const deps = {
  caches: window.caches,
  fetch: window.fetch.bind(window),
  createImageBitmap: decoder(Array.from({ length: 3 }, () => new Worker("js/decode.js"))),
  storage: window.localStorage,
};
navigator.serviceWorker?.register("sw.js");
const gl = document.querySelector("#house").getContext("webgl2", { alpha: false, antialias: false });
const facts = await (await fetch("pictures/facts.json")).json();
if (gl) {
  const painter = new Painter(gl, facts, await lookPixels(deps, document));
  new App({ window, painter, facts, deps }).start();
} else {
  document.querySelector("#poster").classList.add("lit");
  document.querySelector("#notice").textContent = "This browser cannot turn the house. Update it, or open the app in Chrome or Safari.";
}
