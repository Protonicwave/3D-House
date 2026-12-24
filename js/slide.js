// Lets a finger move a slider from anywhere along its track. An iPhone's own sliders only answer on the handle.

/** The track is as wide as the path of the handle's middle. changed is given each new value. */
export function slide(track, input, changed) {
  let finger = null;
  const move = (event) => {
    if (event.pointerId !== finger) return;
    const { left, width } = track.getBoundingClientRect();
    const [min, max] = [Number(input.min), Number(input.max)];
    input.value = min + ((event.clientX - left) / width) * (max - min);
    changed(Number(input.value));
  };
  const lift = (event) => {
    if (event.pointerId === finger) finger = null;
  };
  track.addEventListener("pointerdown", (event) => {
    if (finger !== null) return;
    finger = event.pointerId;
    track.setPointerCapture(finger);
    move(event);
  });
  track.addEventListener("pointermove", move);
  track.addEventListener("pointerup", lift);
  track.addEventListener("pointercancel", lift);
  // The keyboard and screen readers still work the slider itself.
  input.addEventListener("input", () => changed(Number(input.value)));
}
