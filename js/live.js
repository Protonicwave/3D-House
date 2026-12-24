// The light layers of the one view at rest, so that it can be sharp and answer the controls at once.

export class Live {
  constructor({ painter, pictures, changed, failed }) {
    Object.assign(this, { painter, pictures, changed, failed });
    this.follow(null);
  }

  /** Move to another view, letting go of the last one. */
  follow(view) {
    if (this.view === view) return;
    this.waiting?.forEach(({ image }) => image.close());
    this.view = view;
    this.waiting = [];
    this.shown = new Set();
    this.asked = new Set();
    this.opacity = 0;
  }

  has(layers) {
    return layers.every((layer) => this.shown.has(layer));
  }

  ask(layers) {
    const { view, shown, asked } = this;
    for (const layer of layers.filter((name) => !asked.has(name))) {
      asked.add(layer);
      this.pictures.load(layer, view, "large").then(
        (image) => {
          if (this.shown !== shown) return image.close();
          this.waiting.push({ layer, image });
          return this.changed();
        },
        () => {
          asked.delete(layer);
          this.failed();
        },
      );
    }
  }

  /** Send loaded pictures to the graphics chip and return how many pixels may still be sent this frame. */
  send(pixels) {
    let left = pixels;
    while (this.waiting.length && left > 0) {
      const { layer, image } = this.waiting.shift();
      this.painter.show(layer, image);
      this.shown.add(layer);
      left -= image.width * image.height;
      image.close();
    }
    return left;
  }
}
