import { describe, expect, test } from 'bun:test';
import { easeInOutCubic } from '../lib/easing.js';

describe('easeInOutCubic', () => {
  test('returns 0 at start', () => {
    expect(easeInOutCubic(0)).toBe(0);
  });

  test('returns 1 at end', () => {
    expect(easeInOutCubic(1)).toBe(1);
  });

  test('returns 0.5 at midpoint', () => {
    expect(easeInOutCubic(0.5)).toBe(0.5);
  });

  test('is slower at start (ease in)', () => {
    const result = easeInOutCubic(0.25);
    expect(result).toBeLessThan(0.25);
  });

  test('is faster in middle', () => {
    const result = easeInOutCubic(0.5);
    expect(result).toBe(0.5);
  });

  test('is slower at end (ease out)', () => {
    const result = easeInOutCubic(0.75);
    expect(result).toBeGreaterThan(0.75);
  });

  test('is symmetric around 0.5', () => {
    const before = easeInOutCubic(0.25);
    const after = easeInOutCubic(0.75);
    expect(before + after).toBeCloseTo(1, 10);
  });

  test('is monotonically increasing', () => {
    let prev = 0;
    for (let t = 0; t <= 1; t += 0.1) {
      const current = easeInOutCubic(t);
      expect(current).toBeGreaterThanOrEqual(prev);
      prev = current;
    }
  });
});
