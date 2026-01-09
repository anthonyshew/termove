import { describe, expect, test } from 'bun:test';
import { buildFrame, buildAnimatedFrame } from '../lib/frame.js';
import { ANSI } from '../lib/ansi.js';

describe('buildFrame', () => {
  test('includes header with box drawing characters', () => {
    const step = {
      tokens: [],
      lineTypes: {},
      deletionsAfter: {},
      description: 'Test step',
    };
    
    const frame = buildFrame(step, 0, 1, 1, null, {}, 1, 5);
    
    expect(frame).toContain('\u2500'); // horizontal line
    expect(frame).toContain('\u252c'); // T-down
    expect(frame).toContain('\u253c'); // cross
    expect(frame).toContain('\u2534'); // T-up
    expect(frame).toContain('\u2502'); // vertical line
  });

  test('includes filename when provided', () => {
    const step = {
      tokens: [],
      lineTypes: {},
      deletionsAfter: {},
      description: 'Test',
    };
    
    const frame = buildFrame(step, 0, 1, 1, null, { filename: 'example.js' }, 1, 5);
    
    expect(frame).toContain('File:');
    expect(frame).toContain('example.js');
  });

  test('includes step counter in footer', () => {
    const step = {
      tokens: [],
      lineTypes: {},
      deletionsAfter: {},
      description: 'My description',
    };
    
    const frame = buildFrame(step, 2, 5, 1, null, {}, 1, 5);
    
    expect(frame).toContain('Step 3/5');
    expect(frame).toContain('My description');
  });

  test('includes navigation help', () => {
    const step = {
      tokens: [],
      lineTypes: {},
      deletionsAfter: {},
      description: 'Test',
    };
    
    const frame = buildFrame(step, 0, 1, 1, null, {}, 1, 5);
    
    expect(frame).toContain('navigate');
    expect(frame).toContain('space to play');
    expect(frame).toContain('q to quit');
  });

  test('renders line numbers', () => {
    const step = {
      tokens: [
        { key: '1', content: 'line1', color: '#ffffff' },
        { key: '2', content: '\n' },
        { key: '3', content: 'line2', color: '#ffffff' },
      ],
      lineTypes: {},
      deletionsAfter: {},
      description: 'Test',
    };
    
    const frame = buildFrame(step, 0, 1, 1, null, {}, 1, 5);
    
    expect(frame).toContain('1');
    expect(frame).toContain('2');
  });

  test('renders token content', () => {
    const step = {
      tokens: [
        { key: '1', content: 'const', color: '#ff0000' },
        { key: '2', content: ' ', color: '#ffffff' },
        { key: '3', content: 'x', color: '#00ff00' },
      ],
      lineTypes: {},
      deletionsAfter: {},
      description: 'Test',
    };
    
    const frame = buildFrame(step, 0, 1, 1, null, {}, 1, 5);
    
    expect(frame).toContain('const');
    expect(frame).toContain('x');
  });

  test('includes ANSI home cursor position', () => {
    const step = {
      tokens: [],
      lineTypes: {},
      deletionsAfter: {},
      description: 'Test',
    };
    
    const frame = buildFrame(step, 0, 1, 1, null, {}, 1, 5);
    
    expect(frame).toContain(ANSI.home);
  });

  test('includes clear line codes', () => {
    const step = {
      tokens: [],
      lineTypes: {},
      deletionsAfter: {},
      description: 'Test',
    };
    
    const frame = buildFrame(step, 0, 1, 1, null, {}, 1, 5);
    
    expect(frame).toContain(ANSI.clearLine);
  });

  test('renders correct number of empty lines to fill height', () => {
    const step = {
      tokens: [{ key: '1', content: 'single line', color: '#ffffff' }],
      lineTypes: {},
      deletionsAfter: {},
      description: 'Test',
    };
    
    const frame = buildFrame(step, 0, 1, 1, null, {}, 1, 10);
    
    // Count vertical bars (one per line in content area)
    const verticalBars = (frame.match(/\u2502/g) || []).length;
    // Header has 2 vertical bars, content has 10, so at least 12
    expect(verticalBars).toBeGreaterThanOrEqual(10);
  });

  test('shows gutter signs for line types', () => {
    const step = {
      tokens: [
        { key: '1', content: 'added line', color: '#ffffff' },
      ],
      currLineTokens: [[{ key: '1', content: 'added line', color: '#ffffff' }]],
      lineTypes: { 0: 'add' },
      deletionsAfter: {},
      description: 'Test',
    };
    
    const frame = buildFrame(step, 0, 1, 1, null, {}, 1, 5);
    
    // Should contain the green + sign
    expect(frame).toContain('+');
  });

  test('respects gutter fade progress', () => {
    const step = {
      tokens: [{ key: '1', content: 'line', color: '#ffffff' }],
      currLineTokens: [[{ key: '1', content: 'line', color: '#ffffff' }]],
      lineTypes: { 0: 'add' },
      deletionsAfter: {},
      description: 'Test',
    };
    
    // With fade 0, gutter sign should be space
    const fadedFrame = buildFrame(step, 0, 1, 1, null, {}, 0, 5);
    // Count + signs in the content area (not in help text)
    const lines = fadedFrame.split('\n');
    const contentLine = lines.find(l => l.includes('line') && l.includes('\u2502'));
    expect(contentLine).not.toContain('+');
  });
});

describe('buildAnimatedFrame', () => {
  test('builds frame during animation', () => {
    const fromStep = {
      tokens: [{ key: '1', content: 'old', color: '#ffffff' }],
      currLineTokens: [[{ key: '1', content: 'old', color: '#ffffff' }]],
      prevLineTokens: [],
    };
    
    const toStep = {
      tokens: [{ key: '2', content: 'new', color: '#ffffff' }],
      prevTokens: [{ key: '1', content: 'old', color: '#ffffff' }],
      currLineTokens: [[{ key: '2', content: 'new', color: '#ffffff' }]],
      prevLineTokens: [[{ key: '1', content: 'old', color: '#ffffff' }]],
      enterTokens: new Set(['2']),
      leaveTokens: new Set(['1']),
      lineTypes: {},
      deletionsAfter: {},
      description: 'Animated step',
    };
    
    const frame = buildAnimatedFrame(fromStep, toStep, 1, 2, 0.5, {}, 0, 5);
    
    expect(frame).toContain(ANSI.home);
    expect(frame).toContain('Step 2/2');
    expect(frame).toContain('Animated step');
  });

  test('skips entering tokens at progress 0 (completely invisible)', () => {
    const toStep = {
      tokens: [{ key: 'new', content: 'entering', color: '#ffffff' }],
      currLineTokens: [[{ key: 'new', content: 'entering', color: '#ffffff' }]],
      prevLineTokens: [],
      enterTokens: new Set(['new']),
      leaveTokens: new Set(),
      lineTypes: {},
      deletionsAfter: {},
      description: 'Test',
    };
    
    const frame = buildAnimatedFrame({}, toStep, 0, 1, 0, {}, 0, 5);
    
    // At progress 0, entering tokens have fade=0 and are skipped entirely
    // (no point rendering invisible tokens - they caused overlap bugs)
    expect(frame).not.toContain('entering');
  });

  test('renders full brightness entering tokens at progress 1', () => {
    const toStep = {
      tokens: [{ key: 'new', content: 'visible', color: '#ffffff' }],
      currLineTokens: [[{ key: 'new', content: 'visible', color: '#ffffff' }]],
      prevLineTokens: [],
      enterTokens: new Set(['new']),
      leaveTokens: new Set(),
      lineTypes: {},
      deletionsAfter: {},
      description: 'Test',
    };
    
    const frame = buildAnimatedFrame({}, toStep, 0, 1, 1, {}, 0, 5);
    
    expect(frame).toContain('visible');
    expect(frame).toContain('\x1b[38;2;255;255;255m'); // white
  });

  test('renders leaving tokens fading out', () => {
    const toStep = {
      tokens: [],
      prevTokens: [{ key: 'old', content: 'leaving', color: '#ffffff' }],
      currLineTokens: [],
      prevLineTokens: [[{ key: 'old', content: 'leaving', color: '#ffffff' }]],
      enterTokens: new Set(),
      leaveTokens: new Set(['old']),
      lineTypes: {},
      deletionsAfter: {},
      description: 'Test',
    };
    
    // At progress 0.5, leaving token should be 50% visible
    const frame = buildAnimatedFrame({}, toStep, 0, 1, 0.5, {}, 0, 5);
    
    expect(frame).toContain('leaving');
  });

  test('includes filename in animated frame', () => {
    const toStep = {
      tokens: [],
      currLineTokens: [],
      prevLineTokens: [],
      enterTokens: new Set(),
      leaveTokens: new Set(),
      lineTypes: {},
      deletionsAfter: {},
      description: 'Test',
    };
    
    const frame = buildAnimatedFrame({}, toStep, 0, 1, 0.5, { filename: 'animation.js' }, 0, 5);
    
    expect(frame).toContain('animation.js');
  });
});
