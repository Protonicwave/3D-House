// Lets him put together his own colours, part by part, out of the looks there already are.

const MIX = "ghar-mix";
// Which places in a look's paint each choice covers, in the order of PARTS in house3d/schemes.py.
const PLACES = { walls: [3, 4], feature: [2], edges: [1], stone: [5], timber: [6, 7] };

export class Mixer {
  /** looks maps each name to its paint and swatches. changed is called after every choice. */
  constructor(document, looks, storage, changed) {
    Object.assign(this, { document, storage, changed });
    // For each part, the name of the look its colour comes from.
    this.mix = JSON.parse(storage.getItem(MIX));
    for (const button of document.querySelectorAll("[data-piece]")) {
      button.addEventListener("click", () => this.show(button.dataset.piece));
    }
    this.use(looks);
  }

  /** Mix the looks of another design. Only the parts that it has can be chosen. */
  use(looks) {
    this.looks = looks;
    for (const button of this.document.querySelectorAll("[data-piece]")) {
      button.hidden = !(button.dataset.piece in looks.original.swatches);
    }
    if (this.piece) this.show(this.piece in looks.original.swatches ? this.piece : "walls");
  }

  /** Carry on with the last mix, or begin with every part as it is in the look given. */
  start(look) {
    this.mix ??= Object.fromEntries(Object.keys(PLACES).map((piece) => [piece, look]));
    this.show("walls");
  }

  /** Lay out the colours for one part of the house. */
  show(piece) {
    this.piece = piece;
    const swatches = Object.entries(this.looks).map(([look, { swatches, blocks }]) => {
      const button = this.document.createElement("button");
      button.type = "button";
      button.dataset.swatch = look;
      button.setAttribute("aria-label", this.document.querySelector(`[data-scheme=${look}]`).textContent);
      button.style.backgroundColor = swatches[piece];
      button.classList.toggle("blocks", piece === "stone" && blocks);
      button.addEventListener("click", () => this.pick(look));
      return button;
    });
    this.document.querySelector("#swatches").replaceChildren(...swatches);
    this.mark();
  }

  pick(look) {
    this.mix[this.piece] = look;
    this.storage.setItem(MIX, JSON.stringify(this.mix));
    this.mark();
    this.changed();
  }

  mark() {
    const press = (button, on) => button.setAttribute("aria-pressed", String(on));
    for (const button of this.document.querySelectorAll("[data-piece]")) press(button, button.dataset.piece === this.piece);
    for (const button of this.document.querySelectorAll("[data-swatch]")) press(button, button.dataset.swatch === this.mix[this.piece]);
  }

  /** The mix as a look of its own, for the painter. */
  get look() {
    return this.mixed(this.looks);
  }

  /** The same mix, made from the looks of any design. */
  mixed(looks) {
    const paint = [...looks.original.paint];
    for (const [piece, places] of Object.entries(PLACES)) {
      for (const place of places) paint[place] = looks[this.mix[piece]].paint[place];
    }
    return { paint, blocks: looks[this.mix.stone].blocks };
  }
}
