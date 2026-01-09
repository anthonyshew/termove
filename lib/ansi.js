/**
 * ANSI escape code utilities for terminal rendering.
 * All functions in this module are pure (except memoization cache).
 */

export const ANSI = {
  clear: "\x1b[2J",       // Clear entire screen (use at startup)
  home: "\x1b[H",         // Move cursor to home (0,0) for frame redraw
  hide: "\x1b[?25l",      // Hide cursor during presentation
  show: "\x1b[?25h",      // Show cursor on exit (ALWAYS restore!)
  reset: "\x1b[0m",       // Reset all attributes (close every color)
  dim: "\x1b[2m",         // Dim/faint (for line numbers, metadata)
  bold: "\x1b[1m",        // Bold text (for filename header)
  clearLine: "\x1b[K",    // Clear to EOL (prevents ghost characters in animations)
  // Git-style gutter colors (256-color mode)
  gutterAdd: "\x1b[38;5;114m",    // green (#87d787)
  gutterRemove: "\x1b[38;5;203m", // red (#ff5f5f)
  gutterModify: "\x1b[38;5;221m", // yellow (#ffd75f)
};

/**
 * Gutter color definitions as RGB arrays.
 * Single source of truth for gutter colors used in both full and faded rendering.
 * @type {Object<string, [number, number, number]>}
 */
const GUTTER_COLORS = {
  add: [135, 195, 119],    // green
  modify: [250, 216, 89],  // yellow
  remove: [255, 95, 95],   // red
};

/**
 * Gutter character for each line type.
 * @type {Object<string, string>}
 */
const GUTTER_CHARS = {
  add: '+',
  modify: '~',
  remove: '-',
};

// Memoization cache for hexToAnsi (P1 performance fix)
// Bounded to prevent memory leaks in long-running sessions
const hexToAnsiCache = new Map();
const HEX_CACHE_MAX_SIZE = 1000;

/**
 * Convert hex color to ANSI 24-bit escape code with optional fade.
 * Results are memoized for performance in animation loops.
 * @param {string} hex - Hex color like '#ff79c6'
 * @param {number} fade - Brightness multiplier (0-1)
 * @returns {string} ANSI escape code
 */
export function hexToAnsi(hex, fade = 1) {
  if (!hex || !hex.startsWith('#')) {
    return '';
  }
  
  // Round fade to 2 decimal places for better cache hits
  const roundedFade = Math.round(fade * 100) / 100;
  const cacheKey = `${hex}:${roundedFade}`;
  
  // Check cache first
  if (hexToAnsiCache.has(cacheKey)) {
    return hexToAnsiCache.get(cacheKey);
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
  r = Math.floor(r * roundedFade);
  g = Math.floor(g * roundedFade);
  b = Math.floor(b * roundedFade);
  
  const result = `\x1b[38;2;${r};${g};${b}m`;
  
  // Store in cache with bounded size
  if (hexToAnsiCache.size >= HEX_CACHE_MAX_SIZE) {
    // Clear entire cache when full (O(1) vs O(n) for partial clear)
    hexToAnsiCache.clear();
  }
  hexToAnsiCache.set(cacheKey, result);
  
  return result;
}

/**
 * Clear the hexToAnsi cache. Useful for testing.
 */
export function clearHexToAnsiCache() {
  hexToAnsiCache.clear();
}

/**
 * Build a faded ANSI color string from RGB values.
 * @param {[number, number, number]} rgb - RGB color values
 * @param {string} char - Character to display
 * @param {number} fade - Fade progress (0-1)
 * @returns {string} ANSI-colored character with reset
 */
function buildFadedGutterSign(rgb, char, fade) {
  const [r, g, b] = rgb;
  return `\x1b[38;2;${Math.round(r * fade)};${Math.round(g * fade)};${Math.round(b * fade)}m${char}\x1b[0m`;
}

/**
 * Get the gutter sign for a line based on its type.
 * @param {string} lineType - 'add', 'modify', 'remove', or undefined
 * @param {number} gutterFadeProgress - Fade animation (0 = invisible, 1 = fully visible)
 * @returns {string} ANSI-colored gutter character
 */
export function getGutterSign(lineType, gutterFadeProgress = 1) {
  if (gutterFadeProgress <= 0 || !lineType) return ' ';
  
  const color = GUTTER_COLORS[lineType];
  const char = GUTTER_CHARS[lineType];
  
  if (!color || !char) return ' ';
  
  // Use faded color during animations
  if (gutterFadeProgress < 1) {
    return buildFadedGutterSign(color, char, gutterFadeProgress);
  }
  
  // Use pre-defined ANSI constants at full brightness
  switch (lineType) {
    case 'add':
      return ANSI.gutterAdd + char + ANSI.reset;
    case 'modify':
      return ANSI.gutterModify + char + ANSI.reset;
    case 'remove':
      return ANSI.gutterRemove + char + ANSI.reset;
    default:
      return ' ';
  }
}

/**
 * Get the deletion marker for rendering on a line where content was deleted after it.
 * @param {number} deletionFadeProgress - Fade animation (0 = invisible, 1 = fully visible)
 * @returns {string} ANSI-colored deletion marker
 */
export function getDeletionMarker(deletionFadeProgress = 1) {
  if (deletionFadeProgress <= 0) return ' ';
  
  if (deletionFadeProgress < 1) {
    return buildFadedGutterSign(GUTTER_COLORS.remove, '_', deletionFadeProgress);
  }
  
  return ANSI.gutterRemove + '_' + ANSI.reset;
}

/**
 * Compute the gutter sign for a line based on its type and deletion status.
 * This is the single source of truth for gutter sign computation, used by both
 * buildFrame() and buildAnimatedFrame().
 * 
 * @param {string|undefined} lineType - 'add', 'modify', 'remove', or undefined
 * @param {boolean} hasDeletionAfter - Whether content was deleted after this line
 * @param {number} gutterFadeProgress - Fade animation progress (0-1)
 * @returns {string} ANSI-colored gutter character
 */
export function computeGutterSignForLine(lineType, hasDeletionAfter, gutterFadeProgress) {
  if (lineType === 'modify') {
    return getGutterSign(lineType, gutterFadeProgress);
  }
  if (hasDeletionAfter) {
    return getDeletionMarker(gutterFadeProgress);
  }
  return getGutterSign(lineType, gutterFadeProgress);
}
