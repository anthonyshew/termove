/**
 * Configuration loading and validation.
 * File system operations are injectable for testing.
 * 
 * SECURITY: This module validates file paths to prevent path traversal attacks.
 * Config files can only reference files within the config directory.
 */

import fs from 'fs';
import path from 'path';

/**
 * Default file system implementation using Node.js fs module.
 */
export const defaultFS = {
  readFileSync: (filePath, encoding) => fs.readFileSync(filePath, encoding),
  existsSync: (filePath) => fs.existsSync(filePath),
  statSync: (filePath) => fs.statSync(filePath),
};

/**
 * Check if a resolved path is safely within a base directory.
 * Prevents path traversal attacks.
 * @param {string} resolvedPath - Fully resolved path to check
 * @param {string} baseDir - Base directory that should contain the path
 * @returns {boolean} True if path is safely within baseDir
 */
export function isPathSafe(resolvedPath, baseDir) {
  const normalizedPath = path.normalize(resolvedPath);
  const normalizedBase = path.normalize(path.resolve(baseDir));
  
  // Path must start with base directory
  return normalizedPath.startsWith(normalizedBase + path.sep) || normalizedPath === normalizedBase;
}

/**
 * Parse a config file and return raw config + directory.
 * @param {string} configPath - Path to the config file
 * @param {Object} fileSystem - File system implementation (injectable)
 * @returns {{config: Object, configDir: string}}
 */
export function parseConfigFile(configPath, fileSystem = defaultFS) {
  const absoluteConfigPath = path.resolve(configPath);
  
  if (!fileSystem.existsSync(absoluteConfigPath)) {
    throw new Error(`Config file not found: ${absoluteConfigPath}`);
  }
  
  const configDir = path.dirname(absoluteConfigPath);
  const configContent = fileSystem.readFileSync(absoluteConfigPath, 'utf-8');
  
  let config;
  try {
    config = JSON.parse(configContent);
  } catch (e) {
    throw new Error(`Invalid JSON in config file: ${e.message}`);
  }
  
  if (!config.steps || !Array.isArray(config.steps)) {
    throw new Error('Config must have a "steps" array');
  }
  
  if (config.steps.length < 2) {
    throw new Error('Config must have at least 2 steps');
  }
  
  return { config, configDir };
}

/**
 * Load step content from files.
 * 
 * SECURITY: File paths are validated to prevent directory traversal.
 * Paths must resolve to within the config directory.
 * 
 * @param {Array} steps - Array of step configurations with file paths
 * @param {string} configDir - Base directory for resolving relative paths
 * @param {Object} fileSystem - File system implementation (injectable)
 * @returns {Array} Steps with loaded content
 */
export function loadStepFiles(steps, configDir, fileSystem = defaultFS) {
  const resolvedConfigDir = path.resolve(configDir);
  
  return steps.map((step, index) => {
    if (!step.file) {
      throw new Error(`Step ${index + 1} is missing required "file" field`);
    }
    
    const filePath = path.resolve(configDir, step.file);
    
    // Security: Validate path is within config directory (prevents path traversal)
    if (!isPathSafe(filePath, resolvedConfigDir)) {
      throw new Error(`Step ${index + 1} file path must be within config directory: ${step.file}`);
    }
    
    if (!fileSystem.existsSync(filePath)) {
      throw new Error(`Step ${index + 1} file not found: ${filePath}`);
    }
    
    const content = fileSystem.readFileSync(filePath, 'utf-8').trimEnd();
    const filename = path.basename(step.file);
    const label = step.label || filename;
    
    return {
      content,
      label,
      filename,
    };
  });
}

/**
 * Validate a parsed config object.
 * @param {Object} config - The config object to validate
 * @throws {Error} If validation fails
 */
export function validateConfig(config) {
  if (!config || typeof config !== 'object') {
    throw new Error('Config must be an object');
  }
  
  if (!config.steps || !Array.isArray(config.steps)) {
    throw new Error('Config must have a "steps" array');
  }
  
  if (config.steps.length < 2) {
    throw new Error('Config must have at least 2 steps');
  }
  
  for (let i = 0; i < config.steps.length; i++) {
    const step = config.steps[i];
    if (!step.file) {
      throw new Error(`Step ${i + 1} is missing required "file" field`);
    }
  }
  
  return true;
}

/**
 * Get CLI arguments and resolve config path.
 * If a directory is passed, looks for termove.json inside it.
 * @param {Array} argv - Process arguments (injectable for testing)
 * @param {Object} fileSystem - File system implementation (injectable)
 * @returns {string} Config path
 */
export function getConfigPath(argv = process.argv, fileSystem = defaultFS) {
  const args = argv.slice(2);
  let configPath = args[0] || './termove.json';
  
  // If path is a directory, look for termove.json inside it
  const resolved = path.resolve(configPath);
  if (fileSystem.existsSync(resolved)) {
    try {
      // Use injected filesystem's statSync (fixes P2 DI bypass issue)
      const stat = fileSystem.statSync(resolved);
      if (stat.isDirectory()) {
        configPath = path.join(configPath, 'termove.json');
      }
    } catch (e) {
      // statSync can fail if path doesn't exist (ENOENT) - expected behavior
      // Let parseConfigFile handle the error with better messaging
      if (e.code !== 'ENOENT') {
        throw e;
      }
    }
  }
  
  return configPath;
}
