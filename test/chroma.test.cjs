const { test } = require('node:test');
const assert = require('node:assert/strict');
const { keyPixels } = require('../client/chroma.js');
const { defaults, validSettings } = require('../client/settings.cjs');
test('key removes green, preserves subject and feathers edge alpha', () => {
  const data = new Uint8ClampedArray([0,255,0,255, 255,0,0,255, 140,255,0,255]);
  keyPixels(data, defaults.effect);
  assert.equal(data[3], 0); assert.equal(data[7], 255); assert.equal(data[4], 255);
  assert.ok(data[11] > 0 && data[11] < 255); assert.ok(data[9] < 255);
});
test('key can be disabled or changed to blue', () => {
  const data = new Uint8ClampedArray([0,0,255,255]);
  keyPixels(data, { ...defaults.effect, enabled: false }); assert.equal(data[3], 255);
  keyPixels(data, { ...defaults.effect, color: '#0000ff' }); assert.equal(data[3], 0);
});
test('effect validation rejects invalid numbers and out-of-range placement', () => {
  assert.equal(validSettings(defaults), true);
  for (const effect of [{ ...defaults.effect, width: 0 }, { ...defaults.effect, x: Infinity }, { ...defaults.effect, color: 'green' }]) {
    assert.equal(validSettings({ ...defaults, effect }), false);
  }
});
