import { describe, expect, test } from 'bun:test';
import {
  groupTokensByLine,
  buildTokenPositions,
  renderTokens,
  renderTokensWithFade,
  computeTokenTransition,
  computeVirtualFromPositions,
  computeVirtualToPositions,
} from '../lib/tokens.js';

describe('groupTokensByLine', () => {
  test('groups tokens by newline characters', () => {
    const tokens = [
      { key: '1', content: 'const' },
      { key: '2', content: ' ' },
      { key: '3', content: 'x' },
      { key: '4', content: '\n' },
      { key: '5', content: 'return' },
      { key: '6', content: ' ' },
      { key: '7', content: 'x' },
    ];
    
    const result = groupTokensByLine(tokens);
    
    expect(result).toHaveLength(2);
    expect(result[0]).toHaveLength(3);
    expect(result[0][0].content).toBe('const');
    expect(result[1]).toHaveLength(3);
    expect(result[1][0].content).toBe('return');
  });

  test('handles empty token array', () => {
    expect(groupTokensByLine([])).toEqual([]);
  });

  test('handles single line without trailing newline', () => {
    const tokens = [
      { key: '1', content: 'hello' },
    ];
    
    const result = groupTokensByLine(tokens);
    expect(result).toHaveLength(1);
    expect(result[0][0].content).toBe('hello');
  });

  test('handles multiple newlines (empty lines)', () => {
    const tokens = [
      { key: '1', content: 'a' },
      { key: '2', content: '\n' },
      { key: '3', content: '\n' },
      { key: '4', content: 'b' },
    ];
    
    const result = groupTokensByLine(tokens);
    expect(result).toHaveLength(3);
    expect(result[0]).toHaveLength(1);
    expect(result[1]).toHaveLength(0); // empty line
    expect(result[2]).toHaveLength(1);
  });
});

describe('buildTokenPositions', () => {
  test('builds position map from line tokens', () => {
    const lineTokens = [
      [
        { key: 'a', content: 'const' },
        { key: 'b', content: ' ' },
        { key: 'c', content: 'x' },
      ],
      [
        { key: 'd', content: 'return' },
      ],
    ];
    
    const positions = buildTokenPositions(lineTokens);
    
    expect(positions.get('a')).toEqual({ line: 0, x: 0, width: 5 });
    expect(positions.get('b')).toEqual({ line: 0, x: 5, width: 1 });
    expect(positions.get('c')).toEqual({ line: 0, x: 6, width: 1 });
    expect(positions.get('d')).toEqual({ line: 1, x: 0, width: 6 });
  });

  test('handles empty lines', () => {
    const lineTokens = [
      [],
      [{ key: 'a', content: 'x' }],
    ];
    
    const positions = buildTokenPositions(lineTokens);
    expect(positions.get('a')).toEqual({ line: 1, x: 0, width: 1 });
  });

  test('skips newline tokens', () => {
    const lineTokens = [
      [
        { key: 'a', content: 'x' },
        { key: 'n', content: '\n' },
      ],
    ];
    
    const positions = buildTokenPositions(lineTokens);
    expect(positions.get('a')).toBeDefined();
    expect(positions.get('n')).toBeUndefined();
  });
});

describe('renderTokens', () => {
  test('renders tokens with colors', () => {
    const tokens = [
      { key: '1', content: 'const', color: '#ff0000' },
      { key: '2', content: ' ', color: '#ffffff' },
    ];
    
    const result = renderTokens(tokens);
    
    expect(result).toContain('const');
    expect(result).toContain(' ');
    expect(result).toContain('\x1b[38;2;255;0;0m'); // red
    expect(result).toContain('\x1b[0m'); // reset
  });

  test('applies fade to all tokens', () => {
    const tokens = [
      { key: '1', content: 'x', color: '#ffffff' },
    ];
    
    const result = renderTokens(tokens, 0.5);
    expect(result).toContain('\x1b[38;2;127;127;127m'); // faded white
  });

  test('uses default white for missing color', () => {
    const tokens = [
      { key: '1', content: 'x' },
    ];
    
    const result = renderTokens(tokens);
    expect(result).toContain('\x1b[38;2;255;255;255m');
  });

  test('skips newline tokens', () => {
    const tokens = [
      { key: '1', content: 'a', color: '#ffffff' },
      { key: '2', content: '\n', color: '#ffffff' },
      { key: '3', content: 'b', color: '#ffffff' },
    ];
    
    const result = renderTokens(tokens);
    expect(result).toContain('a');
    expect(result).toContain('b');
    expect(result).not.toContain('\n');
  });
});

describe('renderTokensWithFade', () => {
  test('applies per-token fade from map', () => {
    const tokens = [
      { key: 'a', content: 'x', color: '#ffffff' },
      { key: 'b', content: 'y', color: '#ffffff' },
    ];
    
    const fadeMap = new Map([['a', 0.5]]);
    const result = renderTokensWithFade(tokens, fadeMap, 1);
    
    // Token 'a' should be faded
    expect(result).toContain('\x1b[38;2;127;127;127m'); // faded
    // Token 'b' should be full brightness
    expect(result).toContain('\x1b[38;2;255;255;255m'); // full
  });

  test('uses default fade for tokens not in map', () => {
    const tokens = [
      { key: 'a', content: 'x', color: '#ffffff' },
    ];
    
    const fadeMap = new Map();
    const result = renderTokensWithFade(tokens, fadeMap, 0.5);
    
    expect(result).toContain('\x1b[38;2;127;127;127m');
  });

  test('handles null fadeMap', () => {
    const tokens = [
      { key: 'a', content: 'x', color: '#ffffff' },
    ];
    
    const result = renderTokensWithFade(tokens, null, 1);
    expect(result).toContain('\x1b[38;2;255;255;255m');
  });
});

describe('computeTokenTransition', () => {
  test('returns empty sets for null inputs', () => {
    const result = computeTokenTransition(null, null);
    
    expect(result.tokens).toEqual([]);
    expect(result.enterTokens.size).toBe(0);
    expect(result.leaveTokens.size).toBe(0);
    expect(result.moveTokens.size).toBe(0);
  });

  test('identifies entering tokens', () => {
    const prev = {
      tokens: [{ key: 'a', content: 'x' }],
    };
    const curr = {
      tokens: [
        { key: 'a', content: 'x' },
        { key: 'b', content: 'y' },
      ],
    };
    
    const result = computeTokenTransition(prev, curr);
    
    expect(result.enterTokens.has('b')).toBe(true);
    expect(result.enterTokens.has('a')).toBe(false);
  });

  test('identifies leaving tokens', () => {
    const prev = {
      tokens: [
        { key: 'a', content: 'x' },
        { key: 'b', content: 'y' },
      ],
    };
    const curr = {
      tokens: [{ key: 'a', content: 'x' }],
    };
    
    const result = computeTokenTransition(prev, curr);
    
    expect(result.leaveTokens.has('b')).toBe(true);
    expect(result.leaveTokens.has('a')).toBe(false);
  });

  test('identifies moving tokens', () => {
    const prev = {
      tokens: [
        { key: 'a', content: 'x' },
        { key: 'n1', content: '\n' },
        { key: 'b', content: 'y' },
      ],
    };
    const curr = {
      tokens: [
        { key: 'b', content: 'y' },
        { key: 'n1', content: '\n' },
        { key: 'a', content: 'x' },
      ],
    };
    
    const result = computeTokenTransition(prev, curr);
    
    expect(result.moveTokens.has('a')).toBe(true);
    expect(result.moveTokens.has('b')).toBe(true);
    expect(result.moveTokens.get('a')).toEqual({ fromLine: 0, toLine: 1 });
    expect(result.moveTokens.get('b')).toEqual({ fromLine: 1, toLine: 0 });
  });

  test('computes line types for additions', () => {
    const prev = {
      tokens: [{ key: 'a', content: 'x' }],
    };
    const curr = {
      tokens: [
        { key: 'a', content: 'x' },
        { key: 'n', content: '\n' },
        { key: 'b', content: 'new' },
      ],
    };
    
    const result = computeTokenTransition(prev, curr);
    
    expect(result.lineTypes[1]).toBe('add');
  });

  test('computes line types for modifications', () => {
    const prev = {
      tokens: [
        { key: 'a', content: 'const' },
        { key: 'b', content: ' x' },
      ],
    };
    const curr = {
      tokens: [
        { key: 'a', content: 'const' },
        { key: 'c', content: ' y' }, // new token
      ],
    };
    
    const result = computeTokenTransition(prev, curr);
    
    expect(result.lineTypes[0]).toBe('modify');
  });
});

describe('computeVirtualFromPositions', () => {
  test('creates virtual positions for entering tokens', () => {
    const currLineTokens = [
      [{ key: 'new', content: 'hello' }],
    ];
    const prevLineTokens = [];
    const toPositions = new Map([['new', { line: 0, x: 0, width: 5 }]]);
    const fromPositions = new Map();
    const enterTokens = new Set(['new']);
    
    const result = computeVirtualFromPositions(
      currLineTokens,
      prevLineTokens,
      toPositions,
      fromPositions,
      enterTokens
    );
    
    expect(result.get('new')).toEqual({ line: 0, x: 0, width: 5 });
  });

  test('ignores non-entering tokens', () => {
    const currLineTokens = [
      [{ key: 'existing', content: 'hi' }],
    ];
    const toPositions = new Map([['existing', { line: 0, x: 0, width: 2 }]]);
    const enterTokens = new Set();
    
    const result = computeVirtualFromPositions(
      currLineTokens,
      [],
      toPositions,
      new Map(),
      enterTokens
    );
    
    expect(result.has('existing')).toBe(false);
  });
});

describe('computeVirtualToPositions', () => {
  test('creates virtual positions for leaving tokens', () => {
    const prevLineTokens = [
      [{ key: 'old', content: 'bye' }],
    ];
    const currLineTokens = [];
    const fromPositions = new Map([['old', { line: 0, x: 0, width: 3 }]]);
    const leaveTokens = new Set(['old']);
    
    const result = computeVirtualToPositions(
      prevLineTokens,
      currLineTokens,
      new Map(),
      fromPositions,
      leaveTokens
    );
    
    expect(result.get('old')).toEqual({ line: 0, x: 0, width: 0 });
  });
});
