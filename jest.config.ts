import type { Config } from 'jest';

const config: Config = {
  projects: ['<rootDir>/src', '<rootDir>/backend'],
  clearMocks: true,
  restoreMocks: true,
  coverageProvider: 'v8',
  // collectCoverageFrom has to live here too, not just in the project
  // configs: when Jest merges coverage across projects, untested files
  // matched only by a project's own collectCoverageFrom get dropped
  // from the final report. Patterns are relative to the repo root.
  collectCoverageFrom: [
    'src/**/*.{js,jsx,ts,tsx}',
    'backend/**/*.{js,jsx,ts,tsx}',
    '!src/**/*.d.ts',
    '!backend/**/*.d.ts',
    '!src/**/*.config.{js,ts}',
    '!backend/**/*.config.{js,ts}',
    '!src/**/jest.setup.{js,ts}',
    '!backend/**/jest.setup.{js,ts}',
    '!**/*.test.{js,jsx,ts,tsx}',
    '!src/main.tsx',
    // Type-only files: interfaces/types only, they compile to zero
    // runtime statements, so there is nothing to cover.
    '!src/types/*.ts',
    '!src/personSuggestionUI/types/*.ts',
  ],
  coverageThreshold: {
    global: {
      branches: 80,
      functions: 80,
      lines: 80,
      statements: 80,
    },
  },
};

export default config;
