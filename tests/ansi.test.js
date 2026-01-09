import { describe, expect, test } from 'bun:test';
import { hexToAnsi, getGutterSign, getDeletionMarker, ANSI } from '../lib/ansi.js';

describe('hexToAnsi', () => {
  test('converts 6-digit hex to ANSI 24-bit color', () => {
    const result = hexToAnsi('#ff0000');
    expect(result).toBe('\x1b[38;2;255;0;0m');
  });

  test('converts 3-digit hex to ANSI 24-bit color', () => {
    const result = hexToAnsi('#f00');
    expect(result).toBe('\x1b[38;2;255;0;0m');
  });

  test('applies fade multiplier', () => {
    const result = hexToAnsi('#ff0000', 0.5);
    expect(result).toBe('\x1b[38;2;127;0;0m');
  });

  test('returns empty string for invalid input', () => {
    expect(hexToAnsi(null)).toBe('');
    expect(hexToAnsi('')).toBe('');
    expect(hexToAnsi('rgb(255,0,0)')).toBe('');
  });

  test('handles white color', () => {
    const result = hexToAnsi('#ffffff');
    expect(result).toBe('\x1b[38;2;255;255;255m');
  });

  test('handles black color', () => {
    const result = hexToAnsi('#000000');
    expect(result).toBe('\x1b[38;2;0;0;0m');
  });

  test('fade of 0 produces black', () => {
    const result = hexToAnsi('#ffffff', 0);
    expect(result).toBe('\x1b[38;2;0;0;0m');
  });

  test('fade of 1 preserves original color', () => {
    const result = hexToAnsi('#abc123', 1);
    expect(result).toBe('\x1b[38;2;171;193;35m');
  });
});

describe('getGutterSign', () => {
  test('returns green + for add', () => {
    const result = getGutterSign('add', 1);
    expect(result).toBe(ANSI.gutterAdd + '+' + ANSI.reset);
  });

  test('returns yellow ~ for modify', () => {
    const result = getGutterSign('modify', 1);
    expect(result).toBe(ANSI.gutterModify + '~' + ANSI.reset);
  });

  test('returns red - for remove', () => {
    const result = getGutterSign('remove', 1);
    expect(result).toBe(ANSI.gutterRemove + '-' + ANSI.reset);
  });

  test('returns space for unknown type', () => {
    expect(getGutterSign('unknown', 1)).toBe(' ');
    expect(getGutterSign(undefined, 1)).toBe(' ');
    expect(getGutterSign(null, 1)).toBe(' ');
  });

  test('returns space when fade is 0', () => {
    expect(getGutterSign('add', 0)).toBe(' ');
    expect(getGutterSign('modify', 0)).toBe(' ');
    expect(getGutterSign('remove', 0)).toBe(' ');
  });

  test('applies fade to add color', () => {
    const result = getGutterSign('add', 0.5);
    // Should be faded green +
    expect(result).toContain('+');
    expect(result).toContain('\x1b[38;2;');
    expect(result).toContain('\x1b[0m');
  });

  test('applies fade to modify color', () => {
    const result = getGutterSign('modify', 0.5);
    expect(result).toContain('~');
    expect(result).toContain('\x1b[38;2;');
  });

  test('applies fade to remove color', () => {
    const result = getGutterSign('remove', 0.5);
    expect(result).toContain('-');
    expect(result).toContain('\x1b[38;2;');
  });
});

describe('getDeletionMarker', () => {
  test('returns red _ at full visibility', () => {
    const result = getDeletionMarker(1);
    expect(result).toBe(ANSI.gutterRemove + '_' + ANSI.reset);
  });

  test('returns space when fade is 0', () => {
    expect(getDeletionMarker(0)).toBe(' ');
  });

  test('applies fade to deletion marker', () => {
    const result = getDeletionMarker(0.5);
    expect(result).toContain('_');
    expect(result).toContain('\x1b[38;2;');
    expect(result).toContain('\x1b[0m');
  });
});

describe('ANSI constants', () => {
  test('contains expected escape codes', () => {
    expect(ANSI.clear).toBe('\x1b[2J');
    expect(ANSI.home).toBe('\x1b[H');
    expect(ANSI.hide).toBe('\x1b[?25l');
    expect(ANSI.show).toBe('\x1b[?25h');
    expect(ANSI.reset).toBe('\x1b[0m');
    expect(ANSI.dim).toBe('\x1b[2m');
    expect(ANSI.bold).toBe('\x1b[1m');
  });
});
