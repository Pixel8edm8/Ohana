import type { Config } from 'jest';

// Runs the whole suite from the tests/ folder and collects coverage for
// every source file in src/ and backend/ — including files no test imports
// (those show up as 0% instead of vanishing from the report).
//
// Run it directly with: npx jest --config tests/jest.config.ts --coverage
// App.test.tsx forces jsdom for itself with /** @jest-environment jsdom */;
// everything else runs under node.
const config: Config = {
  displayName: 'tests',
  testEnvironment: 'node',
  rootDir: '.',
  roots: ['<rootDir>', '<rootDir>/../src', '<rootDir>/../backend'],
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
    '^@/(.*)$': '<rootDir>/../src/$1',
    '\\.(css|less|scss|sass)$': 'identity-obj-proxy',
  },
  setupFiles: ['<rootDir>/jest.setup.ts'],
  coverageProvider: 'v8',
  collectCoverageFrom: [
    '../src/**/*.{js,jsx,ts,tsx}',
    '../backend/**/*.{js,jsx,ts,tsx}',
    '!../src/**/*.d.ts',
    '!../backend/**/*.d.ts',
    '!../src/**/*.config.{js,ts}',
    '!../backend/**/*.config.{js,ts}',
    '!../src/**/jest.setup.{js,ts}',
    '!../backend/**/jest.setup.{js,ts}',
    '!**/*.test.{js,jsx,ts,tsx}',
    '!../src/main.tsx',
    // Type-only files: interfaces/types only, they compile to zero
    // runtime statements, so there is nothing to cover.
    '!../src/types/*.ts',
    '!../src/personSuggestionUI/types/*.ts',
  ],
};

export default config;
