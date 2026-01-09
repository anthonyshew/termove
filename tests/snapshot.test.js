import { describe, expect, test } from 'bun:test';
import { buildFrame, buildAnimatedFrame } from '../lib/frame.js';
import { computeTokenTransition, groupTokensByLine, buildTokenPositions } from '../lib/tokens.js';
import { easeInOutCubic } from '../lib/easing.js';

/**
 * Strip ANSI escape codes from a string for readable snapshots.
 */
function stripAnsi(str) {
  // eslint-disable-next-line no-control-regex
  return str.replace(/\x1b\[[0-9;]*m/g, '').replace(/\x1b\[\?25[lh]/g, '').replace(/\x1b\[2J/g, '').replace(/\x1b\[H/g, '').replace(/\x1b\[K/g, '');
}

/**
 * Extract ANSI color codes and create a color map for visualization.
 * Returns object with { text, colorMap } where colorMap shows fade levels.
 */
function extractColorInfo(str) {
  const lines = str.split('\n');
  const result = [];
  
  for (const line of lines) {
    let cleanLine = '';
    let fadeIndicators = '';
    let currentFade = 1;
    let i = 0;
    
    while (i < line.length) {
      // Check for ANSI escape sequence
      if (line[i] === '\x1b' && line[i + 1] === '[') {
        // Find the end of the escape sequence
        let j = i + 2;
        while (j < line.length && line[j] !== 'm') j++;
        
        const code = line.slice(i + 2, j);
        
        // Parse 24-bit color: 38;2;R;G;B
        if (code.startsWith('38;2;')) {
          const parts = code.split(';');
          if (parts.length >= 5) {
            const r = parseInt(parts[2]);
            const g = parseInt(parts[3]);
            const b = parseInt(parts[4]);
            // Estimate fade from color intensity (assuming white base)
            const maxChannel = Math.max(r, g, b);
            currentFade = maxChannel / 255;
          }
        } else if (code === '0') {
          currentFade = 1; // reset
        }
        
        i = j + 1;
        continue;
      }
      
      cleanLine += line[i];
      
      // Create fade indicator: █ for full, ▓ for partial, ░ for low, space for zero
      if (line[i] !== ' ' && line[i] !== '\t') {
        if (currentFade >= 0.9) {
          fadeIndicators += '█';
        } else if (currentFade >= 0.5) {
          fadeIndicators += '▓';
        } else if (currentFade >= 0.25) {
          fadeIndicators += '▒';
        } else if (currentFade > 0) {
          fadeIndicators += '░';
        } else {
          fadeIndicators += ' ';
        }
      } else {
        fadeIndicators += line[i];
      }
      
      i++;
    }
    
    result.push({ text: cleanLine, fades: fadeIndicators });
  }
  
  return result;
}

/**
 * Create a visual representation of animation state.
 * Shows both the text content and fade levels.
 */
function createAnimationSnapshot(frame, metadata = {}) {
  const colorInfo = extractColorInfo(frame);
  const stripped = stripAnsi(frame);
  
  let snapshot = '';
  
  // Add metadata header
  if (Object.keys(metadata).length > 0) {
    snapshot += '=== Animation State ===\n';
    for (const [key, value] of Object.entries(metadata)) {
      snapshot += `${key}: ${value}\n`;
    }
    snapshot += '\n';
  }
  
  snapshot += '=== Visual Output ===\n';
  snapshot += stripped;
  
  // Add fade visualization for content lines only
  snapshot += '\n=== Fade Levels (█=100% ▓=50-90% ▒=25-50% ░=0-25%) ===\n';
  
  const lines = stripped.split('\n');
  const contentStart = lines.findIndex(l => l.includes('│') && /\d/.test(l));
  const contentEnd = lines.findIndex((l, i) => i > contentStart && l.includes('┴'));
  
  if (contentStart >= 0 && contentEnd > contentStart) {
    for (let i = contentStart; i < contentEnd; i++) {
      if (colorInfo[i]) {
        snapshot += colorInfo[i].fades + '\n';
      }
    }
  }
  
  return snapshot;
}

/**
 * Create mock tokens with keys and colors for testing.
 */
function createTokens(lines) {
  const tokens = [];
  let keyCounter = 0;
  
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Simple tokenization: split by spaces, keeping spaces as tokens
    const parts = line.split(/(\s+)/);
    
    for (const part of parts) {
      if (part.length > 0) {
        tokens.push({
          key: `t${keyCounter++}`,
          content: part,
          color: part.trim() ? '#ffffff' : '#888888',
        });
      }
    }
    
    if (i < lines.length - 1) {
      tokens.push({ key: `n${i}`, content: '\n', color: '#ffffff' });
    }
  }
  
  return tokens;
}

/**
 * Create a step object from code lines.
 */
function createStep(lines, description = 'Test step') {
  const tokens = createTokens(lines);
  const currLineTokens = groupTokensByLine(tokens);
  
  return {
    tokens,
    currLineTokens,
    lineTypes: {},
    deletionsAfter: {},
    enterTokens: new Set(),
    leaveTokens: new Set(),
    description,
  };
}

/**
 * Create transition data between two steps.
 */
function createTransition(fromLines, toLines, fromDesc = 'From', toDesc = 'To') {
  const fromTokens = createTokens(fromLines);
  const toTokens = createTokens(toLines);
  
  const fromStep = {
    tokens: fromTokens,
    currLineTokens: groupTokensByLine(fromTokens),
    keyedTokens: { tokens: fromTokens },
    description: fromDesc,
  };
  
  const toKeyedTokens = { tokens: toTokens };
  const fromKeyedTokens = { tokens: fromTokens };
  
  const transition = computeTokenTransition(fromKeyedTokens, toKeyedTokens);
  
  const toStep = {
    tokens: toTokens,
    prevTokens: fromTokens,
    currLineTokens: groupTokensByLine(toTokens),
    prevLineTokens: groupTokensByLine(fromTokens),
    keyedTokens: toKeyedTokens,
    description: toDesc,
    ...transition,
  };
  
  return { fromStep, toStep };
}

/**
 * Compute detailed animation state for debugging.
 */
function computeAnimationState(fromStep, toStep, progress) {
  const easedProgress = easeInOutCubic(progress);
  const { enterTokens, leaveTokens, currLineTokens, prevLineTokens } = toStep;
  
  const fromPositions = prevLineTokens ? buildTokenPositions(prevLineTokens) : new Map();
  const toPositions = buildTokenPositions(currLineTokens);
  
  const tokenStates = [];
  
  // Staying/entering tokens
  for (const token of toStep.tokens) {
    if (token.content === '\n') continue;
    
    const toPos = toPositions.get(token.key);
    const fromPos = fromPositions.get(token.key);
    const isEntering = enterTokens.has(token.key);
    
    let interpolatedLine, interpolatedX, fade;
    
    if (isEntering) {
      interpolatedLine = toPos?.line ?? 0;
      interpolatedX = toPos?.x ?? 0;
      fade = easedProgress;
    } else if (fromPos && toPos) {
      interpolatedLine = fromPos.line + (toPos.line - fromPos.line) * easedProgress;
      interpolatedX = fromPos.x + (toPos.x - fromPos.x) * easedProgress;
      fade = 1;
    } else {
      interpolatedLine = toPos?.line ?? 0;
      interpolatedX = toPos?.x ?? 0;
      fade = 1;
    }
    
    tokenStates.push({
      content: token.content,
      type: isEntering ? 'enter' : 'stay',
      fromLine: fromPos?.line,
      toLine: toPos?.line,
      currentLine: interpolatedLine,
      fromX: fromPos?.x,
      toX: toPos?.x,
      currentX: interpolatedX,
      fade: Math.round(fade * 100),
    });
  }
  
  // Leaving tokens
  for (const token of (toStep.prevTokens || [])) {
    if (token.content === '\n') continue;
    if (!leaveTokens.has(token.key)) continue;
    
    const fromPos = fromPositions.get(token.key);
    
    tokenStates.push({
      content: token.content,
      type: 'leave',
      fromLine: fromPos?.line,
      toLine: null,
      currentLine: fromPos?.line,
      fromX: fromPos?.x,
      toX: null,
      currentX: fromPos?.x,
      fade: Math.round((1 - easedProgress) * 100),
    });
  }
  
  return tokenStates;
}

/**
 * Format token states for snapshot.
 */
function formatTokenStates(states) {
  let output = '=== Token States ===\n';
  output += 'Content          | Type  | Line (from→to→cur) | X (from→to→cur)    | Fade\n';
  output += '-----------------|-------|---------------------|--------------------|----- \n';
  
  for (const s of states) {
    const content = s.content.padEnd(16).slice(0, 16);
    const type = s.type.padEnd(5);
    const lineInfo = `${s.fromLine ?? '-'}→${s.toLine ?? '-'}→${s.currentLine?.toFixed(1) ?? '-'}`.padEnd(19);
    const xInfo = `${s.fromX ?? '-'}→${s.toX ?? '-'}→${s.currentX?.toFixed(1) ?? '-'}`.padEnd(18);
    const fade = `${s.fade}%`;
    
    output += `${content} | ${type} | ${lineInfo} | ${xInfo} | ${fade}\n`;
  }
  
  return output;
}

describe('Static Frame Snapshots', () => {
  test('single line code', () => {
    const step = createStep(['const x = 1;'], 'Simple assignment');
    const frame = buildFrame(step, 0, 1, 1, null, { filename: 'test.js' }, 1, 5);
    const snapshot = createAnimationSnapshot(frame, { type: 'static', step: '1/1' });
    
    expect(snapshot).toMatchSnapshot();
  });

  test('multi-line code', () => {
    const step = createStep([
      'function add(a, b) {',
      '  return a + b;',
      '}',
    ], 'Function definition');
    const frame = buildFrame(step, 0, 3, 1, null, { filename: 'math.js' }, 1, 5);
    const snapshot = createAnimationSnapshot(frame, { type: 'static', step: '1/3' });
    
    expect(snapshot).toMatchSnapshot();
  });

  test('with add line type', () => {
    const step = createStep([
      'const x = 1;',
      'const y = 2;',
    ], 'Added line');
    step.lineTypes = { 1: 'add' };
    
    const frame = buildFrame(step, 1, 3, 1, null, {}, 1, 5);
    const snapshot = createAnimationSnapshot(frame, { type: 'static', lineTypes: 'line 2 = add' });
    
    expect(snapshot).toMatchSnapshot();
  });

  test('with modify line type', () => {
    const step = createStep([
      'const x = 1;',
      'const y = 2;',
    ], 'Modified line');
    step.lineTypes = { 0: 'modify' };
    
    const frame = buildFrame(step, 1, 3, 1, null, {}, 1, 5);
    const snapshot = createAnimationSnapshot(frame, { type: 'static', lineTypes: 'line 1 = modify' });
    
    expect(snapshot).toMatchSnapshot();
  });

  test('gutter fade at 0%', () => {
    const step = createStep(['const x = 1;'], 'Faded gutter');
    step.lineTypes = { 0: 'add' };
    
    const frame = buildFrame(step, 0, 1, 1, null, {}, 0, 5);
    const snapshot = createAnimationSnapshot(frame, { type: 'static', gutterFade: '0%' });
    
    expect(snapshot).toMatchSnapshot();
  });

  test('gutter fade at 50%', () => {
    const step = createStep(['const x = 1;'], 'Half-faded gutter');
    step.lineTypes = { 0: 'add' };
    
    const frame = buildFrame(step, 0, 1, 1, null, {}, 0.5, 5);
    const snapshot = createAnimationSnapshot(frame, { type: 'static', gutterFade: '50%' });
    
    expect(snapshot).toMatchSnapshot();
  });
});

describe('Animation Frame Snapshots - Token Addition', () => {
  const progressPoints = [0, 0.25, 0.5, 0.75, 1];
  
  for (const progress of progressPoints) {
    test(`adding line - progress ${progress * 100}%`, () => {
      const { fromStep, toStep } = createTransition(
        ['const x = 1;'],
        ['const x = 1;', 'const y = 2;'],
        'Before',
        'After adding line'
      );
      
      const frame = buildAnimatedFrame(fromStep, toStep, 1, 2, progress, {}, 0, 5);
      const tokenStates = computeAnimationState(fromStep, toStep, progress);
      
      let snapshot = createAnimationSnapshot(frame, { 
        type: 'animation',
        transition: 'add line',
        progress: `${progress * 100}%`,
        easedProgress: `${(easeInOutCubic(progress) * 100).toFixed(1)}%`
      });
      snapshot += '\n' + formatTokenStates(tokenStates);
      
      expect(snapshot).toMatchSnapshot();
    });
  }
});

describe('Animation Frame Snapshots - Token Removal', () => {
  const progressPoints = [0, 0.5, 1];
  
  for (const progress of progressPoints) {
    test(`removing line - progress ${progress * 100}%`, () => {
      const { fromStep, toStep } = createTransition(
        ['const x = 1;', 'const y = 2;'],
        ['const x = 1;'],
        'Before',
        'After removing line'
      );
      
      const frame = buildAnimatedFrame(fromStep, toStep, 1, 2, progress, {}, 0, 5);
      const tokenStates = computeAnimationState(fromStep, toStep, progress);
      
      let snapshot = createAnimationSnapshot(frame, { 
        type: 'animation',
        transition: 'remove line',
        progress: `${progress * 100}%`,
        easedProgress: `${(easeInOutCubic(progress) * 100).toFixed(1)}%`
      });
      snapshot += '\n' + formatTokenStates(tokenStates);
      
      expect(snapshot).toMatchSnapshot();
    });
  }
});

describe('Animation Frame Snapshots - Token Modification', () => {
  const progressPoints = [0, 0.5, 1];
  
  for (const progress of progressPoints) {
    test(`modifying value - progress ${progress * 100}%`, () => {
      const { fromStep, toStep } = createTransition(
        ['const x = 1;'],
        ['const x = 42;'],
        'Before',
        'After change'
      );
      
      const frame = buildAnimatedFrame(fromStep, toStep, 1, 2, progress, {}, 0, 5);
      const tokenStates = computeAnimationState(fromStep, toStep, progress);
      
      let snapshot = createAnimationSnapshot(frame, { 
        type: 'animation',
        transition: 'modify value',
        progress: `${progress * 100}%`,
        easedProgress: `${(easeInOutCubic(progress) * 100).toFixed(1)}%`
      });
      snapshot += '\n' + formatTokenStates(tokenStates);
      
      expect(snapshot).toMatchSnapshot();
    });
  }
});

describe('Animation Frame Snapshots - Complex Transitions', () => {
  test('multi-line insertion - progress 0%', () => {
    const { fromStep, toStep } = createTransition(
      [
        'function greet() {',
        '  return "hello";',
        '}',
      ],
      [
        'function greet() {',
        '  const name = "world";',
        '  return "hello " + name;',
        '}',
      ],
      'Before',
      'After adding variable'
    );
    
    const frame = buildAnimatedFrame(fromStep, toStep, 1, 2, 0, {}, 0, 6);
    const tokenStates = computeAnimationState(fromStep, toStep, 0);
    
    let snapshot = createAnimationSnapshot(frame, { 
      type: 'animation',
      transition: 'multi-line insert',
      progress: '0%'
    });
    snapshot += '\n' + formatTokenStates(tokenStates);
    
    expect(snapshot).toMatchSnapshot();
  });

  test('multi-line insertion - progress 50%', () => {
    const { fromStep, toStep } = createTransition(
      [
        'function greet() {',
        '  return "hello";',
        '}',
      ],
      [
        'function greet() {',
        '  const name = "world";',
        '  return "hello " + name;',
        '}',
      ],
      'Before',
      'After adding variable'
    );
    
    const frame = buildAnimatedFrame(fromStep, toStep, 1, 2, 0.5, {}, 0, 6);
    const tokenStates = computeAnimationState(fromStep, toStep, 0.5);
    
    let snapshot = createAnimationSnapshot(frame, { 
      type: 'animation',
      transition: 'multi-line insert',
      progress: '50%'
    });
    snapshot += '\n' + formatTokenStates(tokenStates);
    
    expect(snapshot).toMatchSnapshot();
  });

  test('multi-line insertion - progress 100%', () => {
    const { fromStep, toStep } = createTransition(
      [
        'function greet() {',
        '  return "hello";',
        '}',
      ],
      [
        'function greet() {',
        '  const name = "world";',
        '  return "hello " + name;',
        '}',
      ],
      'Before',
      'After adding variable'
    );
    
    const frame = buildAnimatedFrame(fromStep, toStep, 1, 2, 1, {}, 0, 6);
    const tokenStates = computeAnimationState(fromStep, toStep, 1);
    
    let snapshot = createAnimationSnapshot(frame, { 
      type: 'animation',
      transition: 'multi-line insert',
      progress: '100%'
    });
    snapshot += '\n' + formatTokenStates(tokenStates);
    
    expect(snapshot).toMatchSnapshot();
  });

  test('complete rewrite - progress 50%', () => {
    const { fromStep, toStep } = createTransition(
      ['var x = 1;'],
      ['const y = 2;'],
      'Old code',
      'New code'
    );
    
    const frame = buildAnimatedFrame(fromStep, toStep, 1, 2, 0.5, {}, 0, 5);
    const tokenStates = computeAnimationState(fromStep, toStep, 0.5);
    
    let snapshot = createAnimationSnapshot(frame, { 
      type: 'animation',
      transition: 'complete rewrite',
      progress: '50%'
    });
    snapshot += '\n' + formatTokenStates(tokenStates);
    
    expect(snapshot).toMatchSnapshot();
  });
});

describe('Edge Cases', () => {
  test('empty to content - progress 50%', () => {
    const { fromStep, toStep } = createTransition(
      [''],
      ['const x = 1;'],
      'Empty',
      'With code'
    );
    
    const frame = buildAnimatedFrame(fromStep, toStep, 1, 2, 0.5, {}, 0, 5);
    const snapshot = createAnimationSnapshot(frame, { type: 'edge-case', scenario: 'empty→content' });
    
    expect(snapshot).toMatchSnapshot();
  });

  test('content to empty - progress 50%', () => {
    const { fromStep, toStep } = createTransition(
      ['const x = 1;'],
      [''],
      'With code',
      'Empty'
    );
    
    const frame = buildAnimatedFrame(fromStep, toStep, 1, 2, 0.5, {}, 0, 5);
    const snapshot = createAnimationSnapshot(frame, { type: 'edge-case', scenario: 'content→empty' });
    
    expect(snapshot).toMatchSnapshot();
  });

  test('very long line', () => {
    const longLine = 'const veryLongVariableName = "this is a very long string that might cause layout issues";';
    const step = createStep([longLine], 'Long line');
    const frame = buildFrame(step, 0, 1, 1, null, {}, 1, 5);
    const snapshot = createAnimationSnapshot(frame, { type: 'edge-case', scenario: 'long line' });
    
    expect(snapshot).toMatchSnapshot();
  });

  test('many lines', () => {
    const lines = Array.from({ length: 15 }, (_, i) => `const line${i} = ${i};`);
    const step = createStep(lines, 'Many lines');
    const frame = buildFrame(step, 0, 1, 1, null, {}, 1, 15);
    const snapshot = createAnimationSnapshot(frame, { type: 'edge-case', scenario: '15 lines' });
    
    expect(snapshot).toMatchSnapshot();
  });
});
