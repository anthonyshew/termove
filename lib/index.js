/**
 * Barrel exports for lib modules.
 * Provides a single entry point for importing lib utilities.
 */

// ANSI utilities
export {
  ANSI,
  hexToAnsi,
  clearHexToAnsiCache,
  getGutterSign,
  getDeletionMarker,
  computeGutterSignForLine,
} from './ansi.js';

// Configuration utilities
export {
  defaultFS,
  isPathSafe,
  parseConfigFile,
  loadStepFiles,
  validateConfig,
  getConfigPath,
} from './config.js';

// Easing functions
export { easeInOutCubic } from './easing.js';

// Frame building
export {
  defaultAnimationOptions,
  buildFrame,
  buildAnimatedFrame,
} from './frame.js';

// Token manipulation
export {
  groupTokensByLine,
  buildTokenPositions,
  renderTokens,
  renderTokensWithFade,
  computeTokenTransition,
  computeVirtualFromPositions,
  computeVirtualToPositions,
} from './tokens.js';
