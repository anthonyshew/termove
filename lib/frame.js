/**
 * Frame building for terminal rendering.
 * Functions build frame content as strings without side effects.
 * 
 * Animation timing matches shiki-magic-move (see: github.com/shikijs/shiki-magic-move):
 * 
 * Timeline (0% to 100% of animation duration):
 * |-------|-------|-------|-------|-------|-------|-------|-------|-------|-------|
 * 0%     10%    20%    30%    40%    50%    60%    70%    80%    90%   100%
 *        ↑ Leave starts fading out (delayLeave: 0.1)
 *                       ↑ Move tokens start moving (delayMove: 0.3)
 *                                                   ↑ Enter tokens start fading in (delayEnter: 0.7)
 * 
 * Each phase runs from its delay point to 100%, compressed into the remaining duration.
 */

import { ANSI, hexToAnsi, computeGutterSignForLine, getDeletionMarker } from './ansi.js';
import { easeInOutCubic } from './easing.js';
import { groupTokensByLine, buildTokenPositions, renderTokensWithFade, computeVirtualFromPositions, computeVirtualToPositions } from './tokens.js';

// Layout constants (P2: extract magic numbers)
const MIN_LINE_NUMBER_WIDTH = 3;  // Minimum digits for line numbers (bat-style)
const TERMINAL_CONTENT_WIDTH = 80; // Standard terminal width for code content
const GUTTER_PADDING = 3;         // Space for line number + sign + padding

/**
 * Default animation options matching shiki-magic-move defaults.
 * @see https://github.com/shikijs/shiki-magic-move
 */
export const defaultAnimationOptions = {
  duration: 500,
  delayMove: 0.3,
  delayLeave: 0.1,
  delayEnter: 0.7,
  delayContainer: 0.4,
  stagger: 0,
  easing: 'ease',
  animateContainer: true,
  containerStyle: true,
  globalScale: 1,
};

/**
 * Calculate the progress for a specific animation phase based on global progress and delay.
 * This implements the shiki-magic-move timing model where animations start at different
 * points within the total duration.
 * 
 * @param {number} globalProgress - Overall animation progress (0-1)
 * @param {number} delay - Delay as a ratio of total duration (0-1)
 * @returns {number} Progress for this specific animation (0-1)
 */
function calculatePhaseProgress(globalProgress, delay) {
  // Animation starts at `delay` point and runs until the end
  // The remaining time after delay is (1 - delay)
  // So we map globalProgress to a 0-1 range starting from delay
  if (globalProgress <= delay) {
    return 0;
  }
  const remainingDuration = 1 - delay;
  return Math.min((globalProgress - delay) / remainingDuration, 1);
}

const CLEAR_LINE = ANSI.clearLine;

/**
 * Build a static frame (no animation in progress).
 * @param {Object} step - Current step data with tokens
 * @param {number} stepIndex - Current step index (0-based)
 * @param {number} totalSteps - Total number of steps
 * @param {number} animationProgress - Animation progress (0-1)
 * @param {Object|null} prevStep - Previous step (unused in static frame)
 * @param {Object} config - Render config
 * @param {number} gutterFadeProgress - Gutter fade animation progress
 * @param {number} maxRenderedLines - Max lines to render (for consistent height)
 * @returns {string} Complete frame as ANSI string
 */
export function buildFrame(step, stepIndex, totalSteps, animationProgress = 1, prevStep = null, config = {}, gutterFadeProgress = 1, maxRenderedLines = 0) {
  const { filename = null, maxLineCount = null } = config;
  const { tokens, lineTypes = {}, deletionsAfter = {} } = step;
  
  // Group tokens by line
  const lineTokens = step.currLineTokens || groupTokensByLine(tokens);
  
  // Calculate render height
  const renderHeight = maxLineCount || Math.max(maxRenderedLines, lineTokens.length, 5);
  
  const lineNumberWidth = Math.max(String(renderHeight).length, MIN_LINE_NUMBER_WIDTH);
  const gutterWidth = lineNumberWidth + GUTTER_PADDING;
  const contentWidth = TERMINAL_CONTENT_WIDTH;
  const leftDashes = '\u2500'.repeat(gutterWidth);
  const rightDashes = '\u2500'.repeat(contentWidth);
  
  // Use array + join pattern for better performance (P1 fix)
  const parts = [];
  
  // Position cursor at home
  parts.push(ANSI.home);
  
  // Header
  parts.push("\n", leftDashes, "\u252c", rightDashes, CLEAR_LINE, "\n");
  
  const fileLabel = filename ? `File: ${ANSI.bold}${filename}${ANSI.reset}` : '';
  const gutterSpaces = ' '.repeat(gutterWidth);
  parts.push(gutterSpaces, "\u2502 ", fileLabel, CLEAR_LINE, "\n");
  
  parts.push(leftDashes, "\u253c", rightDashes, CLEAR_LINE, "\n");
  
  // Handle deletions before first line
  if (deletionsAfter[-1] && gutterFadeProgress > 0) {
    const emptyLineNum = ' '.repeat(lineNumberWidth);
    const deletionMarker = getDeletionMarker(gutterFadeProgress);
    parts.push(ANSI.dim, emptyLineNum, " ", ANSI.reset, deletionMarker, " \u2502", CLEAR_LINE, "\n");
  }
  
  // Build fade map for entering tokens during animation
  const fadeMap = new Map();
  if (animationProgress < 1 && step.enterTokens) {
    for (const key of step.enterTokens) {
      fadeMap.set(key, easeInOutCubic(animationProgress));
    }
  }
  
  // Render each line
  for (let i = 0; i < renderHeight; i++) {
    const lineNum = i < lineTokens.length 
      ? String(i + 1).padStart(lineNumberWidth, ' ')
      : ' '.repeat(lineNumberWidth);
    
    const lineType = lineTypes[i];
    const hasDeletionAfter = deletionsAfter[i] && i < lineTokens.length;
    const gutterSign = computeGutterSignForLine(lineType, hasDeletionAfter, gutterFadeProgress);
    
    const highlighted = i < lineTokens.length 
      ? renderTokensWithFade(lineTokens[i], fadeMap, 1)
      : '';
    
    parts.push(ANSI.dim, lineNum, " ", ANSI.reset, gutterSign, " \u2502 ", highlighted, CLEAR_LINE, "\n");
  }
  
  // Footer
  parts.push(leftDashes, "\u2534", rightDashes, CLEAR_LINE, "\n");
  
  parts.push("\n", ANSI.dim, `Step ${stepIndex + 1}/${totalSteps}: ${step.description}`, ANSI.reset, CLEAR_LINE, "\n");
  parts.push(ANSI.dim, "\u2190 \u2192 navigate, space to play, q to quit", ANSI.reset, CLEAR_LINE, "\n");
  
  return parts.join('');
}

/**
 * Build an animated frame with token movement.
 * 
 * Implements shiki-magic-move timing model:
 * - Leave tokens: fade out starting at delayLeave (0.1 = 10%)
 * - Move tokens: animate position starting at delayMove (0.3 = 30%)
 * - Enter tokens: fade in starting at delayEnter (0.7 = 70%)
 * 
 * @param {Object} fromStep - Previous step
 * @param {Object} toStep - Target step with transition data
 * @param {number} stepIndex - Target step index
 * @param {number} totalSteps - Total steps
 * @param {number} progress - Animation progress (0-1)
 * @param {Object} config - Render config (may include precomputedPositions for performance)
 * @param {number} gutterFadeProgress - Gutter fade progress (deprecated, computed internally)
 * @param {number} maxRenderedLines - Max lines to render
 * @returns {string} Complete frame as ANSI string
 */
export function buildAnimatedFrame(fromStep, toStep, stepIndex, totalSteps, progress, config = {}, gutterFadeProgress = 1, maxRenderedLines = 0) {
  const { filename = null, maxLineCount = null, precomputedPositions = null } = config;
  const { 
    tokens, 
    prevTokens,
    enterTokens = new Set(), 
    leaveTokens = new Set(),
    currLineTokens = [],
    prevLineTokens = [],
    lineTypes = {},
    deletionsAfter = {},
  } = toStep;
  
  // Get animation timing options (match shiki-magic-move defaults)
  const delayMove = config.delayMove ?? defaultAnimationOptions.delayMove;
  const delayLeave = config.delayLeave ?? defaultAnimationOptions.delayLeave;
  const delayEnter = config.delayEnter ?? defaultAnimationOptions.delayEnter;
  
  // Calculate per-phase progress values
  const moveProgress = calculatePhaseProgress(progress, delayMove);
  const leaveProgress = calculatePhaseProgress(progress, delayLeave);
  const enterProgress = calculatePhaseProgress(progress, delayEnter);
  
  // Apply easing to each phase
  const easedMoveProgress = easeInOutCubic(moveProgress);
  const easedLeaveProgress = easeInOutCubic(leaveProgress);
  const easedEnterProgress = easeInOutCubic(enterProgress);
  
  // Determine render height
  const fromLineCount = prevLineTokens?.length || 0;
  const toLineCount = currLineTokens?.length || 0;
  const renderHeight = maxLineCount || Math.max(fromLineCount, toLineCount, maxRenderedLines, 5);
  
  const lineNumberWidth = Math.max(String(renderHeight).length, MIN_LINE_NUMBER_WIDTH);
  const gutterWidth = lineNumberWidth + GUTTER_PADDING;
  const contentWidth = TERMINAL_CONTENT_WIDTH;
  const leftDashes = '\u2500'.repeat(gutterWidth);
  const rightDashes = '\u2500'.repeat(contentWidth);
  
  // Use array + join pattern for better performance (P1 fix)
  const parts = [];
  
  parts.push(ANSI.home);
  
  // Header
  parts.push("\n", leftDashes, "\u252c", rightDashes, CLEAR_LINE, "\n");
  const fileLabel = filename ? `File: ${ANSI.bold}${filename}${ANSI.reset}` : '';
  const gutterSpaces = ' '.repeat(gutterWidth);
  parts.push(gutterSpaces, "\u2502 ", fileLabel, CLEAR_LINE, "\n");
  parts.push(leftDashes, "\u253c", rightDashes, CLEAR_LINE, "\n");
  
  // Use precomputed position maps if available (P0 performance fix)
  // Otherwise compute them (for backward compatibility)
  let fromPositions, toPositions, virtualFromPositions, virtualToPositions;
  if (precomputedPositions) {
    ({ fromPositions, toPositions, virtualFromPositions, virtualToPositions } = precomputedPositions);
  } else {
    fromPositions = prevLineTokens ? buildTokenPositions(prevLineTokens) : new Map();
    toPositions = buildTokenPositions(currLineTokens);
    virtualFromPositions = computeVirtualFromPositions(currLineTokens, prevLineTokens || [], toPositions, fromPositions, enterTokens);
    virtualToPositions = computeVirtualToPositions(prevLineTokens || [], currLineTokens, toPositions, fromPositions, leaveTokens);
  }
  
  // Collect all tokens with interpolated positions
  const renderTokensList = [];
  
  // Tokens in target state (both moving and entering)
  for (const token of tokens) {
    const toPos = toPositions.get(token.key);
    if (!toPos) continue;
    
    let fromPos = fromPositions.get(token.key);
    let fade = 1;
    let positionProgress = easedMoveProgress;
    
    if (enterTokens.has(token.key)) {
      // Entering tokens: fade in with enterProgress, no movement
      fromPos = virtualFromPositions.get(token.key);
      fade = easedEnterProgress;
      positionProgress = 1; // No position interpolation for entering tokens
    }
    
    let line = toPos.line;
    let x = toPos.x;
    
    if (fromPos) {
      // Interpolate position based on move progress
      line = fromPos.line + (toPos.line - fromPos.line) * positionProgress;
      x = fromPos.x + (toPos.x - fromPos.x) * positionProgress;
    }
    
    renderTokensList.push({ token, line, x, fade });
  }
  
  // Leaving tokens (fade out with leaveProgress)
  if (prevTokens) {
    for (const token of prevTokens) {
      if (!leaveTokens.has(token.key)) continue;
      
      const fromPos = fromPositions.get(token.key);
      if (fromPos) {
        renderTokensList.push({
          token,
          line: fromPos.line,
          x: fromPos.x,
          fade: 1 - easedLeaveProgress,
        });
      }
    }
  }
  
  // Group tokens by interpolated line
  const tokensByLine = new Map();
  for (const rt of renderTokensList) {
    const lineIdx = Math.round(rt.line);
    if (!tokensByLine.has(lineIdx)) {
      tokensByLine.set(lineIdx, []);
    }
    tokensByLine.get(lineIdx).push(rt);
  }
  
  // Sort by rounded x position, with fully visible tokens (fade === 1) before fading ones
  // Using rounded x ensures tokens that will render at the same position are grouped together,
  // and the full-fade ones get priority over fading tokens
  for (const [, lineRenderTokens] of tokensByLine) {
    lineRenderTokens.sort((a, b) => {
      const aRoundedX = Math.round(a.x);
      const bRoundedX = Math.round(b.x);
      if (aRoundedX !== bRoundedX) return aRoundedX - bRoundedX;
      // At same rounded x position, fully visible tokens come first
      // This gives them priority when there would be overlap
      return b.fade - a.fade;
    });
  }
  
  // Calculate gutter fade based on combined animation progress
  // Fade in gutter signs as the animation progresses
  const computedGutterFade = easeInOutCubic(progress);
  
  // Render each line
  for (let i = 0; i < renderHeight; i++) {
    let displayLineNum;
    if (i < toLineCount) {
      displayLineNum = String(i + 1).padStart(lineNumberWidth, ' ');
    } else if (i < fromLineCount) {
      displayLineNum = String(i + 1).padStart(lineNumberWidth, ' ');
    } else {
      displayLineNum = ' '.repeat(lineNumberWidth);
    }
    
    const lineType = lineTypes[i];
    const hasDeletionAfter = deletionsAfter[i] && i < toLineCount;
    const gutterSign = computeGutterSignForLine(lineType, hasDeletionAfter, computedGutterFade);
    
    // Build line content using array join for performance
    const lineRenderTokens = tokensByLine.get(i) || [];
    const lineParts = [];
    
    if (lineRenderTokens.length > 0) {
      let currentX = 0;
      for (const rt of lineRenderTokens) {
        const { token, x, fade } = rt;
        if (token.content === '\n') continue;
        
        // Skip tokens with zero fade (completely invisible)
        if (fade <= 0) continue;
        
        const targetX = Math.round(x);
        
        // Handle overlapping tokens: if targetX is behind currentX, skip spacing
        // This can happen during animations when tokens are transitioning
        if (targetX > currentX) {
          lineParts.push(' '.repeat(targetX - currentX));
          currentX = targetX;
        } else if (targetX < currentX) {
          // Token would overlap with previous content - skip it if it's fading in/out
          // Full-fade tokens have already been rendered first due to sort order
          if (fade < 1) continue;
        }
        
        const color = token.color || '#ffffff';
        // Space characters don't need color - they're invisible anyway
        // Just add them as literal spaces to maintain proper spacing
        if (token.content.trim() === '') {
          lineParts.push(token.content);
        } else {
          const ansiColor = hexToAnsi(color, fade);
          lineParts.push(ansiColor, token.content, ANSI.reset);
        }
        currentX = Math.max(currentX, targetX + token.content.length);
      }
    }
    
    const highlighted = lineParts.join('');
    parts.push(ANSI.dim, displayLineNum, " ", ANSI.reset, gutterSign, " \u2502 ", highlighted, CLEAR_LINE, "\n");
  }
  
  // Footer
  parts.push(leftDashes, "\u2534", rightDashes, CLEAR_LINE, "\n");
  parts.push("\n", ANSI.dim, `Step ${stepIndex + 1}/${totalSteps}: ${toStep.description}`, ANSI.reset, CLEAR_LINE, "\n");
  parts.push(ANSI.dim, "\u2190 \u2192 navigate, space to play, q to quit", ANSI.reset, CLEAR_LINE, "\n");
  
  return parts.join('');
}
