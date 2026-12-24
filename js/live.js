// The light layers of the one view at rest, so that it can be sharp and answer the controls at once.

const SIZES = ["small", "medium", "large"];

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
    this.sizes = new Map();
    this.asked = new Set();
    this.opacity = 0;
  }

  has(layers, size) {
    return layers.every((layer) => SIZES.indexOf(this.sizes.get(layer)) >= SIZES.indexOf(size));
  }

  ask(layers, size) {
    const { view, sizes, asked } = this;
    for (const layer of layers) {
      const key = `${layer} ${size}`;
      if (asked.has(key) || this.has([layer], size)) continue;
      asked.add(key);
      this.pictures.load(layer, view, size).then(
        (image) => {
          if (this.sizes !== sizes) return image.close();
          this.waiting.push({ layer, size, image });
          return this.changed();
        },
        () => {
          asked.delete(key);
          this.failed();
        },
      );
    }
  }

  /** Send loaded pictures to the graphics chip and return how many pixels may still be sent this frame. */
  send(pixels) {
    let left = pixels;
    while (this.waiting.length && left > 0) {
      const { layer, size, image } = this.waiting.shift();
      if (!this.has([layer], size)) {
        this.painter.show(layer, image);
        this.sizes.set(layer, size);
        left -= image.width * image.height;
      }
      image.close();
    }
    return left;
  }
}
