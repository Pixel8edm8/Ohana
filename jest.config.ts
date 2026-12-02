import type { Config } from 'jest';

const config: Config = {
  projects: ['<rootDir>/src', '<rootDir>/backend', '<rootDir>/tests'],
  clearMocks: true,
  restoreMocks: true,
  coverageProvider: 'v8',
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