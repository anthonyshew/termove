#!/usr/bin/env bun
import readline from 'readline';
import path from 'path';
import { fileURLToPath } from 'url';

// Import from refactored modules
import { ANSI } from './lib/ansi.js';
import { groupTokensByLine, computeTokenTransition, buildTokenPositions, computeVirtualFromPositions, computeVirtualToPositions } from './lib/tokens.js';
import { parseConfigFile, loadStepFiles, getConfigPath, defaultFS, isPathSafe } from './lib/config.js';
import { buildFrame, buildAnimatedFrame, defaultAnimationOptions } from './lib/frame.js';
import { easeInOutCubic } from './lib/easing.js';
import {
  initHighlighter,
  prepareHighlighting,
  createMachine,
  resetMachine,
  commitCode,
} from './highlighter.js';

// Default Vercel theme path
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_THEME_PATH = path.join(__dirname, 'themes', 'vercel.json');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Track max lines rendered for consistent height
let maxRenderedLines = 0;

/**
 * Render a frame to the terminal.
 * @param {Object} step - Step data
 * @param {number} stepIndex - Current step index
 * @param {number} totalSteps - Total steps
 * @param {number} animationProgress - Animation progress
 * @param {Object|null} prevStep - Previous step
 * @param {Object} config - Render config
 * @param {number} gutterFadeProgress - Gutter fade progress
 * @param {Function} writer - Output function (injectable for testing)
 */
function render(step, stepIndex, totalSteps, animationProgress = 1, prevStep = null, config = {}, gutterFadeProgress = 1, writer = process.stdout.write.bind(process.stdout)) {
  const lineTokens = step.currLineTokens || groupTokensByLine(step.tokens || []);
  const renderHeight = config.maxLineCount || Math.max(maxRenderedLines, lineTokens.length, 5);
  maxRenderedLines = Math.max(maxRenderedLines, renderHeight);
  
  const frame = buildFrame(step, stepIndex, totalSteps, animationProgress, prevStep, config, gutterFadeProgress, maxRenderedLines);
  writer(frame);
}

/**
 * Render an animated transition frame.
 */
function renderTokenAnimation(fromStep, toStep, stepIndex, totalSteps, progress, config = {}, gutterFadeProgress = 1, writer = process.stdout.write.bind(process.stdout)) {
  const { currLineTokens = [], prevLineTokens = [] } = toStep;
  const fromLineCount = prevLineTokens?.length || 0;
  const toLineCount = currLineTokens?.length || 0;
  const renderHeight = config.maxLineCount || Math.max(fromLineCount, toLineCount, maxRenderedLines, 5);
  maxRenderedLines = Math.max(maxRenderedLines, renderHeight);
  
  const frame = buildAnimatedFrame(fromStep, toStep, stepIndex, totalSteps, progress, config, gutterFadeProgress, maxRenderedLines);
  writer(frame);
}

// Store keypress handler reference for cleanup (prevents memory leak)
let keypressHandler = null;

/**
 * Animate transition between steps.
 * 
 * Implements shiki-magic-move timing model where all animations run concurrently
 * with different delays:
 * - Leave tokens: start at 10% (delayLeave: 0.1)
 * - Move tokens: start at 30% (delayMove: 0.3)
 * - Enter tokens: start at 70% (delayEnter: 0.7)
 * 
 * This creates a choreographed effect where leaving tokens start fading first,
 * then tokens begin moving, and finally new tokens fade in.
 */
async function animateTransition(fromStep, toStep, fromStepIndex, toStepIndex, totalSteps, config = {}, direction = 'forward') {
  const duration = config.animationDuration ?? defaultAnimationOptions.duration;
  const fps = 60;
  
  // Animation timing options from centralized defaults
  const animationConfig = {
    ...config,
    delayMove: config.delayMove ?? defaultAnimationOptions.delayMove,
    delayLeave: config.delayLeave ?? defaultAnimationOptions.delayLeave,
    delayEnter: config.delayEnter ?? defaultAnimationOptions.delayEnter,
  };
  
  // For backward transitions, compute fresh transition
  let transitionStep = toStep;
  if (direction === 'backward' && fromStep.keyedTokens && toStep.keyedTokens) {
    transitionStep = computeTokenTransition(fromStep.keyedTokens, toStep.keyedTokens);
    transitionStep.description = toStep.description;
    transitionStep.keyedTokens = toStep.keyedTokens;
  }
  
  // Pre-compute position maps once (P0 performance fix - was recomputed per frame)
  const { currLineTokens = [], prevLineTokens = [], enterTokens = new Set(), leaveTokens = new Set() } = transitionStep;
  const fromPositions = prevLineTokens ? buildTokenPositions(prevLineTokens) : new Map();
  const toPositions = buildTokenPositions(currLineTokens);
  const virtualFromPositions = computeVirtualFromPositions(currLineTokens, prevLineTokens || [], toPositions, fromPositions, enterTokens);
  const virtualToPositions = computeVirtualToPositions(prevLineTokens || [], currLineTokens, toPositions, fromPositions, leaveTokens);
  
  // Add pre-computed maps to config for frame builder
  const animationConfigWithMaps = {
    ...animationConfig,
    precomputedPositions: { fromPositions, toPositions, virtualFromPositions, virtualToPositions },
  };
  
  // Single animation loop with all phases running concurrently
  // Wrapped in try-catch for error boundary
  const startTime = Date.now();
  try {
    while (true) {
      const elapsed = Date.now() - startTime;
      const progress = Math.min(elapsed / duration, 1);
      
      // Render animated frame with current progress
      // The frame builder handles the per-phase timing internally
      renderTokenAnimation(fromStep, transitionStep, toStepIndex, totalSteps, progress, animationConfigWithMaps, 1);
      
      if (progress >= 1) break;
      await sleep(1000 / fps);
    }
  } catch (err) {
    // Error boundary: ensure we render final state even if animation fails
    console.error('Animation error:', err.message);
    render(toStep, toStepIndex, totalSteps, 1, null, config, 1);
  }
}

/**
 * Create presentation steps from config using shiki-magic-move.
 */
function createPresentationSteps(config) {
  const presentationSteps = [];
  
  // Create machine for the detected language
  const machine = createMachine(config.lang);
  
  if (!machine) {
    // Fallback for unsupported languages
    for (let i = 0; i < config.steps.length; i++) {
      presentationSteps.push({
        lines: config.steps[i].content.split('\n'),
        tokens: [],
        description: config.steps[i].label,
        lineTypes: {},
        deletionsAfter: {},
        enterTokens: new Set(),
        leaveTokens: new Set(),
        moveTokens: new Map(),
        currLineTokens: [],
        prevLineTokens: [],
      });
    }
    return presentationSteps;
  }
  
  // Reset machine state
  resetMachine();
  
  // First pass: commit all steps to get tokens
  const commitResults = [];
  for (let i = 0; i < config.steps.length; i++) {
    const configStep = config.steps[i];
    const content = configStep.content;
    const { current, previous } = commitCode(content);
    commitResults.push({ current, previous, content, label: configStep.label });
  }
  
  // Second pass: build presentation steps
  for (let i = 0; i < commitResults.length; i++) {
    const { current, content, label } = commitResults[i];
    const { previous } = commitResults[i];
    
    const transition = computeTokenTransition(
      i === 0 ? null : previous,
      current
    );
    
    presentationSteps.push({
      lines: content.split('\n'),
      tokens: current.tokens,
      keyedTokens: current,
      prevKeyedTokens: previous,
      description: label,
      configStepIndex: i,
      ...transition,
    });
  }
  
  return presentationSteps;
}

/**
 * Load and validate config.
 * Note: This only detects the language, it doesn't load it into Shiki.
 * Call prepareHighlighting after initHighlighter to load the language.
 */
async function loadConfig(configPath, fileSystem = defaultFS) {
  const { config, configDir } = parseConfigFile(configPath, fileSystem);
  
  // Import detectLanguage for language detection without loading
  const { detectLanguage } = await import('./highlighter.js');
  
  // Detect language from first step's file extension (don't load yet)
  const firstStepFile = config.steps[0].file;
  const detectedLang = detectLanguage(firstStepFile);
  
  // Load step files (includes path traversal protection)
  const loadedSteps = loadStepFiles(config.steps, configDir, fileSystem);
  
  const maxLineCount = Math.max(...loadedSteps.map(step => step.content.split('\n').length));
  
  // Resolve theme path with security validation
  let theme = config.theme || DEFAULT_THEME_PATH;
  if (config.theme && (theme.includes('/') || theme.includes('\\') || theme.endsWith('.json'))) {
    const resolvedTheme = path.resolve(configDir, theme);
    
    // Security: Validate theme path is within config directory or themes folder
    const themesDir = path.join(__dirname, 'themes');
    if (!isPathSafe(resolvedTheme, configDir) && !isPathSafe(resolvedTheme, themesDir)) {
      throw new Error(`Theme path must be within config directory or themes folder: ${config.theme}`);
    }
    
    theme = resolvedTheme;
  }
  
  // Validate numeric config fields
  const animationDuration = validateNumericOption(config.animationDuration, 50, 5000, 500);
  const autoplayInterval = validateNumericOption(config.autoplayInterval, 100, 60000, 1000);
  const delayMove = validateNumericOption(config.delayMove, 0, 1, 0.3);
  const delayLeave = validateNumericOption(config.delayLeave, 0, 1, 0.1);
  const delayEnter = validateNumericOption(config.delayEnter, 0, 1, 0.7);
  const delayContainer = validateNumericOption(config.delayContainer, 0, 1, 0.4);
  const stagger = validateNumericOption(config.stagger, 0, 100, 0);
  
  return {
    title: config.title || null,
    filename: config.filename || null,
    theme,
    lang: detectedLang,
    steps: loadedSteps,
    maxLineCount,
    autoplayInterval,
    animationDuration,
    delayMove,
    delayLeave,
    delayEnter,
    delayContainer,
    stagger,
    easing: config.easing || 'ease',
  };
}

/**
 * Validate a numeric config option is within bounds.
 */
function validateNumericOption(value, min, max, defaultValue) {
  if (value === undefined || value === null) return defaultValue;
  const num = Number(value);
  if (isNaN(num) || num < min || num > max) return defaultValue;
  return num;
}

// Main interactive loop
async function main() {
  // Handle --help flag
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    console.log(`
termove - Animated code presentation in the terminal

Usage: termove [config-path]

Arguments:
  config-path    Path to termove.json (default: ./termove.json)
                 If a directory is passed, looks for termove.json inside it

Controls:
  Left/Right     Navigate between steps
  Space          Auto-play from current step
  q / Ctrl+C     Quit

Config format:
  {
    "filename": "example.js",      // Display filename in header
    "theme": "./theme.json",       // Custom theme (optional)
    "animationDuration": 500,      // Transition duration in ms
    "autoplayInterval": 1000,      // Delay between auto-play steps
    "delayMove": 0.3,              // When move animations start (0-1)
    "delayLeave": 0.1,             // When leave animations start (0-1)
    "delayEnter": 0.7,             // When enter animations start (0-1)
    "delayContainer": 0.4,         // When container resize starts (0-1)
    "stagger": 0,                  // Stagger between token animations (ms)
    "easing": "ease",              // CSS easing function
    "steps": [
      { "file": "step1.js", "label": "Step 1" },
      { "file": "step2.js", "label": "Step 2" }
    ]
  }
`);
    process.exit(0);
  }

  const configPath = getConfigPath();
  
  // Load full config with language detection (single config parse)
  const fullConfig = await loadConfig(configPath);
  
  // Initialize highlighter with resolved theme
  await initHighlighter(fullConfig.theme);
  
  // Now load the detected language into Shiki
  await prepareHighlighting(fullConfig.steps[0].filename);
  
  // Create presentation steps using magic move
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
  
  const renderConfig = {
    lang: fullConfig.lang,
    filename: fullConfig.filename,
    animationDuration: fullConfig.animationDuration,
    maxLineCount: fullConfig.maxLineCount,
    // Animation timing options (matching shiki-magic-move)
    delayMove: fullConfig.delayMove,
    delayLeave: fullConfig.delayLeave,
    delayEnter: fullConfig.delayEnter,
    delayContainer: fullConfig.delayContainer,
    stagger: fullConfig.stagger,
    easing: fullConfig.easing,
  };
  
  // Initial render
  render(steps[currentStep], currentStep, steps.length, 1, null, renderConfig, currentStep === 0 ? 0 : 1);
  
  // Handle keypresses - store reference for cleanup (P0 memory leak fix)
  keypressHandler = async (_str, key) => {
    if (isAnimating) return;
    
    if (key.name === 'q' || (key.ctrl && key.name === 'c')) {
      cleanup();
      process.exit(0);
    }
    
    if (key.name === 'right' && currentStep < steps.length - 1) {
      isAnimating = true;
      const fromStepIndex = currentStep;
      const prevStep = steps[currentStep];
      currentStep++;
      await animateTransition(prevStep, steps[currentStep], fromStepIndex, currentStep, steps.length, renderConfig, 'forward');
      isAnimating = false;
    }
    
    if (key.name === 'left' && currentStep > 0) {
      isAnimating = true;
      const fromStepIndex = currentStep;
      const prevStep = steps[currentStep];
      currentStep--;
      await animateTransition(prevStep, steps[currentStep], fromStepIndex, currentStep, steps.length, renderConfig, 'backward');
      isAnimating = false;
    }
    
    // Space: auto-play from current step to end
    if (key.name === 'space' && currentStep < steps.length - 1) {
      isAnimating = true;
      while (currentStep < steps.length - 1) {
        const fromStepIndex = currentStep;
        const prevStep = steps[currentStep];
        currentStep++;
        await animateTransition(prevStep, steps[currentStep], fromStepIndex, currentStep, steps.length, renderConfig, 'forward');
        await sleep(fullConfig.autoplayInterval);
      }
      isAnimating = false;
    }
  };
  
  process.stdin.on('keypress', keypressHandler);
  process.stdin.resume();
}

function cleanup() {
  // Remove keypress listener to prevent memory leak
  if (keypressHandler) {
    process.stdin.off('keypress', keypressHandler);
    keypressHandler = null;
  }
  
  process.stdout.write(ANSI.show + ANSI.reset);
  process.stdout.write("\n");
  if (process.stdin.isTTY) {
    process.stdin.setRawMode(false);
  }
  
  // Reset max rendered lines for clean state
  maxRenderedLines = 0;
}

process.on('exit', cleanup);
process.on('SIGINT', () => {
  cleanup();
  process.exit(0);
});
process.on('SIGTERM', () => {
  cleanup();
  process.exit(0);
});
process.on('uncaughtException', (err) => {
  cleanup();
  console.error('Uncaught exception:', err);
  process.exit(1);
});
process.on('unhandledRejection', (reason) => {
  cleanup();
  console.error('Unhandled rejection:', reason);
  process.exit(1);
});

// Only run main when executed directly, not when imported
// Check if this file is the main entry point
const isMainModule = import.meta.url === `file://${process.argv[1]}` || 
                     process.argv[1]?.endsWith('bin.js');

if (isMainModule) {
  main().catch((err) => {
    cleanup();
    console.error(err);
    process.exit(1);
  });
}

// Export for testing
export {
  render,
  renderTokenAnimation,
  animateTransition,
  createPresentationSteps,
  loadConfig,
  cleanup,
};
