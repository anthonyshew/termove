import { describe, expect, test } from 'bun:test';
import {
  parseConfigFile,
  loadStepFiles,
  validateConfig,
  getConfigPath,
  isPathSafe,
} from '../lib/config.js';

// Mock file system for testing
function createMockFS(files) {
  return {
    existsSync: (path) => path in files,
    readFileSync: (path, encoding) => {
      if (!(path in files)) {
        throw new Error(`ENOENT: no such file or directory '${path}'`);
      }
      return files[path];
    },
    statSync: (path) => {
      if (!(path in files)) {
        const err = new Error(`ENOENT: no such file or directory '${path}'`);
        err.code = 'ENOENT';
        throw err;
      }
      return {
        isDirectory: () => files[path] === '<DIR>',
      };
    },
  };
}

describe('parseConfigFile', () => {
  test('parses valid config file', () => {
    const mockFS = createMockFS({
      '/project/termove.json': JSON.stringify({
        steps: [
          { file: 'step1.js', label: 'Step 1' },
          { file: 'step2.js', label: 'Step 2' },
        ],
      }),
    });
    
    const { config, configDir } = parseConfigFile('/project/termove.json', mockFS);
    
    expect(config.steps).toHaveLength(2);
    expect(config.steps[0].file).toBe('step1.js');
    expect(configDir).toBe('/project');
  });

  test('throws for non-existent file', () => {
    const mockFS = createMockFS({});
    
    expect(() => parseConfigFile('/missing.json', mockFS)).toThrow('Config file not found');
  });

  test('throws for invalid JSON', () => {
    const mockFS = createMockFS({
      '/bad.json': 'not valid json {{{',
    });
    
    expect(() => parseConfigFile('/bad.json', mockFS)).toThrow('Invalid JSON');
  });

  test('throws for missing steps array', () => {
    const mockFS = createMockFS({
      '/config.json': JSON.stringify({ title: 'Test' }),
    });
    
    expect(() => parseConfigFile('/config.json', mockFS)).toThrow('must have a "steps" array');
  });

  test('throws for less than 2 steps', () => {
    const mockFS = createMockFS({
      '/config.json': JSON.stringify({
        steps: [{ file: 'only.js' }],
      }),
    });
    
    expect(() => parseConfigFile('/config.json', mockFS)).toThrow('at least 2 steps');
  });

  test('preserves optional config fields', () => {
    const mockFS = createMockFS({
      '/config.json': JSON.stringify({
        title: 'My Presentation',
        filename: 'example.js',
        theme: 'dracula',
        autoplayInterval: 2000,
        animationDuration: 500,
        steps: [
          { file: 'a.js' },
          { file: 'b.js' },
        ],
      }),
    });
    
    const { config } = parseConfigFile('/config.json', mockFS);
    
    expect(config.title).toBe('My Presentation');
    expect(config.filename).toBe('example.js');
    expect(config.theme).toBe('dracula');
    expect(config.autoplayInterval).toBe(2000);
    expect(config.animationDuration).toBe(500);
  });
});

describe('loadStepFiles', () => {
  test('loads content from step files', () => {
    const mockFS = createMockFS({
      '/project/steps/01.js': 'const x = 1;',
      '/project/steps/02.js': 'const x = 2;',
    });
    
    const steps = [
      { file: 'steps/01.js', label: 'First' },
      { file: 'steps/02.js', label: 'Second' },
    ];
    
    const result = loadStepFiles(steps, '/project', mockFS);
    
    expect(result).toHaveLength(2);
    expect(result[0].content).toBe('const x = 1;');
    expect(result[0].label).toBe('First');
    expect(result[0].filename).toBe('01.js');
    expect(result[1].content).toBe('const x = 2;');
  });

  test('uses filename as label when label not provided', () => {
    const mockFS = createMockFS({
      '/project/code.js': 'x',
      '/project/code2.js': 'y',
    });
    
    const steps = [
      { file: 'code.js' },
      { file: 'code2.js' },
    ];
    
    const result = loadStepFiles(steps, '/project', mockFS);
    
    expect(result[0].label).toBe('code.js');
  });

  test('trims trailing whitespace from content', () => {
    const mockFS = createMockFS({
      '/project/a.js': 'code\n\n  \n',
      '/project/b.js': 'more',
    });
    
    const result = loadStepFiles(
      [{ file: 'a.js' }, { file: 'b.js' }],
      '/project',
      mockFS
    );
    
    expect(result[0].content).toBe('code');
  });

  test('throws for missing file field', () => {
    const mockFS = createMockFS({});
    
    expect(() => loadStepFiles([{ label: 'No file' }, { file: 'x.js' }], '/project', mockFS))
      .toThrow('Step 1 is missing required "file" field');
  });

  test('throws for non-existent step file', () => {
    const mockFS = createMockFS({
      '/project/exists.js': 'code',
    });
    
    expect(() => loadStepFiles(
      [{ file: 'exists.js' }, { file: 'missing.js' }],
      '/project',
      mockFS
    )).toThrow('Step 2 file not found');
  });
});

describe('validateConfig', () => {
  test('returns true for valid config', () => {
    const config = {
      steps: [
        { file: 'a.js' },
        { file: 'b.js' },
      ],
    };
    
    expect(validateConfig(config)).toBe(true);
  });

  test('throws for non-object config', () => {
    expect(() => validateConfig(null)).toThrow('must be an object');
    expect(() => validateConfig('string')).toThrow('must be an object');
  });

  test('throws for missing steps', () => {
    expect(() => validateConfig({})).toThrow('must have a "steps" array');
  });

  test('throws for non-array steps', () => {
    expect(() => validateConfig({ steps: 'not array' })).toThrow('must have a "steps" array');
  });

  test('throws for less than 2 steps', () => {
    expect(() => validateConfig({ steps: [{ file: 'a.js' }] })).toThrow('at least 2 steps');
  });

  test('throws for step missing file field', () => {
    expect(() => validateConfig({
      steps: [
        { file: 'a.js' },
        { label: 'No file' },
      ],
    })).toThrow('Step 2 is missing required "file" field');
  });
});

describe('getConfigPath', () => {
  test('returns first argument after node and script', () => {
    const result = getConfigPath(['node', 'bin.js', 'custom.json']);
    expect(result).toBe('custom.json');
  });

  test('returns default path when no argument provided', () => {
    const result = getConfigPath(['node', 'bin.js']);
    expect(result).toBe('./termove.json');
  });

  test('handles path with spaces', () => {
    const result = getConfigPath(['node', 'bin.js', 'path with spaces/config.json']);
    expect(result).toBe('path with spaces/config.json');
  });

  test('uses injected filesystem for stat operations', () => {
    let statCalled = false;
    const mockFS = {
      existsSync: () => true,
      statSync: () => {
        statCalled = true;
        return { isDirectory: () => false };
      },
    };
    
    getConfigPath(['node', 'bin.js', '/some/path'], mockFS);
    expect(statCalled).toBe(true);
  });
});

describe('isPathSafe', () => {
  test('returns true for paths within base directory', () => {
    expect(isPathSafe('/project/steps/file.js', '/project')).toBe(true);
    expect(isPathSafe('/project/sub/deep/file.js', '/project')).toBe(true);
  });

  test('returns true for the base directory itself', () => {
    expect(isPathSafe('/project', '/project')).toBe(true);
  });

  test('returns false for path traversal attempts', () => {
    expect(isPathSafe('/project/../etc/passwd', '/project')).toBe(false);
    expect(isPathSafe('/etc/passwd', '/project')).toBe(false);
    expect(isPathSafe('/project-other/file.js', '/project')).toBe(false);
  });

  test('returns false for sibling directories', () => {
    expect(isPathSafe('/other/file.js', '/project')).toBe(false);
  });
});

describe('loadStepFiles security', () => {
  test('throws for path traversal in step file', () => {
    const mockFS = createMockFS({
      '/project/good.js': 'code',
      '/etc/passwd': 'secret',
    });
    
    const steps = [
      { file: '../../../etc/passwd' },
      { file: 'good.js' },
    ];
    
    expect(() => loadStepFiles(steps, '/project', mockFS))
      .toThrow('must be within config directory');
  });

  test('throws for absolute paths in step file', () => {
    const mockFS = createMockFS({
      '/project/good.js': 'code',
      '/etc/passwd': 'secret',
    });
    
    const steps = [
      { file: '/etc/passwd' },
      { file: 'good.js' },
    ];
    
    expect(() => loadStepFiles(steps, '/project', mockFS))
      .toThrow('must be within config directory');
  });

  test('allows nested paths within config directory', () => {
    const mockFS = createMockFS({
      '/project/steps/nested/deep/file.js': 'const x = 1;',
      '/project/other.js': 'const y = 2;',
    });
    
    const steps = [
      { file: 'steps/nested/deep/file.js' },
      { file: 'other.js' },
    ];
    
    const result = loadStepFiles(steps, '/project', mockFS);
    expect(result[0].content).toBe('const x = 1;');
    expect(result[1].content).toBe('const y = 2;');
  });
});
