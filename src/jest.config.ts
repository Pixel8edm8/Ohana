import type { Config } from 'jest';

const config: Config = {
  displayName: 'frontend',
  testEnvironment: 'jsdom',
  rootDir: '.',
  extensionsToTreatAsEsm: ['.ts', '.tsx'],
  transform: {
    '^.+\\.tsx?$': [
      'ts-jest',
      {
        useESM: true,
        tsconfig: '<rootDir>/tsconfig.json',
      },
    ],
  },
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/$1',
    '\\.(css|less|scss|sass)$': 'identity-obj-proxy',
  },
  collectCoverageFrom: ['**/*.{ts,tsx}', '!**/*.d.ts', '!main.tsx'],
};

export default config;