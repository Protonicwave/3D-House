// Decodes pictures away from the page, so that turning the house never waits for it.

self.onmessage = async ({ data: { id, blob, options } }) => {
  try {
    const image = await createImageBitmap(blob, options);
    self.postMessage({ id, image }, [image]);
  } catch (error) {
    self.postMessage({ id, error: String(error) });
  }
};
