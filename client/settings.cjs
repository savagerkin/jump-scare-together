const defaults = { chance: 9000, clip: '*', effect: { enabled: true, color: '#00ff00', threshold: 100, softness: 80, spill: 70, width: 40, x: 50, y: 65 } };
function validSettings(v) {
  if (!v || !Number.isInteger(v.chance) || v.chance < 1 || v.chance > 1000000 || typeof v.clip !== 'string') return false;
  const e = v.effect;
  return !!e && typeof e.enabled === 'boolean' && /^#[\da-f]{6}$/i.test(e.color) &&
    ['threshold', 'softness', 'spill', 'width', 'x', 'y'].every(k => Number.isFinite(e[k])) &&
    e.threshold >= 0 && e.threshold <= 442 && e.softness >= 1 && e.softness <= 200 && e.spill >= 0 && e.spill <= 100 &&
    e.width >= 10 && e.width <= 100 && e.x >= 0 && e.x <= 100 && e.y >= 0 && e.y <= 100;
}
module.exports = { defaults, validSettings };
