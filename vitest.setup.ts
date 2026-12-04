import fc from 'fast-check';

/**
 * Every property test runs at least 100 generated iterations in every run,
 * including every CI run. Configured globally rather than per test so no
 * individual property can fall below the floor by omission.
 *
 * An individual property may raise `numRuns`; `PROPERTY_RUNS` can raise the
 * floor for a deeper local or nightly run.
 */
const DEFAULT_PROPERTY_RUNS = 100;

const configured = Number.parseInt(process.env.PROPERTY_RUNS ?? '', 10);
const numRuns =
  Number.isFinite(configured) && configured > DEFAULT_PROPERTY_RUNS
    ? configured
    : DEFAULT_PROPERTY_RUNS;

fc.configureGlobal({
  numRuns,
  // Print the failing counterexample with enough detail to reproduce it.
  verbose: fc.VerbosityLevel.Verbose,
});
