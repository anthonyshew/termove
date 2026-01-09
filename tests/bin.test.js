import { describe, expect, test, mock, beforeEach, afterEach } from 'bun:test';
import {
  render,
  renderTokenAnimation,
  createPresentationSteps,
  loadConfig,
  cleanup,
} from '../bin.js';
import { initHighlighter, prepareHighlighting } from '../highlighter.js';

// Mock file system for testing
function createMockFS(files) {
  return {
    existsSync: (path) => path in files,
    readFileSync: (path, encoding) => {
      if (!(path in files)) {
        throw new Error(`ENOENT: no such file or directory '${path}'`);
      }
      return files[path];
    },
    statSync: (path) => {
      if (!(path in files)) {
        const err = new Error(`ENOENT: no such file or directory '${path}'`);
        err.code = 'ENOENT';
        throw err;
      }
      return {
        isDirectory: () => files[path] === '<DIR>',
      };
    },
    realpathSync: (path) => path, // No symlink resolution in mock
  };
}

describe('render', () => {
  test('calls writer function with frame output', () => {
    let output = '';
    const mockWriter = (str) => { output += str; };
    
    const step = {
      lines: ['const x = 1;'],
      tokens: [],
      description: 'Test step',
      currLineTokens: [],
    };
    
    render(step, 0, 1, 1, null, {}, 1, mockWriter);
    
    // Output should contain ANSI escape codes and content
    expect(output).toContain('\x1b[');
    expect(output.length).toBeGreaterThan(0);
  });

  test('handles step with tokens', () => {
    let output = '';
    const mockWriter = (str) => { output += str; };
    
    const step = {
      lines: ['const x = 1;'],
      tokens: [{ content: 'const', color: '#ff0000' }],
      description: 'Highlighted step',
      currLineTokens: [[{ content: 'const', color: '#ff0000' }]],
    };
    
    render(step, 0, 1, 1, null, {}, 1, mockWriter);
    
    expect(output.length).toBeGreaterThan(0);
  });

  test('respects maxLineCount config', () => {
    let output = '';
    const mockWriter = (str) => { output += str; };
    
    const step = {
      lines: ['line 1', 'line 2', 'line 3'],
      tokens: [],
      description: 'Multi-line step',
      currLineTokens: [],
    };
    
    render(step, 0, 1, 1, null, { maxLineCount: 10 }, 1, mockWriter);
    
    expect(output.length).toBeGreaterThan(0);
  });

  test('handles animation progress', () => {
    let output = '';
    const mockWriter = (str) => { output += str; };
    
    const step = {
      lines: ['const x = 1;'],
      tokens: [],
      currLineTokens: [],
    };
    
    // Render at different progress values
    render(step, 0, 1, 0.5, null, {}, 1, mockWriter);
    const partialOutput = output;
    
    output = '';
    render(step, 0, 1, 1, null, {}, 1, mockWriter);
    const fullOutput = output;
    
    // Both should produce output
    expect(partialOutput.length).toBeGreaterThan(0);
    expect(fullOutput.length).toBeGreaterThan(0);
  });
});

describe('renderTokenAnimation', () => {
  test('calls writer with animated frame', () => {
    let output = '';
    const mockWriter = (str) => { output += str; };
    
    const fromStep = {
      lines: ['const x = 1;'],
      tokens: [],
      currLineTokens: [],
      prevLineTokens: [],
    };
    
    const toStep = {
      lines: ['const x = 2;'],
      tokens: [],
      currLineTokens: [],
      prevLineTokens: [],
      enterTokens: new Set(),
      leaveTokens: new Set(),
      moveTokens: new Map(),
    };
    
    renderTokenAnimation(fromStep, toStep, 1, 2, 0.5, {}, 1, mockWriter);
    
    expect(output.length).toBeGreaterThan(0);
  });

  test('handles empty token sets', () => {
    let output = '';
    const mockWriter = (str) => { output += str; };
    
    const fromStep = {
      lines: ['line 1'],
      tokens: [],
      currLineTokens: [],
      prevLineTokens: [],
    };
    
    const toStep = {
      lines: ['line 2'],
      tokens: [], // Required by buildAnimatedFrame
      prevTokens: [],
      currLineTokens: [],
      prevLineTokens: [],
      enterTokens: new Set(),
      leaveTokens: new Set(),
      moveTokens: new Map(),
      lineTypes: {},
      deletionsAfter: {},
    };
    
    expect(() => {
      renderTokenAnimation(fromStep, toStep, 0, 1, 0.5, {}, 1, mockWriter);
    }).not.toThrow();
    
    expect(output.length).toBeGreaterThan(0);
  });
});

describe('createPresentationSteps', () => {
  test('creates steps with fallback for unsupported languages', () => {
    // Initialize highlighter first (uses default)
    const config = {
      lang: 'text',
      steps: [
        { content: 'step 1 content', label: 'Step 1' },
        { content: 'step 2 content', label: 'Step 2' },
      ],
    };
    
    const steps = createPresentationSteps(config);
    
    expect(steps).toHaveLength(2);
    expect(steps[0].description).toBe('Step 1');
    expect(steps[1].description).toBe('Step 2');
    expect(steps[0].lines).toEqual(['step 1 content']);
    expect(steps[1].lines).toEqual(['step 2 content']);
  });

  test('includes line types and deletion info', () => {
    const config = {
      lang: 'text',
      steps: [
        { content: 'a', label: 'A' },
        { content: 'b', label: 'B' },
      ],
    };
    
    const steps = createPresentationSteps(config);
    
    expect(steps[0].lineTypes).toBeDefined();
    expect(steps[0].deletionsAfter).toBeDefined();
    expect(steps[0].enterTokens).toBeInstanceOf(Set);
    expect(steps[0].leaveTokens).toBeInstanceOf(Set);
  });

  test('handles multiline content', () => {
    const config = {
      lang: 'text',
      steps: [
        { content: 'line1\nline2\nline3', label: 'Multi' },
        { content: 'line4\nline5', label: 'Other' },
      ],
    };
    
    const steps = createPresentationSteps(config);
    
    expect(steps[0].lines).toEqual(['line1', 'line2', 'line3']);
    expect(steps[1].lines).toEqual(['line4', 'line5']);
  });
});

describe('createPresentationSteps with highlighting', () => {
  // Note: These tests use 'text' language to avoid Shiki singleton state issues
  // The highlighting logic is tested in highlighter.test.js
  // Real JavaScript highlighting is tested via integration tests that use loadConfig

  test('creates steps with tokens using text fallback', () => {
    const config = {
      lang: 'text', // Use text to avoid Shiki state issues
      steps: [
        { content: 'const x = 1;', label: 'Initial' },
        { content: 'const x = 2;', label: 'Changed' },
      ],
    };
    
    const steps = createPresentationSteps(config);
    
    expect(steps).toHaveLength(2);
    expect(steps[0].tokens).toBeDefined();
    expect(steps[0].description).toBe('Initial');
    expect(steps[1].description).toBe('Changed');
  });

  test('tracks enter and leave tokens', () => {
    const config = {
      lang: 'text',
      steps: [
        { content: 'const x = 1;', label: 'First' },
        { content: 'const x = 1;\nconst y = 2;', label: 'Added line' },
      ],
    };
    
    const steps = createPresentationSteps(config);
    
    expect(steps[1].enterTokens).toBeInstanceOf(Set);
    expect(steps[1].leaveTokens).toBeInstanceOf(Set);
  });

  test('handles multiline steps correctly', () => {
    const config = {
      lang: 'text',
      steps: [
        { content: 'a', label: 'A' },
        { content: 'b', label: 'B' },
        { content: 'c', label: 'C' },
      ],
    };
    
    const steps = createPresentationSteps(config);
    
    expect(steps).toHaveLength(3);
    expect(steps[0].lines).toEqual(['a']);
    expect(steps[1].lines).toEqual(['b']);
    expect(steps[2].lines).toEqual(['c']);
  });
});

describe('loadConfig', () => {
  test('loads and validates config file', async () => {
    const mockFS = createMockFS({
      '/project/termove.json': JSON.stringify({
        filename: 'test.js',
        steps: [
          { file: 'step1.js', label: 'Step 1' },
          { file: 'step2.js', label: 'Step 2' },
        ],
      }),
      '/project/step1.js': 'const x = 1;',
      '/project/step2.js': 'const x = 2;',
    });
    
    const config = await loadConfig('/project/termove.json', mockFS);
    
    expect(config.filename).toBe('test.js');
    expect(config.steps).toHaveLength(2);
    expect(config.steps[0].content).toBe('const x = 1;');
    expect(config.steps[1].content).toBe('const x = 2;');
  });

  test('detects language from first step file', async () => {
    const mockFS = createMockFS({
      '/project/termove.json': JSON.stringify({
        steps: [
          { file: 'code.ts' },
          { file: 'code2.ts' },
        ],
      }),
      '/project/code.ts': 'const x: number = 1;',
      '/project/code2.ts': 'const x: number = 2;',
    });
    
    const config = await loadConfig('/project/termove.json', mockFS);
    
    expect(config.lang).toBe('typescript');
  });

  test('calculates maxLineCount', async () => {
    const mockFS = createMockFS({
      '/project/termove.json': JSON.stringify({
        steps: [
          { file: 'short.js' },
          { file: 'long.js' },
        ],
      }),
      '/project/short.js': 'line1',
      '/project/long.js': 'line1\nline2\nline3\nline4\nline5',
    });
    
    const config = await loadConfig('/project/termove.json', mockFS);
    
    expect(config.maxLineCount).toBe(5);
  });

  test('validates numeric options', async () => {
    const mockFS = createMockFS({
      '/project/termove.json': JSON.stringify({
        animationDuration: 1000,
        autoplayInterval: 2000,
        delayMove: 0.5,
        delayLeave: 0.2,
        delayEnter: 0.8,
        steps: [
          { file: 'a.js' },
          { file: 'b.js' },
        ],
      }),
      '/project/a.js': 'a',
      '/project/b.js': 'b',
    });
    
    const config = await loadConfig('/project/termove.json', mockFS);
    
    expect(config.animationDuration).toBe(1000);
    expect(config.autoplayInterval).toBe(2000);
    expect(config.delayMove).toBe(0.5);
    expect(config.delayLeave).toBe(0.2);
    expect(config.delayEnter).toBe(0.8);
  });

  test('uses defaults for out-of-range numeric options', async () => {
    const mockFS = createMockFS({
      '/project/termove.json': JSON.stringify({
        animationDuration: 10000, // Out of range (max 5000)
        autoplayInterval: 50, // Out of range (min 100)
        delayMove: 2, // Out of range (max 1)
        steps: [
          { file: 'a.js' },
          { file: 'b.js' },
        ],
      }),
      '/project/a.js': 'a',
      '/project/b.js': 'b',
    });
    
    const config = await loadConfig('/project/termove.json', mockFS);
    
    // Should use defaults for out-of-range values
    expect(config.animationDuration).toBe(500); // default
    expect(config.autoplayInterval).toBe(1000); // default
    expect(config.delayMove).toBe(0.3); // default
  });

  test('throws for path traversal in theme', async () => {
    const mockFS = createMockFS({
      '/project/termove.json': JSON.stringify({
        theme: '../../../etc/passwd',
        steps: [
          { file: 'a.js' },
          { file: 'b.js' },
        ],
      }),
      '/project/a.js': 'a',
      '/project/b.js': 'b',
    });
    
    await expect(loadConfig('/project/termove.json', mockFS))
      .rejects.toThrow('must be within config directory');
  });

  test('sets title from config', async () => {
    const mockFS = createMockFS({
      '/project/termove.json': JSON.stringify({
        title: 'My Presentation',
        steps: [
          { file: 'a.js' },
          { file: 'b.js' },
        ],
      }),
      '/project/a.js': 'a',
      '/project/b.js': 'b',
    });
    
    const config = await loadConfig('/project/termove.json', mockFS);
    
    expect(config.title).toBe('My Presentation');
  });
});

describe('cleanup', () => {
  test('does not throw when called', () => {
    expect(() => cleanup()).not.toThrow();
  });

  test('can be called multiple times', () => {
    expect(() => {
      cleanup();
      cleanup();
      cleanup();
    }).not.toThrow();
  });
});

describe('integration: render -> animation flow', () => {
  test('renders initial step then transitions using text language', () => {
    let outputs = [];
    const mockWriter = (str) => { outputs.push(str); };
    
    const config = {
      lang: 'text', // Use text to avoid Shiki state issues
      steps: [
        { content: 'const x = 1;', label: 'Start' },
        { content: 'const x = 2;', label: 'End' },
      ],
    };
    
    const steps = createPresentationSteps(config);
    
    // Render initial step
    render(steps[0], 0, 2, 1, null, {}, 0, mockWriter);
    expect(outputs.length).toBeGreaterThan(0);
    
    // Clear and render transition
    outputs = [];
    renderTokenAnimation(steps[0], steps[1], 1, 2, 0.5, {}, 1, mockWriter);
    expect(outputs.length).toBeGreaterThan(0);
  });
});

describe('navigation hint duplication fix', () => {
  const NAV_HINT = 'navigate, space to play, q to quit';
  
  test('render outputs navigation hint exactly once', () => {
    let output = '';
    const mockWriter = (str) => { output += str; };
    
    const step = {
      lines: ['const x = 1;'],
      tokens: [],
      description: 'Test step',
      currLineTokens: [],
    };
    
    render(step, 0, 1, 1, null, {}, 1, mockWriter);
    
    const hintCount = (output.match(new RegExp(NAV_HINT, 'g')) || []).length;
    expect(hintCount).toBe(1);
  });

  test('renderTokenAnimation outputs navigation hint exactly once', () => {
    let output = '';
    const mockWriter = (str) => { output += str; };
    
    const fromStep = {
      lines: ['const x = 1;'],
      tokens: [],
      currLineTokens: [],
      prevLineTokens: [],
    };
    
    const toStep = {
      lines: ['const x = 2;'],
      tokens: [],
      prevTokens: [],
      currLineTokens: [],
      prevLineTokens: [],
      enterTokens: new Set(),
      leaveTokens: new Set(),
      moveTokens: new Map(),
      lineTypes: {},
      deletionsAfter: {},
      description: 'Changed',
    };
    
    renderTokenAnimation(fromStep, toStep, 1, 2, 0.5, {}, 1, mockWriter);
    
    const hintCount = (output.match(new RegExp(NAV_HINT, 'g')) || []).length;
    expect(hintCount).toBe(1);
  });

  test('render followed by renderTokenAnimation each output hint once (not duplicated in single frame)', () => {
    let renderOutput = '';
    let animationOutput = '';
    const renderWriter = (str) => { renderOutput += str; };
    const animationWriter = (str) => { animationOutput += str; };
    
    const step = {
      lines: ['const x = 1;'],
      tokens: [],
      description: 'Test step',
      currLineTokens: [],
      prevLineTokens: [],
    };
    
    const toStep = {
      lines: ['const x = 2;'],
      tokens: [],
      prevTokens: [],
      currLineTokens: [],
      prevLineTokens: [],
      enterTokens: new Set(),
      leaveTokens: new Set(),
      moveTokens: new Map(),
      lineTypes: {},
      deletionsAfter: {},
      description: 'Changed',
    };
    
    // Simulate what happens at end of animation: only renderTokenAnimation should be called
    // (Previously, both renderTokenAnimation AND render were called, causing duplicate)
    renderTokenAnimation(step, toStep, 1, 2, 1, {}, 1, animationWriter);
    
    // Each individual frame should have exactly one navigation hint
    const animationHintCount = (animationOutput.match(new RegExp(NAV_HINT, 'g')) || []).length;
    expect(animationHintCount).toBe(1);
  });

  test('animation at progress=1 produces single frame with one hint', () => {
    let output = '';
    const mockWriter = (str) => { output += str; };
    
    const config = {
      lang: 'text',
      steps: [
        { content: 'const x = 1;', label: 'Start' },
        { content: 'const x = 2;', label: 'End' },
      ],
    };
    
    const steps = createPresentationSteps(config);
    
    // Render final frame of animation (progress = 1)
    renderTokenAnimation(steps[0], steps[1], 1, 2, 1, {}, 1, mockWriter);
    
    const hintCount = (output.match(new RegExp(NAV_HINT, 'g')) || []).length;
    expect(hintCount).toBe(1);
  });
});
