import readline from 'readline';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  initHighlighter,
  highlightLine,
  highlightWithInlineDiff,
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
  // Git-style gutter signs
  gutterAdd: "\x1b[38;5;114m", // green for +
  gutterRemove: "\x1b[38;5;203m", // red for -
  gutterModify: "\x1b[38;5;221m", // yellow for ~
};



// Compute LCS (Longest Common Subsequence) for line-level diffing
function computeLCS(a, b) {
  const m = a.length;
  const n = b.length;
  const dp = Array(m + 1).fill(null).map(() => Array(n + 1).fill(0));
  
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (a[i - 1] === b[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
      }
    }
  }
  
  // Backtrack to find the LCS
  const lcs = [];
  let i = m, j = n;
  while (i > 0 && j > 0) {
    if (a[i - 1] === b[j - 1]) {
      lcs.unshift({ aIndex: i - 1, bIndex: j - 1, value: a[i - 1] });
      i--;
      j--;
    } else if (dp[i - 1][j] > dp[i][j - 1]) {
      i--;
    } else {
      j--;
    }
  }
  
  return lcs;
}

// Compute character-level diff between two strings
// Returns segments: { type: 'same'|'add'|'remove', text: string }
function computeInlineDiff(lineA, lineB) {
  if (lineA === lineB) {
    return { segments: [{ type: 'same', text: lineA }], hasChanges: false };
  }
  
  const charsA = lineA.split('');
  const charsB = lineB.split('');
  const lcs = computeLCS(charsA, charsB);
  
  const segments = [];
  let aIdx = 0, bIdx = 0, lcsIdx = 0;
  
  while (aIdx < charsA.length || bIdx < charsB.length) {
    if (lcsIdx < lcs.length) {
      const { aIndex, bIndex } = lcs[lcsIdx];
      
      // Characters removed from A (before the LCS match)
      if (aIdx < aIndex) {
        let removed = '';
        while (aIdx < aIndex) {
          removed += charsA[aIdx++];
        }
        segments.push({ type: 'remove', text: removed });
      }
      
      // Characters added in B (before the LCS match)
      if (bIdx < bIndex) {
        let added = '';
        while (bIdx < bIndex) {
          added += charsB[bIdx++];
        }
        segments.push({ type: 'add', text: added });
      }
      
      // The matching character
      segments.push({ type: 'same', text: charsA[aIdx] });
      aIdx++;
      bIdx++;
      lcsIdx++;
    } else {
      // Remaining characters after LCS
      if (aIdx < charsA.length) {
        let removed = '';
        while (aIdx < charsA.length) {
          removed += charsA[aIdx++];
        }
        segments.push({ type: 'remove', text: removed });
      }
      if (bIdx < charsB.length) {
        let added = '';
        while (bIdx < charsB.length) {
          added += charsB[bIdx++];
        }
        segments.push({ type: 'add', text: added });
      }
    }
  }
  
  // Merge consecutive segments of the same type
  const merged = [];
  for (const seg of segments) {
    if (merged.length > 0 && merged[merged.length - 1].type === seg.type) {
      merged[merged.length - 1].text += seg.text;
    } else {
      merged.push({ ...seg });
    }
  }
  
  return { segments: merged, hasChanges: true };
}

// Compute diff operations between two snippets
function computeDiffOps(linesA, linesB) {
  const lcs = computeLCS(linesA, linesB);
  const ops = [];
  
  let aIdx = 0, bIdx = 0, lcsIdx = 0;
  
  while (aIdx < linesA.length || bIdx < linesB.length) {
    if (lcsIdx < lcs.length) {
      const { aIndex, bIndex } = lcs[lcsIdx];
      
      // Lines removed from A
      while (aIdx < aIndex) {
        ops.push({ type: 'remove', lineIndex: aIdx, line: linesA[aIdx] });
        aIdx++;
      }
      
      // Lines added in B
      while (bIdx < bIndex) {
        ops.push({ type: 'add', lineIndex: bIdx, line: linesB[bIdx], insertAt: aIdx });
        bIdx++;
      }
      
      // Matching line - keep it
      ops.push({ type: 'keep', aIndex, bIndex, line: linesA[aIdx] });
      aIdx++;
      bIdx++;
      lcsIdx++;
    } else {
      // Remaining lines after LCS
      while (aIdx < linesA.length) {
        ops.push({ type: 'remove', lineIndex: aIdx, line: linesA[aIdx] });
        aIdx++;
      }
      while (bIdx < linesB.length) {
        ops.push({ type: 'add', lineIndex: bIdx, line: linesB[bIdx], insertAt: aIdx });
        bIdx++;
      }
    }
  }
  
  return ops;
}

// Group operations into blocks (contiguous additions/removals)
function groupOpsIntoBlocks(ops) {
  const blocks = [];
  let currentBlock = null;
  
  for (const op of ops) {
    if (op.type === 'keep') {
      if (currentBlock) {
        blocks.push(currentBlock);
        currentBlock = null;
      }
      continue;
    }
    
    if (!currentBlock) {
      currentBlock = { type: op.type, ops: [op] };
    } else if (currentBlock.type === op.type) {
      currentBlock.ops.push(op);
    } else {
      // Different type - check if we should combine remove+add into modify
      blocks.push(currentBlock);
      currentBlock = { type: op.type, ops: [op] };
    }
  }
  
  if (currentBlock) {
    blocks.push(currentBlock);
  }
  
  // Detect modify blocks: adjacent remove and add blocks of similar size
  const mergedBlocks = [];
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    const nextBlock = blocks[i + 1];
    
    if (block.type === 'remove' && nextBlock?.type === 'add') {
      // Check if they're at similar positions and similar sizes
      const removeCount = block.ops.length;
      const addCount = nextBlock.ops.length;
      
      if (Math.abs(removeCount - addCount) <= Math.max(removeCount, addCount) * 0.5) {
        // Treat as a modify block
        mergedBlocks.push({
          type: 'modify',
          removeOps: block.ops,
          addOps: nextBlock.ops,
        });
        i++; // Skip next block
        continue;
      }
    }
    
    mergedBlocks.push(block);
  }
  
  return mergedBlocks;
}

// Compute diff between two snippets and return a single transition step
// with all the information needed for beautiful animation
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
  
  const ops = computeDiffOps(linesA, linesB);
  
  // Build a comprehensive diff that maps old lines to new lines
  // This allows us to show inline diffs for modified lines and identify added/removed lines
  const lineMapping = []; // Array of { oldIdx, newIdx, type: 'keep'|'modify'|'add'|'remove', inlineDiff? }
  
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
  // Based on LCS length relative to the longer line
  function lineSimilarity(a, b) {
    if (a === b) return 1;
    if (!a || !b) return 0;
    const lcs = computeLCS(a.split(''), b.split(''));
    return lcs.length / Math.max(a.length, b.length);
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
          // Pair as modification
          usedAdds.add(bestAdd);
          finalMapping.push({
            oldIdx: rem.oldIdx,
            newIdx: adds[bestAdd].newIdx,
            type: 'modify',
            inlineDiff: computeInlineDiff(rem.line, adds[bestAdd].line),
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
  // changedLines: indices in the NEW array that are different
  // lineTypes: maps line index -> 'add' | 'modify' | 'keep'
  // inlineDiffs: sparse array mapping new line index -> inline diff
  const changedLines = [];
  const lineTypes = {}; // Map of newIdx -> 'add' | 'modify' | 'keep'
  const inlineDiffs = {}; // Map of newIdx -> inlineDiff
  
  for (const mapping of finalMapping) {
    if (mapping.type === 'add') {
      changedLines.push(mapping.newIdx);
      lineTypes[mapping.newIdx] = 'add';
    } else if (mapping.type === 'modify') {
      changedLines.push(mapping.newIdx);
      lineTypes[mapping.newIdx] = 'modify';
      if (mapping.inlineDiff && mapping.inlineDiff.hasChanges) {
        inlineDiffs[mapping.newIdx] = mapping.inlineDiff;
      }
    } else if (mapping.type === 'keep') {
      lineTypes[mapping.newIdx] = 'keep';
    }
    // 'remove' lines aren't in new array, so we don't track them in lineTypes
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
    description: 'Final state',
    changedLines,
    changeType,
    fadingIn: changeType === 'add' || changeType === 'modify',
    lineTypes,
    inlineDiffs: Object.keys(inlineDiffs).length > 0 ? inlineDiffs : null,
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
function getGutterSign(lineType, animationProgress = 1) {
  if (animationProgress < 1) {
    // During animation, fade the gutter sign
    const opacity = easeInOutCubic(animationProgress);
    if (opacity < 0.1) return ' ';
  }
  
  switch (lineType) {
    case 'add':
      return ANSI.gutterAdd + '+' + ANSI.reset;
    case 'modify':
      return ANSI.gutterModify + '~' + ANSI.reset;
    default:
      return ' ';
  }
}

// Render the current state
function render(step, stepIndex, totalSteps, animationProgress = 1, prevStep = null, title = null, lang = 'text') {
  const { lines, description, lineTypes, inlineDiffs } = step;
  // Support both old (changedLine) and new (changedLines) format
  const changedLines = step.changedLines || (step.changedLine >= 0 ? [step.changedLine] : []);
  const changedLinesSet = new Set(changedLines);
  
  const displayTitle = title || 'Code Morph';
  const headerText = `┌─ ${displayTitle} ─`;
  const headerPadding = Math.max(0, 36 - headerText.length);
  const header = headerText + '─'.repeat(headerPadding) + '┐';
  
  process.stdout.write(ANSI.home);
  process.stdout.write(
    "\n  " +
      ANSI.dim +
      header +
      ANSI.reset +
      CLEAR_LINE +
      "\n",
  );

  // Calculate max lines - use global max to ensure we always clear old content
  const currentMaxLines = Math.max(lines.length, prevStep?.lines?.length || 0, 5);
  maxRenderedLines = Math.max(maxRenderedLines, currentMaxLines);
  
  for (let i = 0; i < maxRenderedLines; i++) {
    const line = lines[i] || '';
    const isChangedLine = changedLinesSet.has(i);
    const lineType = lineTypes ? lineTypes[i] : null;
    
    // Get gutter sign based on line type
    const gutterSign = getGutterSign(lineType, isChangedLine ? animationProgress : 1);
    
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
    
    // Clear the rest of the line after content to remove old text
    process.stdout.write(
      "  " + ANSI.dim + "│" + ANSI.reset + gutterSign + ANSI.dim + "│" + ANSI.reset + highlighted + CLEAR_LINE + "\n",
    );
  }

  process.stdout.write(
    "  " +
      ANSI.dim +
      "└──────────────────────────────────┘" +
      ANSI.reset +
      CLEAR_LINE +
      "\n",
  );
  
  // Status line - clear rest of line to remove old text
  process.stdout.write(
    "\n  " +
      ANSI.dim +
      `Step ${stepIndex + 1}/${totalSteps}: ${description}` +
      ANSI.reset +
      CLEAR_LINE +
      "\n",
  );
  process.stdout.write(
    "  " +
      ANSI.dim +
      "← → navigate, space to play, q to quit" +
      ANSI.reset +
      CLEAR_LINE +
      "\n",
  );
}

// Animate transition between steps
async function animateTransition(fromStep, toStep, stepIndex, totalSteps, title = null, lang = 'text') {
  const duration = 300; // ms
  const fps = 60;
  const startTime = Date.now();
  
  while (true) {
    const elapsed = Date.now() - startTime;
    const progress = Math.min(elapsed / duration, 1);
    
    render(toStep, stepIndex, totalSteps, progress, fromStep, title, lang);
    
    if (progress >= 1) break;
    await sleep(1000 / fps);
  }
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
  // Get config path and parse JSON first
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

  // Initial render
  render(steps[currentStep], currentStep, steps.length, 1, null, fullConfig.title, fullConfig.lang);

  // Handle keypresses
  process.stdin.on('keypress', async (_str, key) => {
    if (isAnimating) return;
    
    if (key.name === 'q' || (key.ctrl && key.name === 'c')) {
      cleanup();
      process.exit(0);
    }
    
    if (key.name === 'right' && currentStep < steps.length - 1) {
      isAnimating = true;
      const prevStep = steps[currentStep];
      currentStep++;
      await animateTransition(prevStep, steps[currentStep], currentStep, steps.length, fullConfig.title, fullConfig.lang);
      isAnimating = false;
    }
    
    if (key.name === 'left' && currentStep > 0) {
      isAnimating = true;
      const prevStep = steps[currentStep];
      currentStep--;
      await animateTransition(prevStep, steps[currentStep], currentStep, steps.length, fullConfig.title, fullConfig.lang);
      isAnimating = false;
    }
    
    // Space: auto-play from current step to end
    if (key.name === 'space' && currentStep < steps.length - 1) {
      isAnimating = true;
      while (currentStep < steps.length - 1) {
        const prevStep = steps[currentStep];
        currentStep++;
        await animateTransition(prevStep, steps[currentStep], currentStep, steps.length, fullConfig.title, fullConfig.lang);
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
  
  // Resolve theme path if it's a relative path
  let theme = config.theme || DEFAULT_THEME_PATH;
  if (config.theme && (theme.includes('/') || theme.includes('\\') || theme.endsWith('.json'))) {
    theme = path.resolve(configDir, theme);
  }
  
  return {
    title: config.title || null,
    theme,
    lang: detectedLang,
    steps: loadedSteps,
    autoplayInterval: config.autoplayInterval ?? 500,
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
