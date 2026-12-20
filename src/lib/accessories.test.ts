import assert from 'node:assert/strict';
import {
  clearAllAccessories,
  formatAccessoriesArabic,
  hasAccessory,
  normalizeAccessories,
  primaryAccessoryFromList,
  toggleAccessory,
  wearAllAccessories,
  WEARABLE_ACCESSORIES,
} from './accessories';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

test('normalizeAccessories falls back to legacy single accessory', () => {
  assert.deepEqual(normalizeAccessories('glasses', undefined), ['glasses']);
  assert.deepEqual(normalizeAccessories('none', undefined), []);
  assert.deepEqual(normalizeAccessories(undefined, null), []);
});

test('normalizeAccessories respects explicit empty list over legacy single', () => {
  assert.deepEqual(normalizeAccessories('glasses', []), []);
});

test('normalizeAccessories deduplicates and filters invalid values', () => {
  assert.deepEqual(
    normalizeAccessories('halo', ['glasses', 'glasses', 'none', 'bowtie']),
    ['glasses', 'bowtie']
  );
});

test('toggleAccessory adds, removes, and clears on none', () => {
  let list = toggleAccessory([], 'glasses');
  assert.deepEqual(list, ['glasses']);
  list = toggleAccessory(list, 'headset');
  assert.deepEqual(list, ['glasses', 'headset']);
  list = toggleAccessory(list, 'glasses');
  assert.deepEqual(list, ['headset']);
  list = toggleAccessory(list, 'none');
  assert.deepEqual(list, []);
});

test('wearAllAccessories returns all five wearable items', () => {
  const all = wearAllAccessories();
  assert.deepEqual(all, WEARABLE_ACCESSORIES);
  assert.equal(all.length, 5);
  assert.equal(formatAccessoriesArabic('none', all), 'كل الإكسسوارات معاً');
});

test('clearAllAccessories and primaryAccessoryFromList', () => {
  const empty = clearAllAccessories();
  assert.deepEqual(empty, []);
  assert.equal(primaryAccessoryFromList(empty), 'none');
  assert.equal(primaryAccessoryFromList(['glasses', 'halo']), 'halo');
  assert.equal(hasAccessory('glasses', 'none', ['glasses', 'bowtie']), true);
  assert.equal(hasAccessory('helmet', 'none', ['glasses', 'bowtie']), false);
});

console.log(`\nALL ${passed} ACCESSORIES TESTS PASSED`);
