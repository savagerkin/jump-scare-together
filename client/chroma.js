(function (root) {
  function keyPixels(pixels, effect) {
    if (!effect.enabled) return pixels;
    const rgb = effect.color.slice(1).match(/../g).map(x => parseInt(x, 16));
    const greenKey = rgb[1] > rgb[0] && rgb[1] > rgb[2];
    for (let i = 0; i < pixels.length; i += 4) {
      const distance = Math.hypot(pixels[i] - rgb[0], pixels[i + 1] - rgb[1], pixels[i + 2] - rgb[2]);
      const alpha = Math.max(0, Math.min(1, (distance - effect.threshold) / effect.softness));
      pixels[i + 3] = Math.round(pixels[i + 3] * alpha);
      if (greenKey && alpha < 1) {
        const excess = Math.max(0, pixels[i + 1] - Math.max(pixels[i], pixels[i + 2]));
        pixels[i + 1] -= Math.round(excess * effect.spill / 100);
      }
    }
    return pixels;
  }
  if (typeof module !== 'undefined') module.exports = { keyPixels };
  else root.keyPixels = keyPixels;
})(globalThis);
