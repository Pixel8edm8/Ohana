import type { Config } from 'jest';

const config: Config = {
  projects: ['<rootDir>/src', '<rootDir>/backend'],
  clearMocks: true,
  restoreMocks: true,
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