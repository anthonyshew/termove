import fs from 'fs';
import path from 'path';
import { createHighlighter, bundledLanguages } from 'shiki';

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

// Singleton highlighter instance
let highlighter = null;
let currentTheme = 'Vercel';
let loadedLanguages = new Set();

// Default Vercel theme path
const DEFAULT_THEME_PATH = new URL('./themes/vercel.json', import.meta.url).pathname;

/**
 * Check if a string looks like a file path (vs a built-in theme name)
 */
function isFilePath(str) {
  return str.includes('/') || str.includes('\\') || str.endsWith('.json');
}

/**
 * Initialize the Shiki highlighter with the specified theme.
 * @param {string} theme - Built-in theme name or path to custom theme JSON
 */
export async function initHighlighter(theme = DEFAULT_THEME_PATH) {
  let themeToLoad;
  
  if (isFilePath(theme)) {
    // Load custom theme from JSON file
    const themePath = path.resolve(theme);
    const themeContent = fs.readFileSync(themePath, 'utf-8');
    themeToLoad = JSON.parse(themeContent);
    currentTheme = themeToLoad.name || 'custom';
  } else {
    // Use built-in theme
    themeToLoad = theme;
    currentTheme = theme;
  }
  
  highlighter = await createHighlighter({
    themes: [themeToLoad],
    langs: [], // Lazy load languages
  });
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
 * Ensure a language is loaded into the highlighter.
 * @param {string} lang - The language ID
 */
async function ensureLanguage(lang) {
  if (lang === 'text' || loadedLanguages.has(lang)) {
    return;
  }
  
  // Check if language is available in bundled languages
  if (bundledLanguages[lang]) {
    await highlighter.loadLanguage(lang);
    loadedLanguages.add(lang);
  }
}

/**
 * Convert hex color to ANSI 24-bit escape code with optional fade.
 * @param {string} hex - Hex color like '#ff79c6'
 * @param {number} fade - Brightness multiplier (0-1)
 * @returns {string} ANSI escape code
 */
function hexToAnsi(hex, fade = 1) {
  if (!hex || !hex.startsWith('#')) {
    return '';
  }
  
  // Handle both #rgb and #rrggbb formats
  let r, g, b;
  if (hex.length === 4) {
    r = parseInt(hex[1] + hex[1], 16);
    g = parseInt(hex[2] + hex[2], 16);
    b = parseInt(hex[3] + hex[3], 16);
  } else {
    r = parseInt(hex.slice(1, 3), 16);
    g = parseInt(hex.slice(3, 5), 16);
    b = parseInt(hex.slice(5, 7), 16);
  }
  
  // Apply fade
  r = Math.floor(r * fade);
  g = Math.floor(g * fade);
  b = Math.floor(b * fade);
  
  return `\x1b[38;2;${r};${g};${b}m`;
}

/**
 * Highlight a single line of code.
 * @param {string} code - The code to highlight (single line, no newlines)
 * @param {string} lang - The language ID
 * @param {number} fade - Brightness multiplier (0-1) for fade animations
 * @returns {string} ANSI-colored string
 */
export function highlightLine(code, lang = 'text', fade = 1) {
  if (!highlighter || lang === 'text') {
    // No highlighting - just apply fade if needed
    if (fade < 1) {
      const gray = Math.floor(255 * fade);
      return `\x1b[38;2;${gray};${gray};${gray}m${code}${ANSI_RESET}`;
    }
    return code;
  }
  
  try {
    const result = highlighter.codeToTokens(code, {
      lang,
      theme: currentTheme,
    });
    
    // Result has tokens array (one sub-array per line)
    // Since we're highlighting single lines, we take the first line
    const lineTokens = result.tokens[0] || [];
    
    let output = '';
    for (const token of lineTokens) {
      const color = token.color || '#ffffff';
      const ansiColor = hexToAnsi(color, fade);
      output += ansiColor + token.content + ANSI_RESET;
    }
    
    return output;
  } catch {
    // Fallback to plain text on any error
    if (fade < 1) {
      const gray = Math.floor(255 * fade);
      return `\x1b[38;2;${gray};${gray};${gray}m${code}${ANSI_RESET}`;
    }
    return code;
  }
}

/**
 * Highlight code with inline diff segments.
 * For 'same' segments: full brightness
 * For 'add' segments: apply fade animation
 * For 'remove' segments: skip (they don't appear in the new line)
 * 
 * This function highlights the entire reconstructed line first to get proper
 * syntax highlighting context, then applies fade only to the 'add' segments.
 * 
 * @param {Object} inlineDiff - The inline diff object with segments array
 * @param {string} lang - The language ID
 * @param {number} fade - Brightness multiplier (0-1) for added segments
 * @returns {string} ANSI-colored string
 */
export function highlightWithInlineDiff(inlineDiff, lang = 'text', fade = 1) {
  if (!highlighter || lang === 'text') {
    // No highlighter - fall back to simple approach
    const parts = [];
    for (const segment of inlineDiff.segments) {
      if (segment.type === 'remove') continue;
      
      if (segment.type === 'same') {
        parts.push(segment.text);
      } else if (segment.type === 'add') {
        if (fade < 1) {
          const gray = Math.floor(255 * fade);
          parts.push(`\x1b[38;2;${gray};${gray};${gray}m${segment.text}${ANSI_RESET}`);
        } else {
          parts.push(segment.text);
        }
      }
    }
    return parts.join('');
  }
  
  // Build the full line from non-remove segments and track which char indices are 'add'
  let fullLine = '';
  const addRanges = []; // Array of { start, end } for characters that should fade
  
  for (const segment of inlineDiff.segments) {
    if (segment.type === 'remove') continue;
    
    const start = fullLine.length;
    fullLine += segment.text;
    const end = fullLine.length;
    
    if (segment.type === 'add') {
      addRanges.push({ start, end });
    }
  }
  
  // Helper to check if a character index is in an 'add' range
  function isAddChar(idx) {
    for (const range of addRanges) {
      if (idx >= range.start && idx < range.end) return true;
    }
    return false;
  }
  
  try {
    const result = highlighter.codeToTokens(fullLine, {
      lang,
      theme: currentTheme,
    });
    
    const lineTokens = result.tokens[0] || [];
    
    let output = '';
    let charIdx = 0;
    
    for (const token of lineTokens) {
      const color = token.color || '#ffffff';
      const content = token.content;
      
      // Check if this token spans both 'same' and 'add' regions
      // If so, we need to split it
      let tokenStart = charIdx;
      let tokenEnd = charIdx + content.length;
      
      // Find transitions within this token
      let i = 0;
      while (i < content.length) {
        const currentCharIdx = tokenStart + i;
        const currentIsAdd = isAddChar(currentCharIdx);
        
        // Find the end of this contiguous region (all same type)
        let j = i + 1;
        while (j < content.length && isAddChar(tokenStart + j) === currentIsAdd) {
          j++;
        }
        
        // Extract this portion of the token
        const portion = content.slice(i, j);
        const portionFade = currentIsAdd ? fade : 1;
        const ansiColor = hexToAnsi(color, portionFade);
        output += ansiColor + portion + ANSI_RESET;
        
        i = j;
      }
      
      charIdx = tokenEnd;
    }
    
    return output;
  } catch {
    // Fallback to simple approach on error
    const parts = [];
    for (const segment of inlineDiff.segments) {
      if (segment.type === 'remove') continue;
      
      if (segment.type === 'same') {
        parts.push(segment.text);
      } else if (segment.type === 'add') {
        if (fade < 1) {
          const gray = Math.floor(255 * fade);
          parts.push(`\x1b[38;2;${gray};${gray};${gray}m${segment.text}${ANSI_RESET}`);
        } else {
          parts.push(segment.text);
        }
      }
    }
    return parts.join('');
  }
}

/**
 * Highlight code showing the OLD content with removed parts fading out,
 * and animated spacing for where new content will be inserted.
 * For 'same' segments: full brightness
 * For 'remove' segments: apply fade animation (fading out)
 * For 'add' segments: insert animated spacing (grows from 0 to full width)
 * 
 * This is the inverse of highlightWithInlineDiff - used for Phase 1 of animations
 * to show removed content fading out before new content fades in, while also
 * animating the position of existing code to make room for new code.
 * 
 * @param {Object} inlineDiff - The inline diff object with segments array
 * @param {string} lang - The language ID
 * @param {number} fade - Brightness multiplier (0-1) for removed segments (1 = visible, 0 = gone)
 * @param {number} slideProgress - Position animation progress (0-1) for sliding existing code
 * @returns {string} ANSI-colored string
 */
export function highlightWithInlineDiffRemoval(inlineDiff, lang = 'text', fade = 1, slideProgress = 0) {
  if (!highlighter || lang === 'text') {
    // No highlighter - fall back to simple approach
    const parts = [];
    for (const segment of inlineDiff.segments) {
      if (segment.type === 'add') {
        // Insert animated spacing for where new content will appear
        const spacingWidth = Math.round(segment.text.length * slideProgress);
        if (spacingWidth > 0) {
          parts.push(' '.repeat(spacingWidth));
        }
        continue;
      }
      
      if (segment.type === 'same') {
        parts.push(segment.text);
      } else if (segment.type === 'remove') {
        if (fade < 1) {
          const gray = Math.floor(255 * fade);
          parts.push(`\x1b[38;2;${gray};${gray};${gray}m${segment.text}${ANSI_RESET}`);
        } else {
          parts.push(segment.text);
        }
      }
    }
    return parts.join('');
  }
  
  // Build the full line from non-add segments and track which char indices are 'remove'
  // Also track where to insert spacing for 'add' segments
  let fullLine = '';
  const removeRanges = []; // Array of { start, end } for characters that should fade
  const spacingInserts = []; // Array of { position, width } for animated spacing
  
  for (const segment of inlineDiff.segments) {
    if (segment.type === 'add') {
      // Record where to insert spacing
      const spacingWidth = Math.round(segment.text.length * slideProgress);
      if (spacingWidth > 0) {
        spacingInserts.push({ position: fullLine.length, width: spacingWidth });
      }
      continue;
    }
    
    const start = fullLine.length;
    fullLine += segment.text;
    const end = fullLine.length;
    
    if (segment.type === 'remove') {
      removeRanges.push({ start, end });
    }
  }
  
  // Helper to check if a character index is in a 'remove' range
  function isRemoveChar(idx) {
    for (const range of removeRanges) {
      if (idx >= range.start && idx < range.end) return true;
    }
    return false;
  }
  
  try {
    const result = highlighter.codeToTokens(fullLine, {
      lang,
      theme: currentTheme,
    });
    
    const lineTokens = result.tokens[0] || [];
    
    let output = '';
    let charIdx = 0;
    let spacingIdx = 0;
    
    for (const token of lineTokens) {
      const color = token.color || '#ffffff';
      const content = token.content;
      
      // Check if this token spans both 'same' and 'remove' regions
      // If so, we need to split it
      let tokenStart = charIdx;
      let tokenEnd = charIdx + content.length;
      
      // Find transitions within this token
      let i = 0;
      while (i < content.length) {
        const currentCharIdx = tokenStart + i;
        
        // Check if we need to insert spacing before this character
        while (spacingIdx < spacingInserts.length && spacingInserts[spacingIdx].position === currentCharIdx) {
          output += ' '.repeat(spacingInserts[spacingIdx].width);
          spacingIdx++;
        }
        
        const currentIsRemove = isRemoveChar(currentCharIdx);
        
        // Find the end of this contiguous region (all same type)
        let j = i + 1;
        while (j < content.length && isRemoveChar(tokenStart + j) === currentIsRemove) {
          // Also check if there's a spacing insert within this region
          const nextCharIdx = tokenStart + j;
          let hasSpacingInsert = false;
          for (let k = spacingIdx; k < spacingInserts.length; k++) {
            if (spacingInserts[k].position === nextCharIdx) {
              hasSpacingInsert = true;
              break;
            }
          }
          if (hasSpacingInsert) break;
          j++;
        }
        
        // Extract this portion of the token
        const portion = content.slice(i, j);
        const portionFade = currentIsRemove ? fade : 1;
        const ansiColor = hexToAnsi(color, portionFade);
        output += ansiColor + portion + ANSI_RESET;
        
        i = j;
      }
      
      charIdx = tokenEnd;
    }
    
    // Handle any remaining spacing inserts at the end
    while (spacingIdx < spacingInserts.length) {
      output += ' '.repeat(spacingInserts[spacingIdx].width);
      spacingIdx++;
    }
    
    return output;
  } catch {
    // Fallback to simple approach on error
    const parts = [];
    for (const segment of inlineDiff.segments) {
      if (segment.type === 'add') {
        const spacingWidth = Math.round(segment.text.length * slideProgress);
        if (spacingWidth > 0) {
          parts.push(' '.repeat(spacingWidth));
        }
        continue;
      }
      
      if (segment.type === 'same') {
        parts.push(segment.text);
      } else if (segment.type === 'remove') {
        if (fade < 1) {
          const gray = Math.floor(255 * fade);
          parts.push(`\x1b[38;2;${gray};${gray};${gray}m${segment.text}${ANSI_RESET}`);
        } else {
          parts.push(segment.text);
        }
      }
    }
    return parts.join('');
  }
}

/**
 * Prepare highlighting for a file by ensuring its language is loaded.
 * Call this during config loading for each step file.
 * 
 * @param {string} filename - The filename to prepare highlighting for
 * @returns {Promise<string>} The detected language ID
 */
export async function prepareHighlighting(filename) {
  const lang = detectLanguage(filename);
  await ensureLanguage(lang);
  return lang;
}

/**
 * Get the current theme name.
 * @returns {string}
 */
export function getThemeName() {
  return currentTheme;
}
