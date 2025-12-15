import readline from 'readline';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';
import { execSync } from 'child_process';
import {
  initHighlighter,
  highlightLine,
  highlightWithInlineDiff,
  highlightWithInlineDiffRemoval,
  prepareHighlighting,
} from './highlighter.js';

// Default Vercel theme path
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_THEME_PATH = path.join(__dirname, 'themes', 'vercel.json');

const ANSI = {
  clear: "\x1b[2J",
  home: "\x1b[H",
  hide: "\x1b[?25l",
  show: "\x1b[?25h",
  reset: "\x1b[0m",
  dim: "\x1b[2m",
  bold: "\x1b[1m",
  // Git-style gutter signs
  gutterAdd: "\x1b[38;5;114m", // green for +
  gutterRemove: "\x1b[38;5;203m", // red for -
  gutterModify: "\x1b[38;5;221m", // yellow for ~
};



// Run git diff on two strings, returns the raw diff output
function gitDiff(contentA, contentB) {
  const tmpDir = os.tmpdir();
  const fileA = path.join(tmpDir, `termorph-a-${process.pid}.txt`);
  const fileB = path.join(tmpDir, `termorph-b-${process.pid}.txt`);
  
  try {
    fs.writeFileSync(fileA, contentA);
    fs.writeFileSync(fileB, contentB);
    
    // Use git diff with histogram algorithm (generally produces better diffs)
    // --no-index allows diffing files outside a git repo
    const result = execSync(
      `git diff --no-index --no-color --diff-algorithm=histogram "${fileA}" "${fileB}"`,
      { encoding: 'utf-8', stdio: ['pipe', 'pipe', 'pipe'] }
    );
    return result;
  } catch (e) {
    // git diff returns exit code 1 when files differ (this is normal, not an error)
    if (e.stdout !== undefined) {
      return e.stdout;
    }
    throw e;
  } finally {
    // Clean up temp files
    try { fs.unlinkSync(fileA); } catch {}
    try { fs.unlinkSync(fileB); } catch {}
  }
}

// Run git diff with character-level granularity for inline diffs
function gitWordDiff(contentA, contentB) {
  const tmpDir = os.tmpdir();
  const fileA = path.join(tmpDir, `termorph-a-${process.pid}.txt`);
  const fileB = path.join(tmpDir, `termorph-b-${process.pid}.txt`);
  
  try {
    fs.writeFileSync(fileA, contentA);
    fs.writeFileSync(fileB, contentB);
    
    // --word-diff=porcelain gives machine-readable diff
    // --word-diff-regex='.' gives character-level granularity
    const result = execSync(
      `git diff --no-index --no-color --word-diff=porcelain --word-diff-regex='.' "${fileA}" "${fileB}"`,
      { encoding: 'utf-8', stdio: ['pipe', 'pipe', 'pipe'] }
    );
    return result;
  } catch (e) {
    if (e.stdout !== undefined) {
      return e.stdout;
    }
    throw e;
  } finally {
    try { fs.unlinkSync(fileA); } catch {}
    try { fs.unlinkSync(fileB); } catch {}
  }
}

// Parse unified diff format into line operations
function parseUnifiedDiff(diffOutput, linesA, linesB) {
  const ops = [];
  const lines = diffOutput.split('\n');
  
  let aIdx = 0;
  let bIdx = 0;
  let inHunk = false;
  
  for (const line of lines) {
    // Skip diff headers
    if (line.startsWith('diff ') || line.startsWith('index ') || 
        line.startsWith('---') || line.startsWith('+++')) {
      continue;
    }
    
    // Parse hunk header: @@ -start,count +start,count @@
    const hunkMatch = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunkMatch) {
      const hunkAStart = parseInt(hunkMatch[1], 10) - 1; // 0-indexed
      const hunkBStart = parseInt(hunkMatch[2], 10) - 1;
      
      // Add 'keep' ops for lines before this hunk
      while (aIdx < hunkAStart && bIdx < hunkBStart) {
        ops.push({ type: 'keep', aIndex: aIdx, bIndex: bIdx, line: linesA[aIdx] });
        aIdx++;
        bIdx++;
      }
      
      inHunk = true;
      continue;
    }
    
    if (!inHunk) continue;
    
    if (line.startsWith('-')) {
      // Line removed from A
      ops.push({ type: 'remove', lineIndex: aIdx, line: linesA[aIdx] });
      aIdx++;
    } else if (line.startsWith('+')) {
      // Line added in B
      ops.push({ type: 'add', lineIndex: bIdx, line: linesB[bIdx] });
      bIdx++;
    } else if (line.startsWith(' ')) {
      // Context line (unchanged)
      ops.push({ type: 'keep', aIndex: aIdx, bIndex: bIdx, line: linesA[aIdx] });
      aIdx++;
      bIdx++;
    } else if (line === '' && aIdx < linesA.length) {
      // Empty line in diff output could be end of hunk or actual empty line
      // Check if we're still in bounds
    }
  }
  
  // Add remaining 'keep' ops for lines after the last hunk
  while (aIdx < linesA.length && bIdx < linesB.length) {
    ops.push({ type: 'keep', aIndex: aIdx, bIndex: bIdx, line: linesA[aIdx] });
    aIdx++;
    bIdx++;
  }
  
  return ops;
}

// Parse word diff porcelain format for inline character-level changes
function parseWordDiff(lineA, lineB) {
  if (lineA === lineB) {
    return { segments: [{ type: 'same', text: lineA }], hasChanges: false };
  }
  
  // Use git's word diff for this specific line pair
  const diffOutput = gitWordDiff(lineA + '\n', lineB + '\n');
  const segments = [];
  const lines = diffOutput.split('\n');
  
  let inContent = false;
  
  for (const line of lines) {
    // Skip headers
    if (line.startsWith('diff ') || line.startsWith('index ') || 
        line.startsWith('---') || line.startsWith('+++') ||
        line.startsWith('@@')) {
      inContent = true;
      continue;
    }
    
    if (!inContent) continue;
    
    if (line.startsWith('~')) {
      // End of line marker in porcelain format, skip
      continue;
    } else if (line.startsWith('-')) {
      // Removed text
      segments.push({ type: 'remove', text: line.slice(1) });
    } else if (line.startsWith('+')) {
      // Added text
      segments.push({ type: 'add', text: line.slice(1) });
    } else if (line.startsWith(' ')) {
      // Unchanged text
      segments.push({ type: 'same', text: line.slice(1) });
    } else if (line.length > 0) {
      // Regular text (no prefix) - treat as same
      segments.push({ type: 'same', text: line });
    }
  }
  
  // Merge consecutive segments of the same type
  const merged = [];
  for (const seg of segments) {
    if (seg.text === '') continue;
    if (merged.length > 0 && merged[merged.length - 1].type === seg.type) {
      merged[merged.length - 1].text += seg.text;
    } else {
      merged.push({ ...seg });
    }
  }
  
  // If parsing failed or produced no segments, fall back to simple diff
  if (merged.length === 0) {
    return {
      segments: [
        { type: 'remove', text: lineA },
        { type: 'add', text: lineB }
      ],
      hasChanges: true
    };
  }
  
  return { segments: merged, hasChanges: true };
}

// Compute diff between two snippets and return a single transition step
// with all the information needed for beautiful animation
// Uses git diff for accurate, battle-tested diffing
function computeSteps(snippetA, snippetB) {
  const linesA = snippetA.split('\n');
  const linesB = snippetB.split('\n');
  
  const steps = [];
  
  // Step 0: initial state
  steps.push({
    lines: [...linesA],
    description: 'Initial state',
    changedLines: [],
    changeType: null,
    inlineDiffs: null,
  });
  
  if (snippetA === snippetB) {
    return steps;
  }
  
  // Use git diff to compute line-level changes
  const diffOutput = gitDiff(snippetA, snippetB);
  const ops = parseUnifiedDiff(diffOutput, linesA, linesB);
  
  // Build a comprehensive diff that maps old lines to new lines
  const lineMapping = [];
  
  let oldIdx = 0;
  let newIdx = 0;
  
  for (const op of ops) {
    if (op.type === 'keep') {
      lineMapping.push({ oldIdx, newIdx, type: 'keep' });
      oldIdx++;
      newIdx++;
    } else if (op.type === 'remove') {
      lineMapping.push({ oldIdx, newIdx: -1, type: 'remove', line: op.line });
      oldIdx++;
    } else if (op.type === 'add') {
      lineMapping.push({ oldIdx: -1, newIdx, type: 'add', line: op.line });
      newIdx++;
    }
  }
  
  // Calculate similarity between two lines (0-1)
  // Simple character overlap ratio
  function lineSimilarity(a, b) {
    if (a === b) return 1;
    if (!a || !b) return 0;
    const setA = new Set(a);
    const setB = new Set(b);
    let common = 0;
    for (const char of setA) {
      if (setB.has(char)) common++;
    }
    return common / Math.max(setA.size, setB.size);
  }
  
  // Now, try to pair up adjacent remove+add operations as modifications
  // Only pair if lines are similar enough (>30% common characters)
  const SIMILARITY_THRESHOLD = 0.3;
  
  const finalMapping = [];
  let i = 0;
  while (i < lineMapping.length) {
    const curr = lineMapping[i];
    
    if (curr.type === 'remove') {
      // Look ahead for adds that could be paired as modifications
      const removes = [curr];
      let j = i + 1;
      while (j < lineMapping.length && lineMapping[j].type === 'remove') {
        removes.push(lineMapping[j]);
        j++;
      }
      
      const adds = [];
      while (j < lineMapping.length && lineMapping[j].type === 'add') {
        adds.push(lineMapping[j]);
        j++;
      }
      
      // Try to pair removes with adds as modifications, but only if similar
      const usedAdds = new Set();
      
      for (const rem of removes) {
        // Find the best matching add (highest similarity)
        let bestAdd = null;
        let bestSimilarity = SIMILARITY_THRESHOLD;
        
        for (let k = 0; k < adds.length; k++) {
          if (usedAdds.has(k)) continue;
          const sim = lineSimilarity(rem.line, adds[k].line);
          if (sim > bestSimilarity) {
            bestSimilarity = sim;
            bestAdd = k;
          }
        }
        
        if (bestAdd !== null) {
          // Pair as modification - use git's word diff for inline changes
          usedAdds.add(bestAdd);
          finalMapping.push({
            oldIdx: rem.oldIdx,
            newIdx: adds[bestAdd].newIdx,
            type: 'modify',
            inlineDiff: parseWordDiff(rem.line, adds[bestAdd].line),
          });
        } else {
          // No good match - treat as pure removal
          finalMapping.push(rem);
        }
      }
      
      // Remaining adds (insertions)
      for (let k = 0; k < adds.length; k++) {
        if (!usedAdds.has(k)) {
          finalMapping.push(adds[k]);
        }
      }
      
      i = j;
    } else {
      finalMapping.push(curr);
      i++;
    }
  }
  
  // Build the final step with all change information
  const changedLines = [];
  const lineTypes = {};
  const inlineDiffs = {};
  
  // Track deletions: deletionsAfter[lineIdx] = count of lines deleted after line lineIdx
  // A deletion after line N means content was removed between line N and N+1 in the new file
  // deletionsAfter[-1] means lines were deleted at the very beginning (before line 0)
  const deletionsAfter = {};
  
  // Track line movements for position animation
  // lineMovements[newIdx] = { fromIdx, toIdx, type }
  // For 'keep' lines: fromIdx is where it was, toIdx is where it's going
  // For 'add' lines: fromIdx is -1 (didn't exist), toIdx is where it appears
  // For 'remove' lines: fromIdx is where it was, toIdx is -1 (will disappear)
  const lineMovements = {};
  
  // First pass: build the line movements and track where deletions occur
  // We need to find: for each removal, what's the last non-removed line before it in the new file?
  let lastNewIdx = -1; // -1 represents "before the first line"
  
  for (const mapping of finalMapping) {
    if (mapping.type === 'add') {
      changedLines.push(mapping.newIdx);
      lineTypes[mapping.newIdx] = 'add';
      lineMovements[mapping.newIdx] = {
        fromIdx: -1,
        toIdx: mapping.newIdx,
        type: 'add',
        line: mapping.line,
      };
      lastNewIdx = mapping.newIdx;
    } else if (mapping.type === 'modify') {
      changedLines.push(mapping.newIdx);
      lineTypes[mapping.newIdx] = 'modify';
      if (mapping.inlineDiff && mapping.inlineDiff.hasChanges) {
        inlineDiffs[mapping.newIdx] = mapping.inlineDiff;
      }
      lineMovements[mapping.newIdx] = {
        fromIdx: mapping.oldIdx,
        toIdx: mapping.newIdx,
        type: 'modify',
      };
      lastNewIdx = mapping.newIdx;
    } else if (mapping.type === 'keep') {
      lineTypes[mapping.newIdx] = 'keep';
      lineMovements[mapping.newIdx] = {
        fromIdx: mapping.oldIdx,
        toIdx: mapping.newIdx,
        type: 'keep',
      };
      lastNewIdx = mapping.newIdx;
    } else if (mapping.type === 'remove') {
      // Track removed lines separately - they need to animate out
      // We use negative indices to store removal info
      lineMovements[`remove_${mapping.oldIdx}`] = {
        fromIdx: mapping.oldIdx,
        toIdx: -1,
        type: 'remove',
        line: mapping.line,
      };
      // Track that a deletion occurred after lastNewIdx
      deletionsAfter[lastNewIdx] = (deletionsAfter[lastNewIdx] || 0) + 1;
    }
  }
  
  // Determine the primary change type for animation purposes
  const hasAdds = finalMapping.some(m => m.type === 'add');
  const hasRemoves = finalMapping.some(m => m.type === 'remove');
  const hasModifies = finalMapping.some(m => m.type === 'modify');
  
  let changeType = 'modify';
  if (hasModifies || (hasAdds && hasRemoves)) {
    changeType = 'modify';
  } else if (hasAdds && !hasRemoves) {
    changeType = 'add';
  } else if (hasRemoves && !hasAdds) {
    changeType = 'remove';
  }
  
  steps.push({
    lines: [...linesB],
    linesA: [...linesA], // Keep reference to previous lines for animation
    description: 'Final state',
    changedLines,
    changeType,
    fadingIn: changeType === 'add' || changeType === 'modify',
    lineTypes,
    inlineDiffs: Object.keys(inlineDiffs).length > 0 ? inlineDiffs : null,
    lineMovements, // New: track where each line moves from/to
    deletionsAfter: Object.keys(deletionsAfter).length > 0 ? deletionsAfter : null, // Track where lines were deleted
  });
  
  return steps;
}

// Easing function for smooth animation
function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ANSI code to clear from cursor to end of line
const CLEAR_LINE = "\x1b[K";

// Track max lines we've ever rendered to ensure full clearing
let maxRenderedLines = 0;

// Get the gutter sign for a line based on its type
// gutterFadeProgress controls the fade animation (0 = invisible, 1 = fully visible)
function getGutterSign(lineType, gutterFadeProgress = 1) {
  // If fade progress is 0, don't show any sign
  if (gutterFadeProgress <= 0) return ' ';
  
  // Apply fade to the color if not fully visible
  if (gutterFadeProgress < 1) {
    const fadedIntensity = Math.round(gutterFadeProgress * 255);
    switch (lineType) {
      case 'add':
        // Fade green (114 in 256-color palette -> rgb approximately 135, 195, 119)
        return `\x1b[38;2;${Math.round(135 * gutterFadeProgress)};${Math.round(195 * gutterFadeProgress)};${Math.round(119 * gutterFadeProgress)}m+\x1b[0m`;
      case 'modify':
        // Fade yellow (221 in 256-color palette -> rgb approximately 250, 216, 89)
        return `\x1b[38;2;${Math.round(250 * gutterFadeProgress)};${Math.round(216 * gutterFadeProgress)};${Math.round(89 * gutterFadeProgress)}m~\x1b[0m`;
      case 'remove':
        // Fade red (203 in 256-color palette -> rgb approximately 255, 95, 95)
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

// Get the deletion marker for rendering on a line where content was deleted after it
// deletionFadeProgress controls the fade animation (0 = invisible, 1 = fully visible)
function getDeletionMarker(deletionFadeProgress = 1) {
  if (deletionFadeProgress <= 0) return ' ';
  
  // Use underscore character like bat does for deletion marker
  if (deletionFadeProgress < 1) {
    // Fade red color
    return `\x1b[38;2;${Math.round(255 * deletionFadeProgress)};${Math.round(95 * deletionFadeProgress)};${Math.round(95 * deletionFadeProgress)}m_\x1b[0m`;
  }
  
  return ANSI.gutterRemove + '_' + ANSI.reset;
}

// Render the current state
// cumulativeLineTypes: line types computed from initial state to current state (for git signs)
// cumulativeDeletions: deletionsAfter map from initial state to current state
// gutterFadeProgress: 0-1 fade value for git signs (used during step transitions)
function render(step, stepIndex, totalSteps, animationProgress = 1, prevStep = null, config = {}, cumulativeLineTypes = null, gutterFadeProgress = 1, cumulativeDeletions = null) {
  const { lines, description, lineTypes, inlineDiffs } = step;
  const { lang = 'text', filename = null, maxLineCount = null } = config;
  // Support both old (changedLine) and new (changedLines) format
  const changedLines = step.changedLines || (step.changedLine >= 0 ? [step.changedLine] : []);
  const changedLinesSet = new Set(changedLines);
  
  // Use cumulative line types for git signs if provided, otherwise use step's lineTypes
  const displayLineTypes = cumulativeLineTypes || lineTypes;
  
  // Use maxLineCount from config (longest file across all steps) if available,
  // otherwise fall back to dynamic calculation
  if (maxLineCount) {
    maxRenderedLines = maxLineCount;
  } else {
    const currentMaxLines = Math.max(lines.length, prevStep?.lines?.length || 0, 5);
    maxRenderedLines = Math.max(maxRenderedLines, currentMaxLines);
  }
  
  // Calculate line number width based on total lines (minimum 3 to match bat style)
  const lineNumberWidth = Math.max(String(maxRenderedLines).length, 3);
  
  // Build header like bat exactly:
  // ───────┬────────────────────────────────────────────────────────────
  //        │ File: filename.js
  // ───────┼────────────────────────────────────────────────────────────
  const gutterWidth = lineNumberWidth + 3; // line number + space + git sign + space
  const contentWidth = 80;
  const leftDashes = '─'.repeat(gutterWidth);
  const rightDashes = '─'.repeat(contentWidth);
  
  process.stdout.write(ANSI.home);
  
  // Top border: ───────┬────────────────────
  process.stdout.write(
    "\n" +
      ANSI.dim +
      leftDashes + "┬" + rightDashes +
      ANSI.reset +
      CLEAR_LINE +
      "\n",
  );
  
  // File name line:        │ File: filename.js
  const fileLabel = filename ? `File: ${ANSI.bold}${filename}${ANSI.reset}` : '';
  const gutterSpaces = ' '.repeat(gutterWidth);
  process.stdout.write(
    ANSI.dim +
      gutterSpaces + "│ " +
      ANSI.reset +
      fileLabel +
      CLEAR_LINE +
      "\n",
  );
  
  // Separator: ───────┼────────────────────
  process.stdout.write(
    ANSI.dim +
      leftDashes + "┼" + rightDashes +
      ANSI.reset +
      CLEAR_LINE +
      "\n",
  );

  // Use cumulative deletions if provided, otherwise use step's deletionsAfter
  const displayDeletions = cumulativeDeletions || step.deletionsAfter || {};
  
  // Check for deletions before the first line (deletionsAfter[-1])
  // This is a special case that needs its own line since there's no line above it
  if (displayDeletions[-1] && gutterFadeProgress > 0) {
    const emptyLineNum = ' '.repeat(lineNumberWidth);
    const deletionMarker = getDeletionMarker(gutterFadeProgress);
    process.stdout.write(
      ANSI.dim + emptyLineNum + " " + ANSI.reset + deletionMarker + ANSI.dim + " │" + ANSI.reset + CLEAR_LINE + "\n",
    );
  }

  for (let i = 0; i < maxRenderedLines; i++) {
    const line = lines[i] || '';
    const isChangedLine = changedLinesSet.has(i);
    const lineType = lineTypes ? lineTypes[i] : null;
    // Use cumulative line types for git signs display
    const displayLineType = displayLineTypes ? displayLineTypes[i] : null;
    
    // Format line number (right-aligned, 1-indexed) or empty if beyond content
    const lineNum = i < lines.length 
      ? String(i + 1).padStart(lineNumberWidth, ' ')
      : ' '.repeat(lineNumberWidth);
    
    // Determine gutter sign:
    // - If line has a modification (~), show ~ (don't show deletion marker)
    // - If line has deletions after it and is not a modification, show _ (deletion marker)
    // - Otherwise show the normal gutter sign (+, or space)
    const hasDeletionAfter = displayDeletions[i] && i < lines.length;
    const isModification = displayLineType === 'modify';
    
    let gutterSign;
    if (isModification) {
      // Modifications take precedence - don't show deletion marker
      gutterSign = getGutterSign(displayLineType, gutterFadeProgress);
    } else if (hasDeletionAfter) {
      // Show deletion marker on this line (content was deleted after it)
      gutterSign = getDeletionMarker(gutterFadeProgress);
    } else {
      // Normal gutter sign
      gutterSign = getGutterSign(displayLineType, gutterFadeProgress);
    }
    
    let highlighted;
    
    if (animationProgress < 1 && isChangedLine) {
      const fade = easeInOutCubic(animationProgress);
      
      // Check if we have inline diff for this line (modified line with character-level changes)
      if (inlineDiffs && inlineDiffs[i]) {
        // Use inline diff: 'same' parts stay at full brightness, 'add' parts fade in
        highlighted = highlightWithInlineDiff(inlineDiffs[i], lang, fade);
      } else {
        // No inline diff (pure addition) - fade in the entire line
        highlighted = highlightLine(line, lang, fade);
      }
    } else {
      // No animation or not a changed line
      highlighted = highlightLine(line, lang);
    }
    
    // Format: "   1 ~ │ content" (like bat)
    process.stdout.write(
      ANSI.dim + lineNum + " " + ANSI.reset + gutterSign + ANSI.dim + " │ " + ANSI.reset + highlighted + CLEAR_LINE + "\n",
    );
  }

  // Footer separator like bat: ───────┴────────────────────
  process.stdout.write(
    ANSI.dim +
      leftDashes + "┴" + rightDashes +
      ANSI.reset +
      CLEAR_LINE +
      "\n",
  );
  
  // Status line - clear rest of line to remove old text
  process.stdout.write(
    "\n" +
      ANSI.dim +
      `Step ${stepIndex + 1}/${totalSteps}: ${description}` +
      ANSI.reset +
      CLEAR_LINE +
      "\n",
  );
  process.stdout.write(
    ANSI.dim +
      "← → navigate, space to play, q to quit" +
      ANSI.reset +
      CLEAR_LINE +
      "\n",
  );
}

// Animate transition between steps using multi-phase animation:
// Phase 0: Fade out old git signs
// Phase 1: Move existing lines to make space
// Phase 2: Fade in new content
// Phase 3: Fade in new git signs
// The 'direction' parameter indicates if we're going 'forward' or 'backward'
// fromStepIndex: the index of the step we're coming FROM (for displaying correct step number during fade out)
async function animateTransition(fromStep, toStep, fromStepIndex, toStepIndex, totalSteps, config = {}, direction = 'forward', fromStepLineTypes = null) {
  const duration = config.animationDuration ?? 300; // ms
  const gutterFadeDuration = 100; // ms - quick fade for git signs
  const fps = 60;
  
  // For backward transitions, we need to compute the diff from fromStep to toStep
  // since toStep.lineMovements was computed for a forward transition
  let animationStep = toStep;
  
  if (direction === 'backward' && fromStep.lines && toStep.lines) {
    // Compute fresh diff for backward direction (for animation purposes only)
    const fromContent = fromStep.lines.join('\n');
    const toContent = toStep.lines.join('\n');
    const microSteps = computeSteps(fromContent, toContent);
    
    // Use the computed transition step (index 1) if available
    if (microSteps.length > 1) {
      animationStep = {
        ...toStep,
        ...microSteps[1],
        description: toStep.description,
        // Clear inline diffs for backward transitions - character-level morphing
        // looks wrong when reversing because it tries to merge unrelated characters.
        // Instead, we just fade whole lines in/out like other line movements.
        inlineDiffs: null,
      };
    }
  }
  
  // Git signs should ALWAYS show the forward direction diff (from previous step to current step)
  // When going backward to step N, we show the diff from step N-1 to step N (not from step N+1 to step N)
  // The toStep.lineTypes already contains this forward diff (computed during createPresentationSteps)
  // For step 0, there are no git signs (no previous step)
  const newStepLineTypes = toStepIndex === 0 ? {} : (toStep.lineTypes || {});
  // Line types from the step we're leaving (for fade out)
  const oldStepLineTypes = fromStepLineTypes || {};
  
  // Deletions should also show forward direction only
  const newStepDeletions = toStepIndex === 0 ? {} : (toStep.deletionsAfter || {});
  // Deletions from the step we're leaving (for fade out)
  const oldStepDeletions = fromStep.deletionsAfter || {};
  
  // Check if animationStep has lineMovements (computed diff data)
  // If not (e.g., no changes), use simple render
  const hasLineMovements = animationStep.lineMovements && Object.keys(animationStep.lineMovements).length > 0;
  
  if (!hasLineMovements) {
    // Fall back to simple fade animation (original behavior)
    
    // Phase 0: Fade out old git signs (show fromStep with fromStepIndex)
    const startTime0 = Date.now();
    while (true) {
      const elapsed = Date.now() - startTime0;
      const gutterProgress = Math.min(elapsed / gutterFadeDuration, 1);
      const easedGutterProgress = easeInOutCubic(1 - gutterProgress); // Fade OUT
      render(fromStep, fromStepIndex, totalSteps, 1, null, config, oldStepLineTypes, easedGutterProgress, oldStepDeletions);
      if (gutterProgress >= 1) break;
      await sleep(1000 / fps);
    }
    
    // Content animation with git signs hidden
    const startTime = Date.now();
    while (true) {
      const elapsed = Date.now() - startTime;
      const progress = Math.min(elapsed / duration, 1);
      render(toStep, toStepIndex, totalSteps, progress, fromStep, config, newStepLineTypes, 0, newStepDeletions);
      if (progress >= 1) break;
      await sleep(1000 / fps);
    }
    
    // Phase 3: Fade in new git signs
    const startTime3 = Date.now();
    while (true) {
      const elapsed = Date.now() - startTime3;
      const gutterProgress = Math.min(elapsed / gutterFadeDuration, 1);
      const easedGutterProgress = easeInOutCubic(gutterProgress);
      render(toStep, toStepIndex, totalSteps, 1, fromStep, config, newStepLineTypes, easedGutterProgress, newStepDeletions);
      if (gutterProgress >= 1) break;
      await sleep(1000 / fps);
    }
    return;
  }
  
  // Phase 0: Fade out old git signs (show fromStep with fromStepIndex)
  const startTime0 = Date.now();
  while (true) {
    const elapsed = Date.now() - startTime0;
    const gutterProgress = Math.min(elapsed / gutterFadeDuration, 1);
    const easedGutterProgress = easeInOutCubic(1 - gutterProgress); // Fade OUT
    render(fromStep, fromStepIndex, totalSteps, 1, null, config, oldStepLineTypes, easedGutterProgress, oldStepDeletions);
    if (gutterProgress >= 1) break;
    await sleep(1000 / fps);
  }
  
  // Phase 1: Move existing lines to make space (insert blank lines)
  // Git signs are hidden during this phase
  const phase1Duration = duration * 0.5;
  const startTime1 = Date.now();
  
  while (true) {
    const elapsed = Date.now() - startTime1;
    const progress = Math.min(elapsed / phase1Duration, 1);
    
    // Pass gutterFadeProgress = 0 to hide git signs during animation
    renderTwoPhase(fromStep, animationStep, toStepIndex, totalSteps, progress, 1, config, 0, newStepLineTypes, 0, newStepDeletions);
    
    if (progress >= 1) break;
    await sleep(1000 / fps);
  }
  
  // Phase 2: Fade in the new content
  // Git signs are still hidden
  const phase2Duration = duration * 0.5;
  const startTime2 = Date.now();
  
  while (true) {
    const elapsed = Date.now() - startTime2;
    const progress = Math.min(elapsed / phase2Duration, 1);
    
    // Pass gutterFadeProgress = 0 to hide git signs during animation
    renderTwoPhase(fromStep, animationStep, toStepIndex, totalSteps, 1, 2, config, progress, newStepLineTypes, 0, newStepDeletions);
    
    if (progress >= 1) break;
    await sleep(1000 / fps);
  }
  
  // Phase 3: Fade in new git signs (showing diff from previous step to current step)
  const startTime3 = Date.now();
  while (true) {
    const elapsed = Date.now() - startTime3;
    const gutterProgress = Math.min(elapsed / gutterFadeDuration, 1);
    const easedGutterProgress = easeInOutCubic(gutterProgress);
    
    // Render final state with fading git signs
    render(toStep, toStepIndex, totalSteps, 1, fromStep, config, newStepLineTypes, easedGutterProgress, newStepDeletions);
    
    if (gutterProgress >= 1) break;
    await sleep(1000 / fps);
  }
}

// Two-phase rendering: Phase 1 moves lines, Phase 2 fades in content
// cumulativeLineTypes: line types from initial state to final state (for git signs)
// gutterFadeProgress: 0-1 fade value for git signs
// cumulativeDeletions: deletionsAfter map from initial state to final state
function renderTwoPhase(fromStep, toStep, stepIndex, totalSteps, moveProgress, phase, config = {}, fadeProgress = 0, cumulativeLineTypes = null, gutterFadeProgress = 1, cumulativeDeletions = null) {
  const { lang = 'text', filename = null, maxLineCount = null } = config;
  const lineMovements = toStep.lineMovements || {};
  // Use linesA from toStep if available (set by computeSteps), otherwise fall back to fromStep.lines
  const linesA = toStep.linesA || fromStep?.lines || [];
  const linesB = toStep.lines;
  
  // Use cumulative line types for git signs if provided
  const displayLineTypes = cumulativeLineTypes || toStep.lineTypes || {};
  
  const easedMoveProgress = easeInOutCubic(moveProgress);
  const easedFadeProgress = easeInOutCubic(fadeProgress);
  
  // Determine render height
  const fromLines = linesA.length;
  const toLines = linesB.length;
  const renderHeight = maxLineCount || Math.max(fromLines, toLines, maxRenderedLines, 5);
  maxRenderedLines = Math.max(maxRenderedLines, renderHeight);
  
  // Calculate line number width
  const lineNumberWidth = Math.max(String(maxRenderedLines).length, 3);
  
  // Build header
  const gutterWidth = lineNumberWidth + 3;
  const contentWidth = 80;
  const leftDashes = '─'.repeat(gutterWidth);
  const rightDashes = '─'.repeat(contentWidth);
  
  process.stdout.write(ANSI.home);
  
  // Top border
  process.stdout.write(
    "\n" + ANSI.dim + leftDashes + "┬" + rightDashes + ANSI.reset + CLEAR_LINE + "\n"
  );
  
  // File name line
  const fileLabel = filename ? `File: ${ANSI.bold}${filename}${ANSI.reset}` : '';
  const gutterSpaces = ' '.repeat(gutterWidth);
  process.stdout.write(
    ANSI.dim + gutterSpaces + "│ " + ANSI.reset + fileLabel + CLEAR_LINE + "\n"
  );
  
  // Separator
  process.stdout.write(
    ANSI.dim + leftDashes + "┼" + rightDashes + ANSI.reset + CLEAR_LINE + "\n"
  );
  
  // Categorize lines
  const keptLines = [];
  const addedLines = [];
  const removedLines = [];
  
  for (const [key, movement] of Object.entries(lineMovements)) {
    if (movement.type === 'keep' || movement.type === 'modify') {
      keptLines.push({
        fromY: movement.fromIdx,
        toY: movement.toIdx,
        contentOld: linesA[movement.fromIdx], // Old content for phase 1
        contentNew: linesB[movement.toIdx],   // New content for phase 2
        type: movement.type,
        newIdx: movement.toIdx,
      });
    } else if (movement.type === 'add') {
      addedLines.push({
        toY: movement.toIdx,
        content: linesB[movement.toIdx],
        type: 'add',
        newIdx: movement.toIdx,
      });
    } else if (movement.type === 'remove') {
      removedLines.push({
        fromY: movement.fromIdx,
        content: movement.line,
        type: 'remove',
      });
    }
  }
  
  // Build positions based on phase
  const rowContent = new Map();
  
  if (phase === 1) {
    // Phase 1: Move kept lines, fade out removed lines, show blank space for new lines
    // For modified lines, show the OLD content with removed parts fading out
    for (const line of keptLines) {
      const movement = line.toY - line.fromY;
      const currentY = Math.round(line.fromY + movement * easedMoveProgress);
      
      if (!rowContent.has(currentY)) {
        rowContent.set(currentY, []);
      }
      // Use old content for modified lines, new content for kept lines
      const content = line.type === 'modify' ? line.contentOld : line.contentNew;
      // For modified lines, pass the fade progress so removed parts can fade out
      const modifyFadeOut = line.type === 'modify' ? (1 - easedMoveProgress) : 1;
      rowContent.get(currentY).push({
        content: content,
        fadeProgress: 1,
        fadeOutProgress: modifyFadeOut, // New: for fading out removed parts
        lineType: line.type === 'modify' ? null : toStep.lineTypes?.[line.newIdx], // Don't show gutter sign yet for modified
        type: line.type,
        newIdx: line.newIdx,
      });
    }
    
    // Removed lines fade out
    for (const line of removedLines) {
      const fade = 1 - easedMoveProgress;
      if (fade > 0 && !rowContent.has(line.fromY)) {
        rowContent.set(line.fromY, [{
          content: line.content,
          fadeProgress: fade,
          lineType: 'remove',
          type: 'remove',
        }]);
      }
    }
    
    // Added line positions are blank during phase 1
    for (const line of addedLines) {
      if (!rowContent.has(line.toY)) {
        rowContent.set(line.toY, [{
          content: '',
          fadeProgress: 0,
          lineType: 'add',
          type: 'placeholder',
          newIdx: line.newIdx,
        }]);
      }
    }
  } else {
    // Phase 2: All lines at final positions, added/modified lines fade in
    for (const line of keptLines) {
      if (!rowContent.has(line.toY)) {
        rowContent.set(line.toY, []);
      }
      // Modified lines should animate their inline changes during phase 2
      const isModified = line.type === 'modify';
      rowContent.get(line.toY).push({
        content: line.contentNew,
        fadeProgress: isModified ? easedFadeProgress : 1,
        lineType: toStep.lineTypes?.[line.newIdx],
        type: line.type,
        newIdx: line.newIdx,
      });
    }
    
    for (const line of addedLines) {
      if (!rowContent.has(line.toY)) {
        rowContent.set(line.toY, []);
      }
      rowContent.get(line.toY).push({
        content: line.content,
        fadeProgress: easedFadeProgress,
        lineType: 'add',
        type: 'add',
        newIdx: line.newIdx,
      });
    }
  }
  
  // Render each row
  for (let i = 0; i < renderHeight; i++) {
    const positionsAtRow = rowContent.get(i) || [];
    
    let bestPos = positionsAtRow[0] || null;
    for (const pos of positionsAtRow) {
      if (pos.type === 'keep' || pos.type === 'modify') {
        bestPos = pos;
        break;
      }
    }
    
    let displayLineNum = ' '.repeat(lineNumberWidth);
    let content = '';
    let gutterSign = ' ';
    let fadeProgressVal = 1;
    
    if (bestPos && bestPos.type !== 'placeholder') {
      const targetLineNum = bestPos.newIdx !== undefined ? bestPos.newIdx + 1 : i + 1;
      displayLineNum = String(targetLineNum).padStart(lineNumberWidth, ' ');
      content = bestPos.content || '';
      fadeProgressVal = bestPos.fadeProgress;
      
      // Use cumulative line types for git signs with fade progress
      // This shows the diff from initial state to final state, not intermediate states
      const cumulativeLineType = displayLineTypes[bestPos.newIdx];
      gutterSign = getGutterSign(cumulativeLineType, gutterFadeProgress);
      
      // Use inline diff highlighting for modified lines if available
      let highlighted;
      const inlineDiff = toStep.inlineDiffs?.[bestPos.newIdx];
      if (inlineDiff && bestPos.type === 'modify') {
        // Check if we're in phase 1 (fading out removed parts) or phase 2 (fading in added parts)
        if (bestPos.fadeOutProgress !== undefined && bestPos.fadeOutProgress < 1) {
          // Phase 1: Show OLD content with removed parts fading out
          // Also animate sliding of existing code to make room for new code
          const slideProgress = 1 - bestPos.fadeOutProgress;
          highlighted = highlightWithInlineDiffRemoval(inlineDiff, lang, bestPos.fadeOutProgress, slideProgress);
        } else if (bestPos.lineType === 'modify') {
          // Phase 2: Show NEW content with added parts fading in
          highlighted = highlightWithInlineDiff(inlineDiff, lang, fadeProgressVal);
        } else {
          highlighted = highlightLine(content, lang, fadeProgressVal);
        }
      } else {
        highlighted = highlightLine(content, lang, fadeProgressVal);
      }
      
      process.stdout.write(
        ANSI.dim + displayLineNum + " " + ANSI.reset + gutterSign + ANSI.dim + " │ " + ANSI.reset + highlighted + CLEAR_LINE + "\n"
      );
    } else {
      process.stdout.write(
        ANSI.dim + displayLineNum + " " + ANSI.reset + " " + ANSI.dim + " │ " + ANSI.reset + CLEAR_LINE + "\n"
      );
    }
  }
  
  // Footer separator
  process.stdout.write(
    ANSI.dim + leftDashes + "┴" + rightDashes + ANSI.reset + CLEAR_LINE + "\n"
  );
  
  // Status line
  process.stdout.write(
    "\n" + ANSI.dim + `Step ${stepIndex + 1}/${totalSteps}: ${toStep.description}` + ANSI.reset + CLEAR_LINE + "\n"
  );
  process.stdout.write(
    ANSI.dim + "← → navigate, space to play, q to quit" + ANSI.reset + CLEAR_LINE + "\n"
  );
}

// Create presentation steps from config
// Each config step becomes a "major" step, with animated micro-steps between them
function createPresentationSteps(config) {
  const presentationSteps = [];
  
  for (let i = 0; i < config.steps.length; i++) {
    const configStep = config.steps[i];
    
    if (i === 0) {
      // First step - just show the initial state
      presentationSteps.push({
        lines: configStep.content.split('\n'),
        description: configStep.label,
        changedLine: -1,
        changeType: null,
        configStepIndex: i,
      });
    } else {
      // Compute animated transition from previous step
      const prevContent = config.steps[i - 1].content;
      const currContent = configStep.content;
      const microSteps = computeSteps(prevContent, currContent);
      
      // Skip the first micro-step (it's the previous state) and add the rest
      for (let j = 1; j < microSteps.length; j++) {
        const isLastMicroStep = j === microSteps.length - 1;
        presentationSteps.push({
          ...microSteps[j],
          // Only show the config label on the final micro-step
          description: isLastMicroStep ? configStep.label : microSteps[j].description,
          configStepIndex: i,
        });
      }
    }
  }
  
  return presentationSteps;
}

// Main interactive loop
async function main() {
  // Get config path from CLI
  const configPath = getConfigPath();
  const { config, configDir } = parseConfigFile(configPath);
  
  // Resolve theme path if it's a relative path
  let theme = config.theme || DEFAULT_THEME_PATH;
  if (config.theme && (theme.includes('/') || theme.includes('\\') || theme.endsWith('.json'))) {
    theme = path.resolve(configDir, theme);
  }
  
  // Initialize syntax highlighter with theme BEFORE loading languages
  await initHighlighter(theme);
  
  // Now load the full config with language detection
  const fullConfig = await loadConfig(configPath);
  
  // Create presentation steps from config
  const steps = createPresentationSteps(fullConfig);
  let currentStep = 0;
  let isAnimating = false;

  // Setup terminal
  process.stdout.write(ANSI.clear);
  process.stdout.write(ANSI.hide);
  
  // Enable raw mode for keypress detection
  readline.emitKeypressEvents(process.stdin);
  if (process.stdin.isTTY) {
    process.stdin.setRawMode(true);
  }

  // Config object for rendering
  const renderConfig = {
    lang: fullConfig.lang,
    filename: fullConfig.filename,
    animationDuration: fullConfig.animationDuration,
    maxLineCount: fullConfig.maxLineCount,
  };

  // Initial render (step 0 has no git signs since there's no previous step)
  render(steps[currentStep], currentStep, steps.length, 1, null, renderConfig, null, 1);

  // Handle keypresses
  process.stdin.on('keypress', async (_str, key) => {
    if (isAnimating) return;
    
    if (key.name === 'q' || (key.ctrl && key.name === 'c')) {
      cleanup();
      process.exit(0);
    }
    
    if (key.name === 'right' && currentStep < steps.length - 1) {
      isAnimating = true;
      const fromStepIndex = currentStep;
      const prevStep = steps[currentStep];
      const prevLineTypes = steps[currentStep].lineTypes || {};
      currentStep++;
      await animateTransition(prevStep, steps[currentStep], fromStepIndex, currentStep, steps.length, renderConfig, 'forward', prevLineTypes);
      isAnimating = false;
    }
    
    if (key.name === 'left' && currentStep > 0) {
      isAnimating = true;
      const fromStepIndex = currentStep;
      const prevStep = steps[currentStep];
      const prevLineTypes = steps[currentStep].lineTypes || {};
      currentStep--;
      await animateTransition(prevStep, steps[currentStep], fromStepIndex, currentStep, steps.length, renderConfig, 'backward', prevLineTypes);
      isAnimating = false;
    }
    
    // Space: auto-play from current step to end
    if (key.name === 'space' && currentStep < steps.length - 1) {
      isAnimating = true;
      while (currentStep < steps.length - 1) {
        const fromStepIndex = currentStep;
        const prevStep = steps[currentStep];
        const prevLineTypes = steps[currentStep].lineTypes || {};
        currentStep++;
        await animateTransition(prevStep, steps[currentStep], fromStepIndex, currentStep, steps.length, renderConfig, 'forward', prevLineTypes);
        await sleep(fullConfig.autoplayInterval);
      }
      isAnimating = false;
    }
  });

  process.stdin.resume();
}

function cleanup() {
  process.stdout.write(ANSI.show + ANSI.reset);
  process.stdout.write("\n");
  if (process.stdin.isTTY) {
    process.stdin.setRawMode(false);
  }
}

process.on('exit', cleanup);
process.on('SIGINT', () => {
  cleanup();
  process.exit(0);
});

// Parse config file and return raw config + configDir
function parseConfigFile(configPath) {
  const absoluteConfigPath = path.resolve(configPath);
  
  if (!fs.existsSync(absoluteConfigPath)) {
    throw new Error(`Config file not found: ${absoluteConfigPath}`);
  }
  
  const configDir = path.dirname(absoluteConfigPath);
  const configContent = fs.readFileSync(absoluteConfigPath, 'utf-8');
  
  let config;
  try {
    config = JSON.parse(configContent);
  } catch (e) {
    throw new Error(`Invalid JSON in config file: ${e.message}`);
  }
  
  // Validate required fields
  if (!config.steps || !Array.isArray(config.steps)) {
    throw new Error('Config must have a "steps" array');
  }
  
  if (config.steps.length < 2) {
    throw new Error('Config must have at least 2 steps');
  }
  
  return { config, configDir };
}

// Load and validate config (call after highlighter is initialized)
async function loadConfig(configPath) {
  const { config, configDir } = parseConfigFile(configPath);
  
  // Detect language from first step's file extension
  const firstStepFile = config.steps[0].file;
  const detectedLang = await prepareHighlighting(firstStepFile);
  
  // Load each step's file content
  const loadedSteps = config.steps.map((step, index) => {
    if (!step.file) {
      throw new Error(`Step ${index + 1} is missing required "file" field`);
    }
    
    const filePath = path.resolve(configDir, step.file);
    
    if (!fs.existsSync(filePath)) {
      throw new Error(`Step ${index + 1} file not found: ${filePath}`);
    }
    
    const content = fs.readFileSync(filePath, 'utf-8').trimEnd();
    const filename = path.basename(step.file);
    const label = step.label || filename;
    
    return {
      content,
      label,
      filename,
    };
  });
  
  // Find the maximum line count across all steps
  const maxLineCount = Math.max(...loadedSteps.map(step => step.content.split('\n').length));
  
  // Resolve theme path if it's a relative path
  let theme = config.theme || DEFAULT_THEME_PATH;
  if (config.theme && (theme.includes('/') || theme.includes('\\') || theme.endsWith('.json'))) {
    theme = path.resolve(configDir, theme);
  }
  
  return {
    title: config.title || null,
    filename: config.filename || null,
    theme,
    lang: detectedLang,
    steps: loadedSteps,
    maxLineCount,
    autoplayInterval: config.autoplayInterval ?? 1000,
    animationDuration: config.animationDuration ?? 1000,
  };
}

// Get config path from CLI args or default
function getConfigPath() {
  const args = process.argv.slice(2);
  return args[0] || './termorph.json';
}

main().catch((err) => {
  cleanup();
  console.error(err);
  process.exit(1);
});
