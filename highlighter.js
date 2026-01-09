/**
 * Syntax highlighting engine using Shiki and shiki-magic-move.
 * Refactored to use class-based design for testability.
 * 
 * SECURITY: Theme JSON parsing uses sanitization to prevent prototype pollution attacks.
 */

import fs from 'fs';
import path from 'path';
import { createHighlighter, bundledLanguages } from 'shiki';
import { codeToKeyedTokens, createMagicMoveMachine } from 'shiki-magic-move/core';
import { diffCleanupSemantic, DIFF_DELETE, DIFF_INSERT, DIFF_EQUAL } from 'diff-match-patch-es';

// Import hexToAnsi for internal use (fixes P1 require() in ESM issue)
import { hexToAnsi as hexToAnsiFn, ANSI as ANSIConstants } from './lib/ansi.js';
import { safeJSONParse } from './lib/config.js';

// Re-export pure utilities from lib modules
export { hexToAnsi, ANSI } from './lib/ansi.js';
export { groupTokensByLine, renderTokens, renderTokensWithFade } from './lib/tokens.js';

const ANSI_RESET = '\x1b[0m';

// Extension to language mapping
const EXT_TO_LANG = {
  '.js': 'javascript',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
  '.ts': 'typescript',
  '.mts': 'typescript',
  '.cts': 'typescript',
  '.jsx': 'jsx',
  '.tsx': 'tsx',
  '.py': 'python',
  '.rs': 'rust',
  '.go': 'go',
  '.json': 'json',
  '.jsonc': 'jsonc',
  '.md': 'markdown',
  '.mdx': 'mdx',
  '.css': 'css',
  '.scss': 'scss',
  '.sass': 'sass',
  '.less': 'less',
  '.html': 'html',
  '.htm': 'html',
  '.xml': 'xml',
  '.svg': 'xml',
  '.sh': 'bash',
  '.bash': 'bash',
  '.zsh': 'bash',
  '.fish': 'fish',
  '.yaml': 'yaml',
  '.yml': 'yaml',
  '.toml': 'toml',
  '.ini': 'ini',
  '.conf': 'ini',
  '.java': 'java',
  '.kt': 'kotlin',
  '.kts': 'kotlin',
  '.swift': 'swift',
  '.c': 'c',
  '.h': 'c',
  '.cpp': 'cpp',
  '.cc': 'cpp',
  '.cxx': 'cpp',
  '.hpp': 'cpp',
  '.cs': 'csharp',
  '.rb': 'ruby',
  '.php': 'php',
  '.sql': 'sql',
  '.graphql': 'graphql',
  '.gql': 'graphql',
  '.vue': 'vue',
  '.svelte': 'svelte',
  '.astro': 'astro',
  '.lua': 'lua',
  '.r': 'r',
  '.R': 'r',
  '.ex': 'elixir',
  '.exs': 'elixir',
  '.erl': 'erlang',
  '.hrl': 'erlang',
  '.clj': 'clojure',
  '.cljs': 'clojure',
  '.hs': 'haskell',
  '.elm': 'elm',
  '.ml': 'ocaml',
  '.mli': 'ocaml',
  '.fs': 'fsharp',
  '.fsx': 'fsharp',
  '.scala': 'scala',
  '.pl': 'perl',
  '.pm': 'perl',
  '.dockerfile': 'dockerfile',
  '.makefile': 'makefile',
  '.mk': 'makefile',
  '.zig': 'zig',
  '.nim': 'nim',
  '.d': 'd',
  '.dart': 'dart',
  '.tf': 'hcl',
  '.hcl': 'hcl',
  '.proto': 'protobuf',
  '.prisma': 'prisma',
};

/**
 * Default file system implementation.
 */
const defaultFS = {
  readFileSync: (filePath, encoding) => fs.readFileSync(filePath, encoding),
};

/**
 * Check if a string looks like a file path (vs a built-in theme name).
 * @param {string} str
 * @returns {boolean}
 */
export function isFilePath(str) {
  return str.includes('/') || str.includes('\\') || str.endsWith('.json');
}

/**
 * Detect language from file extension.
 * @param {string} filename - The filename or path
 * @returns {string} The detected language ID, or 'text' if unknown
 */
export function detectLanguage(filename) {
  const ext = path.extname(filename).toLowerCase();
  
  // Special case for Dockerfile, Makefile etc. that may not have extensions
  const basename = path.basename(filename).toLowerCase();
  if (basename === 'dockerfile') return 'dockerfile';
  if (basename === 'makefile') return 'makefile';
  
  return EXT_TO_LANG[ext] || 'text';
}

/**
 * Highlighter class encapsulating Shiki and magic-move state.
 * Can be instantiated multiple times for isolated testing.
 */
export class Highlighter {
  constructor() {
    this.shikiInstance = null;
    this.currentTheme = 'Vercel';
    this.currentLang = 'text';
    this.loadedLanguages = new Set();
    this.machine = null;
  }

  /**
   * Initialize the highlighter with a theme.
   * @param {string} theme - Built-in theme name or path to custom theme JSON
   * @param {Object} fileSystem - File system implementation (injectable)
   */
  async init(theme, fileSystem = defaultFS) {
    let themeToLoad;
    
    if (isFilePath(theme)) {
      const themePath = path.resolve(theme);
      const themeContent = fileSystem.readFileSync(themePath, 'utf-8');
      themeToLoad = safeJSONParse(themeContent);
      this.currentTheme = themeToLoad.name || 'custom';
    } else {
      themeToLoad = theme;
      this.currentTheme = theme;
    }
    
    this.shikiInstance = await createHighlighter({
      themes: [themeToLoad],
      langs: [],
    });
  }

  /**
   * Ensure a language is loaded.
   * @param {string} lang - The language ID
   */
  async ensureLanguage(lang) {
    if (lang === 'text' || this.loadedLanguages.has(lang)) {
      return;
    }
    
    if (bundledLanguages[lang]) {
      await this.shikiInstance.loadLanguage(lang);
      this.loadedLanguages.add(lang);
    }
  }

  /**
   * Create a magic move machine for the current language.
   * @param {string} lang - The language ID
   * @returns {Object|null}
   */
  createMachine(lang) {
    if (!this.shikiInstance || lang === 'text') {
      return null;
    }
    
    this.currentLang = lang;
    
    this.machine = createMagicMoveMachine(
      (code, lineNumbers = false) => codeToKeyedTokens(this.shikiInstance, code, {
        lang,
        theme: this.currentTheme,
      }, lineNumbers),
      {
        // Custom diff cleanup that combines semantic cleanup with line-boundary awareness.
        // This prevents token mismatches that occur when insertions (like " async")
        // shift token positions within a line.
        diffCleanup: (diffs) => {
          // First, apply semantic cleanup to consolidate character-level changes
          diffCleanupSemantic(diffs);
          
          // Then, break EQUAL regions at line boundaries when surrounded by changes.
          // This prevents partial-line matches from causing token misalignment.
          const result = [];
          for (let i = 0; i < diffs.length; i++) {
            const [op, text] = diffs[i];
            const prevOp = i > 0 ? diffs[i - 1][0] : null;
            const nextOp = i < diffs.length - 1 ? diffs[i + 1][0] : null;
            
            if (op === DIFF_EQUAL &&
                (prevOp === DIFF_DELETE || prevOp === DIFF_INSERT) &&
                (nextOp === DIFF_DELETE || nextOp === DIFF_INSERT)) {
              // Split at first newline to isolate partial line matches
              const firstNewline = text.indexOf('\n');
              if (firstNewline !== -1 && firstNewline < text.length - 1) {
                const beforeNewline = text.slice(0, firstNewline + 1);
                const afterNewline = text.slice(firstNewline + 1);
                // Convert partial line to DELETE+INSERT (no matching)
                result.push([DIFF_DELETE, beforeNewline]);
                result.push([DIFF_INSERT, beforeNewline]);
                if (afterNewline.length > 0) {
                  result.push([DIFF_EQUAL, afterNewline]);
                }
              } else {
                result.push(diffs[i]);
              }
            } else {
              result.push(diffs[i]);
            }
          }
          
          diffs.length = 0;
          diffs.push(...result);
        },
        // Disable enhanceMatching to prevent single-space tokens from being
        // incorrectly matched across different semantic positions when token
        // boundaries don't align perfectly with diff match boundaries.
        enhanceMatching: false,
        // Disable splitTokens to avoid over-granular token splitting at diff
        // boundaries, which can cause whitespace tokens to be mismatched when
        // insertions shift text positions.
        splitTokens: false,
      }
    );
    
    return this.machine;
  }

  /**
   * Get the current machine.
   * @returns {Object|null}
   */
  getMachine() {
    return this.machine;
  }

  /**
   * Reset the machine state.
   */
  resetMachine() {
    if (this.machine) {
      this.machine.reset();
    }
  }

  /**
   * Commit code to the machine.
   * @param {string} code
   * @returns {Object|null}
   */
  commitCode(code) {
    if (!this.machine) {
      return null;
    }
    return this.machine.commit(code);
  }

  /**
   * Get keyed tokens for code without using machine state.
   * @param {string} code
   * @param {string} lang
   * @returns {Object|null}
   */
  getKeyedTokens(code, lang = this.currentLang) {
    if (!this.shikiInstance || lang === 'text') {
      return null;
    }
    
    return codeToKeyedTokens(this.shikiInstance, code, {
      lang,
      theme: this.currentTheme,
    }, false);
  }

  /**
   * Highlight a single line of code.
   * @param {string} code
   * @param {string} lang
   * @param {number} fade
   * @returns {string}
   */
  highlightLine(code, lang = 'text', fade = 1) {
    if (!this.shikiInstance || lang === 'text') {
      if (fade < 1) {
        const gray = Math.floor(255 * fade);
        return `\x1b[38;2;${gray};${gray};${gray}m${code}${ANSI_RESET}`;
      }
      return code;
    }
    
    try {
      const result = this.shikiInstance.codeToTokens(code, {
        lang,
        theme: this.currentTheme,
      });
      
      const lineTokens = result.tokens[0] || [];
      
      let output = '';
      for (const token of lineTokens) {
        const color = token.color || '#ffffff';
        const ansiColor = hexToAnsiFn(color, fade);
        output += ansiColor + token.content + ANSI_RESET;
      }
      
      return output;
    } catch {
      if (fade < 1) {
        const gray = Math.floor(255 * fade);
        return `\x1b[38;2;${gray};${gray};${gray}m${code}${ANSI_RESET}`;
      }
      return code;
    }
  }

  /**
   * Get the current theme name.
   * @returns {string}
   */
  getThemeName() {
    return this.currentTheme;
  }

  /**
   * Get the Shiki instance.
   * @returns {Object|null}
   */
  getHighlighter() {
    return this.shikiInstance;
  }

  /**
   * Dispose the Shiki instance to free resources.
   * Call this when done with the highlighter to prevent memory leaks
   * and Shiki singleton warnings.
   */
  dispose() {
    if (this.shikiInstance && typeof this.shikiInstance.dispose === 'function') {
      this.shikiInstance.dispose();
    }
    this.shikiInstance = null;
    this.machine = null;
    this.loadedLanguages.clear();
  }
}

// Default singleton instance for backward compatibility
const defaultHighlighter = new Highlighter();

// Default theme path
const DEFAULT_THEME_PATH = new URL('./themes/vercel.json', import.meta.url).pathname;

// Export singleton-based functions for backward compatibility
export async function initHighlighter(theme = DEFAULT_THEME_PATH) {
  return defaultHighlighter.init(theme);
}

export function createMachine(lang) {
  return defaultHighlighter.createMachine(lang);
}

export function getMachine() {
  return defaultHighlighter.getMachine();
}

export function resetMachine() {
  return defaultHighlighter.resetMachine();
}

export function commitCode(code) {
  return defaultHighlighter.commitCode(code);
}

export function getKeyedTokens(code, lang) {
  return defaultHighlighter.getKeyedTokens(code, lang);
}

export function highlightLine(code, lang = 'text', fade = 1) {
  return defaultHighlighter.highlightLine(code, lang, fade);
}

export async function prepareHighlighting(filename) {
  const lang = detectLanguage(filename);
  await defaultHighlighter.ensureLanguage(lang);
  return lang;
}

export function getThemeName() {
  return defaultHighlighter.getThemeName();
}

export function getHighlighter() {
  return defaultHighlighter.getHighlighter();
}

// Export the class for testing
export { defaultHighlighter };
