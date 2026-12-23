import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  oxc: {
    decorator: { legacy: true },
  },
  test: {
    include: ['spec/**/*.spec.ts'],
    exclude: ['node_modules', 'lib', 'coverage', '.build'],
    environment: 'node',
    globals: false,
    silent: 'passed-only',
    pool: 'forks',
    isolate: true,
    testTimeout: 10000,
    hookTimeout: 10000,
    typecheck: {
      enabled: false,
    },
    coverage: {
      provider: 'v8',
      reporter: [['text', { skipEmpty: true }], 'cobertura', 'json'],
      reportsDirectory: './coverage',
      include: ['src/**/*.ts'],
      exclude: ['spec/**', 'src/**/*.d.ts', 'src/index.ts'],
      thresholds: {
        statements: 80,
        branches: 76,
        functions: 82,
        lines: 85,
      },
    },
    reporters: [...configDefaults.reporters, ['junit', { outputFile: './coverage/junit.xml' }]],
  },
});
