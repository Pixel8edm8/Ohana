import type { Config } from 'jest';

// Frontend project. Runs the tests that live in tests/src/ and collects
// coverage for every file under src/ — including files no test imports
// (those show up as 0% instead of vanishing from the report).
const config: Config = {
  displayName: 'frontend',
  testEnvironment: 'jsdom',
  rootDir: '.',
  roots: ['<rootDir>/../tests/src', '<rootDir>'],
  testMatch: ['**/?(*.)+(spec|test).[jt]s?(x)'],
  extensionsToTreatAsEsm: ['.ts', '.tsx', '.jsx'],
  transform: {
    '^.+\\.[jt]sx?$': [
      'ts-jest',
      {
        useESM: true,
        tsconfig: '<rootDir>/tsconfig.json',
      },
    ],
  },
  moduleNameMapper: {
    '^(\\.{1,2}/.*)\\.js$': '$1',
    '^@/(.*)$': '<rootDir>/$1',
    '\\.(css|less|scss|sass)$': 'identity-obj-proxy',
  },
  setupFiles: ['<rootDir>/jest.setup.ts'],
  coverageProvider: 'v8',
  collectCoverageFrom: [
    '**/*.{js,jsx,ts,tsx}',
    '!**/*.d.ts',
    '!**/*.test.{js,jsx,ts,tsx}',
    '!**/*.config.{js,ts}',
    '!**/jest.setup.{js,ts}',
    '!**/main.tsx',
    // Type-only files: interfaces/types only, they compile to zero
    // runtime statements, so there is nothing to cover.
    '!types/*.ts',
    '!personSuggestionUI/types/*.ts',
  ],
};

export default config;
