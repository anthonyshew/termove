/**
 * ANSI escape code utilities for terminal rendering.
 * All functions in this module are pure.
 */

export const ANSI = {
  clear: "\x1b[2J",
  home: "\x1b[H",
  hide: "\x1b[?25l",
  show: "\x1b[?25h",
  reset: "\x1b[0m",
  dim: "\x1b[2m",
  bold: "\x1b[1m",
  clearLine: "\x1b[K",
  // Git-style gutter signs
  gutterAdd: "\x1b[38;5;114m",    // green for +
  gutterRemove: "\x1b[38;5;203m", // red for -
  gutterModify: "\x1b[38;5;221m", // yellow for ~
};

/**
 * Convert hex color to ANSI 24-bit escape code with optional fade.
 * @param {string} hex - Hex color like '#ff79c6'
 * @param {number} fade - Brightness multiplier (0-1)
 * @returns {string} ANSI escape code
 */
export function hexToAnsi(hex, fade = 1) {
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
 * Get the gutter sign for a line based on its type.
 * @param {string} lineType - 'add', 'modify', 'remove', or undefined
 * @param {number} gutterFadeProgress - Fade animation (0 = invisible, 1 = fully visible)
 * @returns {string} ANSI-colored gutter character
 */
export function getGutterSign(lineType, gutterFadeProgress = 1) {
  if (gutterFadeProgress <= 0) return ' ';
  
  // Apply fade to the color if not fully visible
  if (gutterFadeProgress < 1) {
    switch (lineType) {
      case 'add':
        return `\x1b[38;2;${Math.round(135 * gutterFadeProgress)};${Math.round(195 * gutterFadeProgress)};${Math.round(119 * gutterFadeProgress)}m+\x1b[0m`;
      case 'modify':
        return `\x1b[38;2;${Math.round(250 * gutterFadeProgress)};${Math.round(216 * gutterFadeProgress)};${Math.round(89 * gutterFadeProgress)}m~\x1b[0m`;
      case 'remove':
        return `\x1b[38;2;${Math.round(255 * gutterFadeProgress)};${Math.round(95 * gutterFadeProgress)};${Math.round(95 * gutterFadeProgress)}m-\x1b[0m`;
      default:
        return ' ';
    }
  }
  
  switch (lineType) {
    case 'add':
      return ANSI.gutterAdd + '+' + ANSI.reset;
    case 'modify':
      return ANSI.gutterModify + '~' + ANSI.reset;
    case 'remove':
      return ANSI.gutterRemove + '-' + ANSI.reset;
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
    return `\x1b[38;2;${Math.round(255 * deletionFadeProgress)};${Math.round(95 * deletionFadeProgress)};${Math.round(95 * deletionFadeProgress)}m_\x1b[0m`;
  }
  
  return ANSI.gutterRemove + '_' + ANSI.reset;
}
