import { describe, expect, test, beforeEach, afterEach } from 'bun:test';
import {
  Highlighter,
  detectLanguage,
  isFilePath,
  defaultHighlighter,
  initHighlighter,
  createMachine,
  getMachine,
  resetMachine,
  commitCode,
  getKeyedTokens,
  highlightLine,
  prepareHighlighting,
  getThemeName,
  getHighlighter,
} from '../highlighter.js';
import { safeJSONParse } from '../lib/config.js';
import path from 'path';

// Mock file system for testing theme loading
function createMockFS(files) {
  return {
    readFileSync: (filePath, encoding) => {
      if (!(filePath in files)) {
        throw new Error(`ENOENT: no such file or directory '${filePath}'`);
      }
      return files[filePath];
    },
  };
}

describe('detectLanguage', () => {
  test('detects JavaScript extensions', () => {
    expect(detectLanguage('file.js')).toBe('javascript');
    expect(detectLanguage('file.mjs')).toBe('javascript');
    expect(detectLanguage('file.cjs')).toBe('javascript');
  });

  test('detects TypeScript extensions', () => {
    expect(detectLanguage('file.ts')).toBe('typescript');
    expect(detectLanguage('file.mts')).toBe('typescript');
    expect(detectLanguage('file.cts')).toBe('typescript');
  });

  test('detects JSX/TSX extensions', () => {
    expect(detectLanguage('file.jsx')).toBe('jsx');
    expect(detectLanguage('file.tsx')).toBe('tsx');
  });

  test('detects Python extension', () => {
    expect(detectLanguage('file.py')).toBe('python');
  });

  test('detects Rust extension', () => {
    expect(detectLanguage('file.rs')).toBe('rust');
  });

  test('detects Go extension', () => {
    expect(detectLanguage('file.go')).toBe('go');
  });

  test('detects JSON extensions', () => {
    expect(detectLanguage('file.json')).toBe('json');
    expect(detectLanguage('file.jsonc')).toBe('jsonc');
  });

  test('detects Markdown extensions', () => {
    expect(detectLanguage('file.md')).toBe('markdown');
    expect(detectLanguage('file.mdx')).toBe('mdx');
  });

  test('detects shell extensions', () => {
    expect(detectLanguage('file.sh')).toBe('bash');
    expect(detectLanguage('file.bash')).toBe('bash');
    expect(detectLanguage('file.zsh')).toBe('bash');
  });

  test('detects YAML extensions', () => {
    expect(detectLanguage('file.yaml')).toBe('yaml');
    expect(detectLanguage('file.yml')).toBe('yaml');
  });

  test('detects CSS-family extensions', () => {
    expect(detectLanguage('file.css')).toBe('css');
    expect(detectLanguage('file.scss')).toBe('scss');
    expect(detectLanguage('file.sass')).toBe('sass');
    expect(detectLanguage('file.less')).toBe('less');
  });

  test('detects HTML extensions', () => {
    expect(detectLanguage('file.html')).toBe('html');
    expect(detectLanguage('file.htm')).toBe('html');
  });

  test('detects special filenames without extension', () => {
    expect(detectLanguage('Dockerfile')).toBe('dockerfile');
    expect(detectLanguage('dockerfile')).toBe('dockerfile');
    expect(detectLanguage('Makefile')).toBe('makefile');
    expect(detectLanguage('makefile')).toBe('makefile');
  });

  test('returns text for unknown extensions', () => {
    expect(detectLanguage('file.unknown')).toBe('text');
    expect(detectLanguage('file')).toBe('text');
  });

  test('handles full paths', () => {
    expect(detectLanguage('/path/to/file.js')).toBe('javascript');
    expect(detectLanguage('./relative/file.py')).toBe('python');
  });

  test('is case-insensitive for extensions', () => {
    expect(detectLanguage('file.JS')).toBe('javascript');
    expect(detectLanguage('file.Ts')).toBe('typescript');
  });

  test('handles multiple dots in filename', () => {
    expect(detectLanguage('file.test.spec.js')).toBe('javascript');
    expect(detectLanguage('config.dev.json')).toBe('json');
  });
});

describe('isFilePath', () => {
  test('returns true for paths with forward slashes', () => {
    expect(isFilePath('./theme.json')).toBe(true);
    expect(isFilePath('/absolute/path/theme.json')).toBe(true);
    expect(isFilePath('relative/theme.json')).toBe(true);
  });

  test('returns true for paths with backslashes', () => {
    expect(isFilePath('.\\theme.json')).toBe(true);
    expect(isFilePath('C:\\path\\theme.json')).toBe(true);
  });

  test('returns true for files ending with .json', () => {
    expect(isFilePath('theme.json')).toBe(true);
    expect(isFilePath('custom-theme.json')).toBe(true);
  });

  test('returns false for built-in theme names', () => {
    expect(isFilePath('dracula')).toBe(false);
    expect(isFilePath('nord')).toBe(false);
    expect(isFilePath('github-dark')).toBe(false);
  });
});

describe('Highlighter class', () => {
  test('creates new instance with default state', () => {
    const highlighter = new Highlighter();
    
    expect(highlighter.shikiInstance).toBeNull();
    expect(highlighter.currentTheme).toBe('Vercel');
    expect(highlighter.currentLang).toBe('text');
    expect(highlighter.loadedLanguages).toBeInstanceOf(Set);
    expect(highlighter.loadedLanguages.size).toBe(0);
    expect(highlighter.machine).toBeNull();
  });

  test('instances are isolated', () => {
    const h1 = new Highlighter();
    const h2 = new Highlighter();
    
    h1.currentTheme = 'custom1';
    h2.currentTheme = 'custom2';
    
    expect(h1.currentTheme).toBe('custom1');
    expect(h2.currentTheme).toBe('custom2');
  });

  test('getMachine returns null before initialization', () => {
    const highlighter = new Highlighter();
    expect(highlighter.getMachine()).toBeNull();
  });

  test('getThemeName returns current theme', () => {
    const highlighter = new Highlighter();
    expect(highlighter.getThemeName()).toBe('Vercel');
    
    highlighter.currentTheme = 'dracula';
    expect(highlighter.getThemeName()).toBe('dracula');
  });

  test('commitCode returns null without machine', () => {
    const highlighter = new Highlighter();
    expect(highlighter.commitCode('const x = 1')).toBeNull();
  });

  test('resetMachine does not throw without machine', () => {
    const highlighter = new Highlighter();
    expect(() => highlighter.resetMachine()).not.toThrow();
  });
});

describe('Highlighter.init with custom themes', () => {
  let highlighter;
  
  afterEach(() => {
    if (highlighter) {
      highlighter.dispose();
      highlighter = null;
    }
  });

  test('loads theme from JSON file', async () => {
    const mockTheme = {
      name: 'CustomTheme',
      type: 'dark',
      colors: {},
      tokenColors: [],
    };
    
    const mockFS = createMockFS({
      '/path/to/theme.json': JSON.stringify(mockTheme),
    });
    
    highlighter = new Highlighter();
    await highlighter.init('/path/to/theme.json', mockFS);
    
    expect(highlighter.currentTheme).toBe('CustomTheme');
    expect(highlighter.shikiInstance).not.toBeNull();
  });

  test('uses fallback name for theme without name field', async () => {
    const mockTheme = {
      type: 'dark',
      colors: {},
      tokenColors: [],
    };
    
    const mockFS = createMockFS({
      '/custom.json': JSON.stringify(mockTheme),
    });
    
    highlighter = new Highlighter();
    await highlighter.init('/custom.json', mockFS);
    
    expect(highlighter.currentTheme).toBe('custom');
  });

  test('handles built-in theme names', async () => {
    highlighter = new Highlighter();
    await highlighter.init('nord');
    
    expect(highlighter.currentTheme).toBe('nord');
    expect(highlighter.shikiInstance).not.toBeNull();
  });
});

describe('safeJSONParse - prototype pollution protection', () => {
  test('parses valid JSON', () => {
    const result = safeJSONParse('{"name": "test", "value": 42}');
    expect(result.name).toBe('test');
    expect(result.value).toBe(42);
  });

  test('prevents __proto__ pollution of Object.prototype', () => {
    // Ensure no pollution exists before test
    expect(Object.prototype.polluted).toBeUndefined();
    
    const malicious = '{"name": "safe", "__proto__": {"polluted": true}}';
    const result = safeJSONParse(malicious);
    
    expect(result.name).toBe('safe');
    // The key point: Object.prototype should NOT be polluted
    expect(Object.prototype.polluted).toBeUndefined();
    // Empty objects created shouldn't have 'polluted' property
    expect({}.polluted).toBeUndefined();
  });

  test('prevents constructor.prototype pollution', () => {
    expect(Object.prototype.constructorPolluted).toBeUndefined();
    
    const malicious = '{"name": "safe", "constructor": {"prototype": {"constructorPolluted": true}}}';
    const result = safeJSONParse(malicious);
    
    expect(result.name).toBe('safe');
    // Object.prototype should NOT be polluted via constructor
    expect(Object.prototype.constructorPolluted).toBeUndefined();
  });

  test('prevents prototype key pollution', () => {
    const malicious = '{"name": "safe", "prototype": {"prototypePolluted": true}}';
    const result = safeJSONParse(malicious);
    
    expect(result.name).toBe('safe');
    // The prototype key should be stripped
    expect(result.prototype).toBeUndefined();
  });

  test('handles nested __proto__ attempts', () => {
    expect(Object.prototype.deepPolluted).toBeUndefined();
    
    const malicious = '{"nested": {"deep": {"__proto__": {"deepPolluted": true}}}}';
    const result = safeJSONParse(malicious);
    
    // Object.prototype should NOT be polluted
    expect(Object.prototype.deepPolluted).toBeUndefined();
    expect({}.deepPolluted).toBeUndefined();
  });

  test('throws on invalid JSON', () => {
    expect(() => safeJSONParse('not valid json')).toThrow();
    expect(() => safeJSONParse('{unclosed')).toThrow();
  });

  test('handles arrays correctly', () => {
    const result = safeJSONParse('[1, 2, {"key": "value"}]');
    expect(result).toEqual([1, 2, { key: 'value' }]);
  });

  test('handles null values', () => {
    const result = safeJSONParse('{"key": null}');
    expect(result.key).toBeNull();
  });

  test('preserves normal prototype chain', () => {
    const result = safeJSONParse('{"name": "test"}');
    // Object should still have normal Object prototype methods
    expect(typeof result.hasOwnProperty).toBe('function');
    expect(typeof result.toString).toBe('function');
  });
});

describe('Highlighter theme loading with prototype pollution protection', () => {
  let highlighter;
  
  afterEach(() => {
    if (highlighter) {
      highlighter.dispose();
      highlighter = null;
    }
  });

  test('strips __proto__ from theme JSON', async () => {
    const maliciousTheme = JSON.stringify({
      name: 'SafeTheme',
      type: 'dark',
      colors: {},
      tokenColors: [],
      __proto__: { polluted: true },
    });
    
    const mockFS = createMockFS({
      '/malicious-theme.json': maliciousTheme,
    });
    
    highlighter = new Highlighter();
    await highlighter.init('/malicious-theme.json', mockFS);
    
    // Theme should load but without prototype pollution
    expect(highlighter.currentTheme).toBe('SafeTheme');
    expect(Object.prototype.polluted).toBeUndefined();
  });
});

describe('singleton functions', () => {
  test('getThemeName returns default theme name', () => {
    // Note: This depends on default highlighter state
    expect(typeof getThemeName()).toBe('string');
  });

  test('getMachine returns null or machine object', () => {
    const machine = getMachine();
    expect(machine === null || typeof machine === 'object').toBe(true);
  });

  test('resetMachine does not throw', () => {
    expect(() => resetMachine()).not.toThrow();
  });
});

describe('Highlighter.highlightLine', () => {
  test('returns plain code for text language', () => {
    const highlighter = new Highlighter();
    const result = highlighter.highlightLine('hello world', 'text');
    expect(result).toBe('hello world');
  });

  test('applies fade to text language', () => {
    const highlighter = new Highlighter();
    const result = highlighter.highlightLine('hello', 'text', 0.5);
    
    // Should contain ANSI escape codes for gray color
    expect(result).toContain('\x1b[38;2;');
    expect(result).toContain('\x1b[0m');
  });

  test('returns plain code without shiki instance', () => {
    const highlighter = new Highlighter();
    const result = highlighter.highlightLine('const x = 1', 'javascript');
    expect(result).toBe('const x = 1');
  });
});

describe('Highlighter with real Shiki', () => {
  let highlighter;

  beforeEach(async () => {
    highlighter = new Highlighter();
    await highlighter.init('nord');
  });

  afterEach(() => {
    if (highlighter) {
      highlighter.dispose();
      highlighter = null;
    }
  });

  test('ensureLanguage loads JavaScript', async () => {
    await highlighter.ensureLanguage('javascript');
    expect(highlighter.loadedLanguages.has('javascript')).toBe(true);
  });

  test('ensureLanguage skips text language', async () => {
    await highlighter.ensureLanguage('text');
    expect(highlighter.loadedLanguages.has('text')).toBe(false);
  });

  test('ensureLanguage is idempotent', async () => {
    await highlighter.ensureLanguage('javascript');
    await highlighter.ensureLanguage('javascript');
    expect(highlighter.loadedLanguages.has('javascript')).toBe(true);
  });

  test('createMachine creates machine for language', async () => {
    await highlighter.ensureLanguage('javascript');
    const machine = highlighter.createMachine('javascript');
    
    expect(machine).not.toBeNull();
    expect(highlighter.currentLang).toBe('javascript');
  });

  test('createMachine returns null for text language', () => {
    const machine = highlighter.createMachine('text');
    expect(machine).toBeNull();
  });

  test('commitCode returns result with machine', async () => {
    await highlighter.ensureLanguage('javascript');
    highlighter.createMachine('javascript');
    
    const result = highlighter.commitCode('const x = 1;');
    expect(result).not.toBeNull();
    expect(result.current).toBeDefined();
    expect(result.current.tokens).toBeDefined();
  });

  test('getKeyedTokens returns tokens for code', async () => {
    await highlighter.ensureLanguage('javascript');
    const tokens = highlighter.getKeyedTokens('const x = 1;', 'javascript');
    
    expect(tokens).not.toBeNull();
    expect(tokens.tokens).toBeDefined();
  });

  test('getKeyedTokens returns null for text language', () => {
    const tokens = highlighter.getKeyedTokens('plain text', 'text');
    expect(tokens).toBeNull();
  });

  test('highlightLine returns highlighted code', async () => {
    await highlighter.ensureLanguage('javascript');
    const result = highlighter.highlightLine('const x = 1', 'javascript');
    
    // Should contain ANSI escape codes
    expect(result).toContain('\x1b[');
  });

  test('highlightLine applies fade', async () => {
    await highlighter.ensureLanguage('javascript');
    const full = highlighter.highlightLine('const x = 1', 'javascript', 1);
    const faded = highlighter.highlightLine('const x = 1', 'javascript', 0.5);
    
    // Both should be highlighted but colors differ
    expect(full).toContain('\x1b[');
    expect(faded).toContain('\x1b[');
    expect(full).not.toBe(faded);
  });

  test('getHighlighter returns shiki instance', () => {
    const shiki = highlighter.getHighlighter();
    expect(shiki).not.toBeNull();
    expect(typeof shiki.codeToTokens).toBe('function');
  });
});

describe('machine state isolation', () => {
  let h1, h2;
  
  afterEach(() => {
    if (h1) {
      h1.dispose();
      h1 = null;
    }
    if (h2) {
      h2.dispose();
      h2 = null;
    }
  });

  test('different instances have independent machines', async () => {
    h1 = new Highlighter();
    h2 = new Highlighter();
    
    await h1.init('nord');
    await h2.init('nord');
    
    await h1.ensureLanguage('javascript');
    await h2.ensureLanguage('javascript');
    
    h1.createMachine('javascript');
    h2.createMachine('javascript');
    
    h1.commitCode('const a = 1;');
    h2.commitCode('const b = 2;');
    
    // Each machine should have independent state
    expect(h1.getMachine()).not.toBe(h2.getMachine());
  });

  test('resetMachine clears machine state', async () => {
    h1 = new Highlighter();
    await h1.init('nord');
    await h1.ensureLanguage('javascript');
    h1.createMachine('javascript');
    
    h1.commitCode('const x = 1;');
    h1.resetMachine();
    
    // Machine should still exist but be reset
    expect(h1.getMachine()).not.toBeNull();
  });
});

describe('Highlighter.dispose', () => {
  test('cleans up shiki instance', async () => {
    const highlighter = new Highlighter();
    await highlighter.init('nord');
    
    expect(highlighter.shikiInstance).not.toBeNull();
    
    highlighter.dispose();
    
    expect(highlighter.shikiInstance).toBeNull();
    expect(highlighter.machine).toBeNull();
    expect(highlighter.loadedLanguages.size).toBe(0);
  });

  test('can be called multiple times safely', async () => {
    const highlighter = new Highlighter();
    await highlighter.init('nord');
    
    expect(() => {
      highlighter.dispose();
      highlighter.dispose();
      highlighter.dispose();
    }).not.toThrow();
  });

  test('can be called without init', () => {
    const highlighter = new Highlighter();
    expect(() => highlighter.dispose()).not.toThrow();
  });
});

describe('prepareHighlighting', () => {
  // Note: These tests use the default singleton highlighter
  // The singleton is shared across tests, so we don't dispose it here
  
  beforeEach(async () => {
    // Initialize the default highlighter singleton first
    await initHighlighter('nord');
  });

  test('detects language and loads it', async () => {
    // Uses the default highlighter singleton
    const lang = await prepareHighlighting('test.js');
    expect(lang).toBe('javascript');
  });

  test('returns text for unknown extensions', async () => {
    const lang = await prepareHighlighting('file.unknown');
    expect(lang).toBe('text');
  });
});
