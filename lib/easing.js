/**
 * Easing functions for animations.
 * All functions in this module are pure.
 */

/**
 * Cubic ease-in-out function for smooth animation.
 * @param {number} t - Progress value between 0 and 1
 * @returns {number} Eased progress value between 0 and 1
 */
export function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}
