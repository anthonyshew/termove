/**
 * Token manipulation utilities for shiki-magic-move.
 * All functions in this module are pure.
 */

import { ANSI, hexToAnsi } from './ansi.js';

/**
 * Group tokens by line.
 * @param {Array} tokens - Array of KeyedToken objects
 * @returns {Array<Array>} Array of line arrays, each containing tokens for that line
 */
export function groupTokensByLine(tokens) {
  const lines = [];
  let currentLine = [];
  
  for (const token of tokens) {
    if (token.content === '\n') {
      lines.push(currentLine);
      currentLine = [];
    } else {
      currentLine.push(token);
    }
  }
  
  // Don't forget the last line if it doesn't end with \n
  if (currentLine.length > 0) {
    lines.push(currentLine);
  }
  
  return lines;
}

/**
 * Build a map of token positions (line index and x offset within line).
 * @param {Array<Array>} lineTokens - Tokens grouped by line
 * @returns {Map<string, {line: number, x: number, width: number}>}
 */
export function buildTokenPositions(lineTokens) {
  const positions = new Map();
  
  for (let lineIdx = 0; lineIdx < lineTokens.length; lineIdx++) {
    let x = 0;
    for (const token of lineTokens[lineIdx]) {
      if (token.content === '\n') continue;
      const width = token.content.length;
      positions.set(token.key, { line: lineIdx, x, width });
      x += width;
    }
  }
  
  return positions;
}

/**
 * Render keyed tokens to ANSI string.
 * @param {Array} tokens - Array of KeyedToken objects
 * @param {number} fade - Brightness multiplier (0-1) for all tokens
 * @returns {string} ANSI-colored string
 */
export function renderTokens(tokens, fade = 1) {
  let output = '';
  
  for (const token of tokens) {
    if (token.content === '\n') continue;
    
    const color = token.color || '#ffffff';
    const ansiColor = hexToAnsi(color, fade);
    output += ansiColor + token.content + ANSI.reset;
  }
  
  return output;
}

/**
 * Render keyed tokens with per-token fade control.
 * @param {Array} tokens - Array of KeyedToken objects
 * @param {Map<string, number>} fadeMap - Map of token key to fade value (0-1)
 * @param {number} defaultFade - Default fade for tokens not in map
 * @returns {string} ANSI-colored string
 */
export function renderTokensWithFade(tokens, fadeMap, defaultFade = 1) {
  let output = '';
  
  for (const token of tokens) {
    if (token.content === '\n') continue;
    
    const fade = fadeMap?.get(token.key) ?? defaultFade;
    const color = token.color || '#ffffff';
    const ansiColor = hexToAnsi(color, fade);
    output += ansiColor + token.content + ANSI.reset;
  }
  
  return output;
}

/**
 * Compute transition data between two code snippets using shiki-magic-move.
 * Returns token-level diff information for smooth animations.
 * @param {Object|null} prevTokens - Previous keyed tokens
 * @param {Object|null} currTokens - Current keyed tokens
 * @returns {Object} Transition data with enter/leave/move tokens and line types
 */
export function computeTokenTransition(prevTokens, currTokens) {
  if (!prevTokens || !currTokens) {
    return {
      tokens: currTokens?.tokens || [],
      enterTokens: new Set(),
      leaveTokens: new Set(),
      moveTokens: new Map(),
      lineTypes: {},
      deletionsAfter: {},
    };
  }
  
  const prevKeys = new Set(prevTokens.tokens.map(t => t.key));
  const currKeys = new Set(currTokens.tokens.map(t => t.key));
  
  // Tokens entering (new in current)
  const enterTokens = new Set();
  for (const key of currKeys) {
    if (!prevKeys.has(key)) {
      enterTokens.add(key);
    }
  }
  
  // Tokens leaving (removed from previous)
  const leaveTokens = new Set();
  for (const key of prevKeys) {
    if (!currKeys.has(key)) {
      leaveTokens.add(key);
    }
  }
  
  // Build line index maps
  const prevTokenLines = new Map();
  let lineIdx = 0;
  for (const token of prevTokens.tokens) {
    prevTokenLines.set(token.key, lineIdx);
    if (token.content === '\n') lineIdx++;
  }
  
  const currTokenLines = new Map();
  lineIdx = 0;
  for (const token of currTokens.tokens) {
    currTokenLines.set(token.key, lineIdx);
    if (token.content === '\n') lineIdx++;
  }
  
  // Tokens that move (same key, different position)
  const moveTokens = new Map();
  for (const token of currTokens.tokens) {
    if (prevTokenLines.has(token.key)) {
      const fromLine = prevTokenLines.get(token.key);
      const toLine = currTokenLines.get(token.key);
      if (fromLine !== toLine) {
        moveTokens.set(token.key, { fromLine, toLine });
      }
    }
  }
  
  // Compute line types for gutter display
  const lineTypes = {};
  const prevLineTokens = groupTokensByLine(prevTokens.tokens);
  const currLineTokens = groupTokensByLine(currTokens.tokens);
  
  // Track which lines have changes
  for (let i = 0; i < currLineTokens.length; i++) {
    const hasNewTokens = currLineTokens[i].some(t => enterTokens.has(t.key));
    
    // Check if this is a completely new line or modified line
    if (currLineTokens[i].every(t => enterTokens.has(t.key))) {
      lineTypes[i] = 'add';
    } else if (hasNewTokens) {
      lineTypes[i] = 'modify';
    }
  }
  
  // Track deletions: find lines that existed before but don't exist now
  const deletionsAfter = {};
  const prevLineCount = prevLineTokens.length;
  const currLineCount = currLineTokens.length;
  
  // Simple heuristic: if we have fewer lines, track where deletions occurred
  if (prevLineCount > currLineCount) {
    for (let i = 0; i < prevLineTokens.length; i++) {
      const lineTokens = prevLineTokens[i];
      if (lineTokens.every(t => leaveTokens.has(t.key))) {
        const afterLine = Math.min(i - 1, currLineCount - 1);
        deletionsAfter[afterLine] = (deletionsAfter[afterLine] || 0) + 1;
      }
    }
  }
  
  return {
    tokens: currTokens.tokens,
    prevTokens: prevTokens.tokens,
    enterTokens,
    leaveTokens,
    moveTokens,
    lineTypes,
    deletionsAfter,
    currLineTokens,
    prevLineTokens,
  };
}

/**
 * Compute "virtual" from positions for tokens that exist in the target but not in source.
 * For entering tokens, we calculate where they would have been if they existed.
 * @param {Array<Array>} currLineTokens - Current tokens grouped by line
 * @param {Array<Array>} prevLineTokens - Previous tokens grouped by line
 * @param {Map} toPositions - Target positions map
 * @param {Map} fromPositions - Source positions map
 * @param {Set} enterTokens - Set of entering token keys
 * @returns {Map} Virtual from positions for entering tokens
 */
export function computeVirtualFromPositions(currLineTokens, prevLineTokens, toPositions, fromPositions, enterTokens) {
  const virtualFromPositions = new Map();
  
  for (let lineIdx = 0; lineIdx < currLineTokens.length; lineIdx++) {
    const lineTokens = currLineTokens[lineIdx];
    
    for (const token of lineTokens) {
      if (token.content === '\n') continue;
      
      if (enterTokens.has(token.key)) {
        const toPos = toPositions.get(token.key);
        // Start at final position (no movement, just fade in)
        virtualFromPositions.set(token.key, { 
          line: toPos.line,
          x: toPos.x,
          width: token.content.length
        });
      }
    }
  }
  
  return virtualFromPositions;
}

/**
 * Compute "virtual" to positions for tokens that are leaving.
 * For leaving tokens, we calculate where they would go if they collapsed to zero width.
 * @param {Array<Array>} prevLineTokens - Previous tokens grouped by line
 * @param {Array<Array>} currLineTokens - Current tokens grouped by line
 * @param {Map} toPositions - Target positions map
 * @param {Map} fromPositions - Source positions map
 * @param {Set} leaveTokens - Set of leaving token keys
 * @returns {Map} Virtual to positions for leaving tokens
 */
export function computeVirtualToPositions(prevLineTokens, currLineTokens, toPositions, fromPositions, leaveTokens) {
  const virtualToPositions = new Map();
  
  for (let lineIdx = 0; lineIdx < prevLineTokens.length; lineIdx++) {
    const lineTokens = prevLineTokens[lineIdx];
    
    for (const token of lineTokens) {
      if (token.content === '\n') continue;
      
      if (leaveTokens.has(token.key)) {
        const fromPos = fromPositions.get(token.key);
        if (fromPos) {
          virtualToPositions.set(token.key, {
            line: fromPos.line,
            x: fromPos.x,
            width: 0
          });
        }
      }
    }
  }
  
  return virtualToPositions;
}
