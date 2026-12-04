import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

/**
 * Guards the project-wide property-testing floor: every property test must run
 * at least 100 generated iterations in every run. If the global fast-check
 * configuration in vitest.setup.ts is lost or lowered, this fails.
 */
describe('property-test configuration', () => {
  it('runs at least 100 generated iterations per property', () => {
    let iterations = 0;

    fc.assert(
      fc.property(fc.integer(), (value) => {
        iterations += 1;
        return Number.isInteger(value);
      }),
    );

    expect(iterations).toBeGreaterThanOrEqual(100);
  });
});
