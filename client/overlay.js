const video = document.querySelector('video');
const canvas = document.querySelector('canvas');
const ctx = canvas.getContext('2d', { willReadFrequently: true });
let current, effect, frame;
video.volume = 0.35;
function clear() { cancelAnimationFrame(frame); ctx.clearRect(0, 0, canvas.width, canvas.height); }
function draw() {
  if (video.paused || video.ended) return;
  try {
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    if (effect.enabled) {
      const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
      keyPixels(image.data, effect); ctx.putImageData(image, 0, 0);
    }
    frame = requestAnimationFrame(draw);
  } catch { nightshift.overlay({ type: 'error' }); }
}
nightshift.on('prepare', event => {
  clear(); current = event.id; effect = event.effect;
  canvas.style.width = `${effect.width}vw`; canvas.style.left = `${effect.x}%`; canvas.style.top = `${effect.y}%`;
  video.crossOrigin = 'anonymous'; video.src = event.url; video.load();
});
video.addEventListener('canplaythrough', () => {
  if (Number.isFinite(video.duration) && video.duration > 0 && video.duration <= 15) {
    const scale = Math.min(1, 960 / video.videoWidth, 960 / video.videoHeight);
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    nightshift.overlay({ type: 'ready', id: current });
  } else nightshift.overlay({ type: 'error' });
});
nightshift.on('play', () => video.play().then(draw).catch(() => nightshift.overlay({ type: 'error' })));
nightshift.on('hide', () => { clear(); video.pause(); video.removeAttribute('src'); video.load(); current = undefined; });
nightshift.on('volume', value => { video.volume = value; });
video.addEventListener('ended', () => { clear(); nightshift.overlay({ type: 'ended' }); });
video.addEventListener('error', () => { if (video.hasAttribute('src')) nightshift.overlay({ type: 'error' }); });
