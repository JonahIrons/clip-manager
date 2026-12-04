import { defineConfig } from 'vitest/config';

/**
 * Two projects, so CI can run a unit-test job and a property-test job
 * separately and report which one failed:
 *
 *   npm run test:unit      -> *.test.ts, *.test.tsx
 *   npm run test:property  -> *.prop.test.ts
 *   npm test               -> both
 */
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          include: ['src/**/*.test.{ts,tsx}', 'tests/**/*.test.{ts,tsx}'],
          exclude: ['**/*.prop.test.{ts,tsx}'],
          environment: 'node',
          setupFiles: ['./vitest.setup.ts'],
        },
      },
      {
        test: {
          name: 'property',
          include: ['src/**/*.prop.test.{ts,tsx}', 'tests/**/*.prop.test.{ts,tsx}'],
          environment: 'node',
          setupFiles: ['./vitest.setup.ts'],
        },
      },
    ],
  },
});
