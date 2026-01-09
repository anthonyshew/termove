/**
 * Integration tests using real example files.
 * These tests use the actual shiki highlighter and magic-move
 * to test real-world transitions.
 */

import { describe, expect, test, beforeAll } from 'bun:test';
import { buildFrame, buildAnimatedFrame } from '../lib/frame.js';
import { computeTokenTransition, groupTokensByLine, buildTokenPositions } from '../lib/tokens.js';
import { easeInOutCubic } from '../lib/easing.js';
import { 
  Highlighter, 
  detectLanguage,
} from '../highlighter.js';
import fs from 'fs';
import path from 'path';

/**
 * Strip ANSI escape codes from a string for readable snapshots.
 */
function stripAnsi(str) {
  // eslint-disable-next-line no-control-regex
  return str.replace(/\x1b\[[0-9;]*m/g, '').replace(/\x1b\[\?25[lh]/g, '').replace(/\x1b\[2J/g, '').replace(/\x1b\[H/g, '').replace(/\x1b\[K/g, '');
}

/**
 * Extract fade levels from ANSI output for visualization.
 */
function extractFadeLevels(str) {
  const lines = str.split('\n');
  const result = [];
  
  for (const line of lines) {
    let fadeIndicators = '';
    let currentFade = 1;
    let i = 0;
    
    while (i < line.length) {
      if (line[i] === '\x1b' && line[i + 1] === '[') {
        let j = i + 2;
        while (j < line.length && line[j] !== 'm') j++;
        
        const code = line.slice(i + 2, j);
        
        if (code.startsWith('38;2;')) {
          const parts = code.split(';');
          if (parts.length >= 5) {
            const r = parseInt(parts[2]);
            const g = parseInt(parts[3]);
            const b = parseInt(parts[4]);
            const maxChannel = Math.max(r, g, b);
            currentFade = maxChannel / 255;
          }
        } else if (code === '0') {
          currentFade = 1;
        }
        
        i = j + 1;
        continue;
      }
      
      if (line[i] !== ' ' && line[i] !== '\t') {
        if (currentFade >= 0.9) {
          fadeIndicators += '█';
        } else if (currentFade >= 0.5) {
          fadeIndicators += '▓';
        } else if (currentFade >= 0.25) {
          fadeIndicators += '▒';
        } else if (currentFade > 0) {
          fadeIndicators += '░';
        } else {
          fadeIndicators += ' ';
        }
      } else {
        fadeIndicators += line[i];
      }
      
      i++;
    }
    
    result.push(fadeIndicators);
  }
  
  return result;
}

/**
 * Create a detailed snapshot for animation testing.
 */
function createDetailedSnapshot(frame, metadata = {}) {
  const stripped = stripAnsi(frame);
  const fadeLevels = extractFadeLevels(frame);
  
  let snapshot = '';
  
  if (Object.keys(metadata).length > 0) {
    snapshot += '=== Metadata ===\n';
    for (const [key, value] of Object.entries(metadata)) {
      snapshot += `${key}: ${value}\n`;
    }
    snapshot += '\n';
  }
  
  snapshot += '=== Visual Output ===\n';
  snapshot += stripped;
  
  // Find content lines for fade visualization
  const lines = stripped.split('\n');
  const contentStart = lines.findIndex(l => l.includes('│') && /\d/.test(l));
  const contentEnd = lines.findIndex((l, i) => i > contentStart && l.includes('┴'));
  
  if (contentStart >= 0 && contentEnd > contentStart) {
    snapshot += '\n=== Fade Levels (█=100% ▓=50-90% ▒=25-50% ░=0-25%) ===\n';
    for (let i = contentStart; i < contentEnd; i++) {
      if (fadeLevels[i]) {
        snapshot += fadeLevels[i] + '\n';
      }
    }
  }
  
  return snapshot;
}

/**
 * Format token states for debugging.
 */
function formatTokenStates(states, maxTokens = 30) {
  let output = '\n=== Token States (showing first ' + maxTokens + ') ===\n';
  output += 'Content          | Type  | Line (from→cur→to) | X (from→cur→to)    | Fade\n';
  output += '-----------------|-------|--------------------|--------------------|----- \n';
  
  const displayStates = states.slice(0, maxTokens);
  
  for (const s of displayStates) {
    const content = (s.content || '').replace(/\n/g, '\\n').padEnd(16).slice(0, 16);
    const type = (s.type || '?').padEnd(5);
    const lineInfo = `${s.fromLine ?? '-'}→${s.currentLine?.toFixed(1) ?? '-'}→${s.toLine ?? '-'}`.padEnd(18);
    const xInfo = `${s.fromX ?? '-'}→${s.currentX?.toFixed(1) ?? '-'}→${s.toX ?? '-'}`.padEnd(18);
    const fade = `${s.fade}%`;
    
    output += `${content} | ${type} | ${lineInfo} | ${xInfo} | ${fade}\n`;
  }
  
  if (states.length > maxTokens) {
    output += `... and ${states.length - maxTokens} more tokens\n`;
  }
  
  return output;
}

/**
 * Compute animation state for real tokens.
 */
function computeAnimationState(toStep, progress) {
  const easedProgress = easeInOutCubic(progress);
  const { enterTokens = new Set(), leaveTokens = new Set(), currLineTokens = [], prevLineTokens = [] } = toStep;
  
  const fromPositions = prevLineTokens ? buildTokenPositions(prevLineTokens) : new Map();
  const toPositions = buildTokenPositions(currLineTokens);
  
  const tokenStates = [];
  
  // Current tokens (staying + entering)
  for (const token of (toStep.tokens || [])) {
    if (token.content === '\n') continue;
    
    const toPos = toPositions.get(token.key);
    const fromPos = fromPositions.get(token.key);
    const isEntering = enterTokens.has(token.key);
    
    let currentLine, currentX, fade;
    
    if (isEntering) {
      currentLine = toPos?.line ?? 0;
      currentX = toPos?.x ?? 0;
      fade = easedProgress;
    } else if (fromPos && toPos) {
      currentLine = fromPos.line + (toPos.line - fromPos.line) * easedProgress;
      currentX = fromPos.x + (toPos.x - fromPos.x) * easedProgress;
      fade = 1;
    } else {
      currentLine = toPos?.line ?? 0;
      currentX = toPos?.x ?? 0;
      fade = 1;
    }
    
    tokenStates.push({
      content: token.content,
      type: isEntering ? 'enter' : 'stay',
      fromLine: fromPos?.line,
      toLine: toPos?.line,
      currentLine,
      fromX: fromPos?.x,
      toX: toPos?.x,
      currentX,
      fade: Math.round(fade * 100),
    });
  }
  
  // Leaving tokens
  for (const token of (toStep.prevTokens || [])) {
    if (token.content === '\n') continue;
    if (!leaveTokens.has(token.key)) continue;
    
    const fromPos = fromPositions.get(token.key);
    
    tokenStates.push({
      content: token.content,
      type: 'leave',
      fromLine: fromPos?.line,
      toLine: null,
      currentLine: fromPos?.line,
      fromX: fromPos?.x,
      toX: null,
      currentX: fromPos?.x,
      fade: Math.round((1 - easedProgress) * 100),
    });
  }
  
  return tokenStates;
}

// Test suite for examples/js
describe('examples/js - REST API Endpoint', () => {
  let highlighter;
  let steps = [];
  const exampleDir = path.join(process.cwd(), 'examples/js');
  
  beforeAll(async () => {
    // Initialize highlighter
    highlighter = new Highlighter();
    const themePath = path.join(process.cwd(), 'themes/vercel.json');
    await highlighter.init(themePath);
    
    // Load example config
    const configPath = path.join(exampleDir, 'termove.json');
    const config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
    
    // Detect language and load it
    const firstFile = path.join(exampleDir, config.steps[0].file);
    const lang = detectLanguage(firstFile);
    await highlighter.ensureLanguage(lang);
    
    // Create machine
    highlighter.createMachine(lang);
    
    // Load and tokenize all steps
    for (const stepConfig of config.steps) {
      const filePath = path.join(exampleDir, stepConfig.file);
      const content = fs.readFileSync(filePath, 'utf-8').trimEnd();
      const { current, previous } = highlighter.commitCode(content);
      
      steps.push({
        content,
        label: stepConfig.label,
        current,
        previous,
      });
    }
  });

  // Test each transition in the example
  describe('Step 1→2: Basic to Async', () => {
    const progressPoints = [0, 0.5, 1];
    
    for (const progress of progressPoints) {
      test(`progress ${progress * 100}%`, () => {
        const fromStep = steps[0];
        const toStepData = steps[1];
        
        const transition = computeTokenTransition(
          fromStep.current,
          toStepData.current
        );
        
        const toStep = {
          tokens: toStepData.current.tokens,
          prevTokens: fromStep.current.tokens,
          currLineTokens: groupTokensByLine(toStepData.current.tokens),
          prevLineTokens: groupTokensByLine(fromStep.current.tokens),
          description: toStepData.label,
          ...transition,
        };
        
        const maxLines = Math.max(
          fromStep.content.split('\n').length,
          toStepData.content.split('\n').length
        );
        
        const frame = buildAnimatedFrame({}, toStep, 1, 5, progress, { filename: 'src/routes/users.js' }, 0, maxLines);
        const tokenStates = computeAnimationState(toStep, progress);
        
        let snapshot = createDetailedSnapshot(frame, {
          transition: 'Step 1→2: Basic to Async',
          progress: `${progress * 100}%`,
          easedProgress: `${(easeInOutCubic(progress) * 100).toFixed(1)}%`,
          enteringTokens: transition.enterTokens.size,
          leavingTokens: transition.leaveTokens.size,
        });
        snapshot += formatTokenStates(tokenStates);
        
        expect(snapshot).toMatchSnapshot();
      });
    }
  });

  describe('Step 2→3: Async to Error Handling', () => {
    const progressPoints = [0, 0.5, 1];
    
    for (const progress of progressPoints) {
      test(`progress ${progress * 100}%`, () => {
        const fromStep = steps[1];
        const toStepData = steps[2];
        
        const transition = computeTokenTransition(
          fromStep.current,
          toStepData.current
        );
        
        const toStep = {
          tokens: toStepData.current.tokens,
          prevTokens: fromStep.current.tokens,
          currLineTokens: groupTokensByLine(toStepData.current.tokens),
          prevLineTokens: groupTokensByLine(fromStep.current.tokens),
          description: toStepData.label,
          ...transition,
        };
        
        const maxLines = Math.max(
          fromStep.content.split('\n').length,
          toStepData.content.split('\n').length
        );
        
        const frame = buildAnimatedFrame({}, toStep, 2, 5, progress, { filename: 'src/routes/users.js' }, 0, maxLines);
        const tokenStates = computeAnimationState(toStep, progress);
        
        let snapshot = createDetailedSnapshot(frame, {
          transition: 'Step 2→3: Async to Error Handling',
          progress: `${progress * 100}%`,
          easedProgress: `${(easeInOutCubic(progress) * 100).toFixed(1)}%`,
          enteringTokens: transition.enterTokens.size,
          leavingTokens: transition.leaveTokens.size,
        });
        snapshot += formatTokenStates(tokenStates);
        
        expect(snapshot).toMatchSnapshot();
      });
    }
  });

  describe('Step 3→4: Error Handling to Validation', () => {
    const progressPoints = [0, 0.5, 1];
    
    for (const progress of progressPoints) {
      test(`progress ${progress * 100}%`, () => {
        const fromStep = steps[2];
        const toStepData = steps[3];
        
        const transition = computeTokenTransition(
          fromStep.current,
          toStepData.current
        );
        
        const toStep = {
          tokens: toStepData.current.tokens,
          prevTokens: fromStep.current.tokens,
          currLineTokens: groupTokensByLine(toStepData.current.tokens),
          prevLineTokens: groupTokensByLine(fromStep.current.tokens),
          description: toStepData.label,
          ...transition,
        };
        
        const maxLines = Math.max(
          fromStep.content.split('\n').length,
          toStepData.content.split('\n').length
        );
        
        const frame = buildAnimatedFrame({}, toStep, 3, 5, progress, { filename: 'src/routes/users.js' }, 0, maxLines);
        const tokenStates = computeAnimationState(toStep, progress);
        
        let snapshot = createDetailedSnapshot(frame, {
          transition: 'Step 3→4: Error Handling to Validation',
          progress: `${progress * 100}%`,
          easedProgress: `${(easeInOutCubic(progress) * 100).toFixed(1)}%`,
          enteringTokens: transition.enterTokens.size,
          leavingTokens: transition.leaveTokens.size,
        });
        snapshot += formatTokenStates(tokenStates);
        
        expect(snapshot).toMatchSnapshot();
      });
    }
  });

  describe('Step 4→5: Validation to Middleware', () => {
    const progressPoints = [0, 0.5, 1];
    
    for (const progress of progressPoints) {
      test(`progress ${progress * 100}%`, () => {
        const fromStep = steps[3];
        const toStepData = steps[4];
        
        const transition = computeTokenTransition(
          fromStep.current,
          toStepData.current
        );
        
        const toStep = {
          tokens: toStepData.current.tokens,
          prevTokens: fromStep.current.tokens,
          currLineTokens: groupTokensByLine(toStepData.current.tokens),
          prevLineTokens: groupTokensByLine(fromStep.current.tokens),
          description: toStepData.label,
          ...transition,
        };
        
        const maxLines = Math.max(
          fromStep.content.split('\n').length,
          toStepData.content.split('\n').length
        );
        
        const frame = buildAnimatedFrame({}, toStep, 4, 5, progress, { filename: 'src/routes/users.js' }, 0, maxLines);
        const tokenStates = computeAnimationState(toStep, progress);
        
        let snapshot = createDetailedSnapshot(frame, {
          transition: 'Step 4→5: Validation to Middleware',
          progress: `${progress * 100}%`,
          easedProgress: `${(easeInOutCubic(progress) * 100).toFixed(1)}%`,
          enteringTokens: transition.enterTokens.size,
          leavingTokens: transition.leaveTokens.size,
        });
        snapshot += formatTokenStates(tokenStates);
        
        expect(snapshot).toMatchSnapshot();
      });
    }
  });

  // Static frame tests for each step
  describe('Static frames', () => {
    test('Step 1: Basic synchronous endpoint', () => {
      const stepData = steps[0];
      
      const step = {
        tokens: stepData.current.tokens,
        currLineTokens: groupTokensByLine(stepData.current.tokens),
        lineTypes: {},
        deletionsAfter: {},
        enterTokens: new Set(),
        description: stepData.label,
      };
      
      const frame = buildFrame(step, 0, 5, 1, null, { filename: 'src/routes/users.js' }, 1, 5);
      const snapshot = createDetailedSnapshot(frame, { step: '1/5', label: stepData.label });
      
      expect(snapshot).toMatchSnapshot();
    });

    test('Step 5: Final with middleware', () => {
      const stepData = steps[4];
      
      const step = {
        tokens: stepData.current.tokens,
        currLineTokens: groupTokensByLine(stepData.current.tokens),
        lineTypes: {},
        deletionsAfter: {},
        enterTokens: new Set(),
        description: stepData.label,
      };
      
      const maxLines = stepData.content.split('\n').length;
      const frame = buildFrame(step, 4, 5, 1, null, { filename: 'src/routes/users.js' }, 1, maxLines);
      const snapshot = createDetailedSnapshot(frame, { step: '5/5', label: stepData.label });
      
      expect(snapshot).toMatchSnapshot();
    });
  });
});
