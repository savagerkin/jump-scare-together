class EffectPreview {
  constructor({ video, canvas, readEffect, onReady, onError }) {
    Object.assign(this, { video, canvas, readEffect, onReady, onError });
    this.ctx = canvas.getContext('2d');
    this.frame = document.createElement('canvas');
    this.frameCtx = this.frame.getContext('2d', { willReadFrequently: true });
    this.ready = false; this.generation = 0;
    video.muted = true;
    video.addEventListener('loadedmetadata', () => {
      if (!Number.isFinite(video.duration) || video.duration <= 0 || video.duration > 15 || !video.videoWidth || !video.videoHeight) {
        this.fail('Choose a playable MP4 of 15 seconds or less.'); return;
      }
      const scale = Math.min(1, 960 / video.videoWidth, 960 / video.videoHeight);
      this.frame.width = Math.max(1, Math.round(video.videoWidth * scale));
      this.frame.height = Math.max(1, Math.round(video.videoHeight * scale));
      this.ready = true; this.onReady(video.duration);
    });
    video.addEventListener('loadeddata', () => this.draw());
    video.addEventListener('seeked', () => this.draw());
    video.addEventListener('play', () => { this.tick(); this.updateTransport(); });
    video.addEventListener('pause', () => { cancelAnimationFrame(this.animation); this.updateTransport(); });
    video.addEventListener('timeupdate', () => this.updateTransport());
    video.addEventListener('error', () => { if (video.hasAttribute('src')) this.fail('Cannot decode this MP4. Try H.264 video in an MP4 container.'); });
  }
  load(url) {
    this.generation++; this.ready = false;
    cancelAnimationFrame(this.animation); this.video.pause();
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.video.crossOrigin = 'anonymous'; this.video.src = url; this.video.load();
    document.getElementById('previewEmpty').hidden = false;
    document.getElementById('previewEmpty').textContent = 'Loading preview…';
    document.getElementById('previewPlay').disabled = true;
    document.getElementById('previewSeek').disabled = true;
  }
  fail(message) {
    this.ready = false; cancelAnimationFrame(this.animation); this.video.pause();
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    document.getElementById('previewEmpty').hidden = false;
    document.getElementById('previewEmpty').textContent = message;
    document.getElementById('previewPlay').disabled = true;
    document.getElementById('previewSeek').disabled = true;
    this.onError(message);
  }
  draw() {
    if (!this.ready || this.video.readyState < 2) return;
    const effect = this.readEffect();
    try {
      this.frameCtx.drawImage(this.video, 0, 0, this.frame.width, this.frame.height);
      if (effect.enabled && !document.getElementById('showOriginal').checked) {
        const pixels = this.frameCtx.getImageData(0, 0, this.frame.width, this.frame.height);
        keyPixels(pixels.data, { ...effect, softness: Math.max(1, effect.softness) }); this.frameCtx.putImageData(pixels, 0, 0);
      }
      const w = this.canvas.width * effect.width / 100;
      const h = Math.min(this.canvas.height * .9, w * this.frame.height / this.frame.width);
      const fittedW = Math.min(w, h * this.frame.width / this.frame.height);
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      this.ctx.drawImage(this.frame, this.canvas.width * effect.x / 100 - fittedW / 2, this.canvas.height * effect.y / 100 - h / 2, fittedW, h);
      document.getElementById('previewEmpty').hidden = true;
    } catch { this.fail('Preview failed to render. Select the clip again.'); }
  }
  tick() {
    cancelAnimationFrame(this.animation); this.draw();
    if (!this.video.paused && this.ready) this.animation = requestAnimationFrame(() => this.tick());
  }
  updateTransport() {
    document.getElementById('previewPlay').textContent = this.video.paused ? 'Play preview' : 'Pause preview';
    const duration = Number.isFinite(this.video.duration) ? this.video.duration : 0;
    document.getElementById('previewSeek').value = duration ? this.video.currentTime / duration * 1000 : 0;
    document.getElementById('previewTime').textContent = `${this.video.currentTime.toFixed(1)} / ${duration.toFixed(1)} s`;
  }
}
window.EffectPreview = EffectPreview;
