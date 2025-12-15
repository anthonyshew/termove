const readline = require('readline');

const ANSI = {
  clear: "\x1b[2J",
  home: "\x1b[H",
  hide: "\x1b[?25l",
  show: "\x1b[?25h",
  reset: "\x1b[0m",
  // Colors for syntax highlighting
  keyword: "\x1b[38;5;198m", // pink
  string: "\x1b[38;5;114m", // green
  function: "\x1b[38;5;81m", // blue
  variable: "\x1b[38;5;252m", // light gray
  comment: "\x1b[38;5;102m", // dark gray
  number: "\x1b[38;5;209m", // orange
  dim: "\x1b[2m",
};

// Apply fade to any color by adjusting its brightness
// Uses ANSI 24-bit color to blend the original color with darkness
function applyFade(colorCode, brightness) {
  if (brightness >= 0.95) return colorCode;
  if (brightness <= 0.05) return '\x1b[38;5;232m'; // Nearly black
  
  // Extract RGB from 256-color code and apply brightness
  const colorMap = {
    198: [255, 0, 135],   // pink (keyword)
    114: [135, 215, 95],  // green (string)
    81: [95, 175, 255],   // blue (function)
    252: [208, 208, 208], // light gray (variable)
    102: [135, 135, 135], // dark gray (comment)
    209: [255, 175, 95],  // orange (number)
  };
  
  // Parse the color code to get the color number
  const match = colorCode.match(/38;5;(\d+)/);
  if (!match) {
    // Fallback to grayscale fade for unknown colors
    const level = Math.floor(232 + brightness * 23);
    return `\x1b[38;5;${level}m`;
  }
  
  const colorNum = parseInt(match[1]);
  const rgb = colorMap[colorNum] || [208, 208, 208]; // default to light gray
  
  // Apply brightness
  const r = Math.floor(rgb[0] * brightness);
  const g = Math.floor(rgb[1] * brightness);
  const b = Math.floor(rgb[2] * brightness);
  
  return `\x1b[38;2;${r};${g};${b}m`;
}

// Grayscale fade for non-highlighted text
function fadeGray(brightness) {
  if (brightness >= 0.95) return '';
  const level = Math.floor(brightness * 255);
  return `\x1b[38;2;${level};${level};${level}m`;
}

// Simple syntax highlighter - tokenize first, then colorize to avoid regex conflicts
// Optional fade parameter (0-1) dims the colors
function highlight(code, fade = 1) {
  const tokens = [];
  let remaining = code;
  
  while (remaining.length > 0) {
    let match;
    
    // Comments
    if ((match = remaining.match(/^(\/\/.*)/))) {
      tokens.push({ type: 'comment', value: match[1] });
      remaining = remaining.slice(match[1].length);
    }
    // Strings
    else if ((match = remaining.match(/^(".*?"|'.*?'|`.*?`)/))) {
      tokens.push({ type: 'string', value: match[1] });
      remaining = remaining.slice(match[1].length);
    }
    // Keywords
    else if ((match = remaining.match(/^(const|let|var|function|return|if|else|for|while|async|await|import|from|export)\b/))) {
      tokens.push({ type: 'keyword', value: match[1] });
      remaining = remaining.slice(match[1].length);
    }
    // Numbers
    else if ((match = remaining.match(/^(\d+)/))) {
      tokens.push({ type: 'number', value: match[1] });
      remaining = remaining.slice(match[1].length);
    }
    // Function calls
    else if ((match = remaining.match(/^([a-zA-Z_]\w*)\s*\(/))) {
      tokens.push({ type: 'function', value: match[1] });
      remaining = remaining.slice(match[1].length);
    }
    // Other characters
    else {
      tokens.push({ type: 'other', value: remaining[0] });
      remaining = remaining.slice(1);
    }
  }
  
  return tokens.map(t => {
    const color = (ansiCode) => applyFade(ansiCode, fade);
    const gray = fadeGray(fade);
    
    switch (t.type) {
      case 'comment': return color(ANSI.comment) + t.value + ANSI.reset;
      case 'string': return color(ANSI.string) + t.value + ANSI.reset;
      case 'keyword': return color(ANSI.keyword) + t.value + ANSI.reset;
      case 'number': return color(ANSI.number) + t.value + ANSI.reset;
      case 'function': return color(ANSI.function) + t.value + ANSI.reset + (gray || '') + '(' + ANSI.reset;
      default: return (gray || '') + t.value + (gray ? ANSI.reset : '');
    }
  }).join('');
}

// Compute diff between two snippets and return steps
function computeSteps(snippetA, snippetB) {
  const linesA = snippetA.split('\n');
  const linesB = snippetB.split('\n');
  
  // Use a simple LCS-based diff to find additions and removals
  const steps = [];
  
  // Step 0: initial state
  steps.push({
    lines: [...linesA],
    description: 'Initial state',
    changedLine: -1,
    changeType: null,
  });
  
  // Find differences line by line
  let currentLines = [...linesA];
  
  // Track which lines in B we've matched
  const matchedB = new Set();
  
  // First pass: find lines that changed or were removed
  for (let i = 0; i < linesA.length; i++) {
    const lineA = linesA[i];
    
    // Check if this exact line exists in B at the same position
    if (linesB[i] === lineA) {
      matchedB.add(i);
      continue;
    }
    
    // Check if line exists elsewhere in B (moved)
    const foundInB = linesB.findIndex((lb, idx) => lb === lineA && !matchedB.has(idx));
    
    if (foundInB === -1) {
      // Line was removed or modified
      // Check if there's a similar line at same position in B
      if (i < linesB.length) {
        // Line was modified
        currentLines[i] = linesB[i];
        matchedB.add(i);
        steps.push({
          lines: [...currentLines],
          description: `Modified line ${i + 1}`,
          changedLine: i,
          changeType: 'modify',
          fadingIn: true,
        });
      } else {
        // Line was removed
        currentLines.splice(i, 1);
        steps.push({
          lines: [...currentLines],
          description: `Removed line ${i + 1}`,
          changedLine: i,
          changeType: 'remove',
          fadingOut: true,
        });
      }
    } else {
      matchedB.add(foundInB);
    }
  }
  
  // Second pass: find lines that were added
  for (let i = 0; i < linesB.length; i++) {
    if (!matchedB.has(i)) {
      // This line in B is new
      currentLines.splice(i, 0, linesB[i]);
      steps.push({
        lines: [...currentLines],
        description: `Added line ${i + 1}`,
        changedLine: i,
        changeType: 'add',
        fadingIn: true,
      });
      matchedB.add(i);
    }
  }
  
  // Ensure final state matches snippetB
  if (currentLines.join('\n') !== snippetB) {
    steps.push({
      lines: linesB,
      description: 'Final state',
      changedLine: -1,
      changeType: null,
    });
  }
  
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

// Render the current state
function render(step, stepIndex, totalSteps, animationProgress = 1, prevStep = null) {
  const { lines, description, changedLine, changeType, fadingIn } = step;
  
  process.stdout.write(ANSI.home);
  process.stdout.write(
    "\n  " +
      ANSI.dim +
      "┌─ Code Morph ─────────────────────┐" +
      ANSI.reset +
      CLEAR_LINE +
      "\n",
  );

  // Calculate max lines - use global max to ensure we always clear old content
  const currentMaxLines = Math.max(lines.length, prevStep?.lines?.length || 0, 5);
  maxRenderedLines = Math.max(maxRenderedLines, currentMaxLines);
  
  for (let i = 0; i < maxRenderedLines; i++) {
    const line = lines[i] || '';
    const prevLine = prevStep?.lines?.[i];
    
    let fade = 1;
    let displayLine = line;
    
    // Apply fading animation to changed line
    if (animationProgress < 1 && i === changedLine) {
      if (changeType === 'add' || (changeType === 'modify' && fadingIn)) {
        // Fade in
        fade = easeInOutCubic(animationProgress);
      } else if (changeType === 'remove') {
        // Fade out - show previous line fading
        fade = easeInOutCubic(1 - animationProgress);
        displayLine = prevLine || '';
      }
    } else if (animationProgress < 1 && changeType === 'remove' && prevStep && i >= changedLine) {
      // Shift lines up during removal
      const shiftProgress = easeInOutCubic(animationProgress);
      if (i === changedLine && shiftProgress < 0.5) {
        displayLine = prevStep.lines[i] || '';
        fade = 1 - (shiftProgress * 2);
      }
    }
    
    const highlighted = highlight(displayLine, fade);
    // Clear the rest of the line after content to remove old text
    process.stdout.write(
      "  " + ANSI.dim + "│ " + ANSI.reset + highlighted + CLEAR_LINE + "\n",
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
      "← → to navigate, q to quit" +
      ANSI.reset +
      CLEAR_LINE +
      "\n",
  );
}

// Animate transition between steps
async function animateTransition(fromStep, toStep, stepIndex, totalSteps) {
  const duration = 300; // ms
  const fps = 60;
  const startTime = Date.now();
  
  while (true) {
    const elapsed = Date.now() - startTime;
    const progress = Math.min(elapsed / duration, 1);
    
    render(toStep, stepIndex, totalSteps, progress, fromStep);
    
    if (progress >= 1) break;
    await sleep(1000 / fps);
  }
}

// Main interactive loop
async function main() {
  // Define the code snippets
  const snippetA = `const greet = (name) => {
  return "Hello, " + name
}`;

  const snippetB = `const greet = (name) => {
  const message = "Hello, " + name
  console.log(message)
  return message
}`;

  // Compute the steps
  const steps = computeSteps(snippetA, snippetB);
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
  render(steps[currentStep], currentStep, steps.length);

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
      await animateTransition(prevStep, steps[currentStep], currentStep, steps.length);
      isAnimating = false;
    }
    
    if (key.name === 'left' && currentStep > 0) {
      isAnimating = true;
      const prevStep = steps[currentStep];
      currentStep--;
      await animateTransition(prevStep, steps[currentStep], currentStep, steps.length);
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

main().catch((err) => {
  cleanup();
  console.error(err);
  process.exit(1);
});
