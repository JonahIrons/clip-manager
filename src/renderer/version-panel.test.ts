import { describe, expect, it } from 'vitest';
import { IPC_FAILURE_CODES, IpcCallError } from '../shared/ipc-contract';
import { describeVersionsFailure } from './version-panel';

/**
 * The panel's failure wording. The point of these is that a failed call
 * reaches the user as a typed reason: every declared failure code produces a
 * sentence naming it, and a value that is not a failed call is not dressed up
 * as one.
 */
describe('the version panel failure description', () => {
  it.each(IPC_FAILURE_CODES)('names the %s code from an error thrown by a call', (code) => {
    const described = describeVersionsFailure(new IpcCallError(code, 'app:versions: no'));

    expect(described).toContain(code);
  });

  it('reads the code from a failure that crossed the bridge as a plain object', () => {
    // What the context bridge can leave behind: the message survives, the
    // custom property may not.
    const described = describeVersionsFailure({ message: '[handler-failed] app:versions: no' });

    expect(described).toContain('handler-failed');
  });

  it.each([
    ['a plain error', new Error('boom')],
    ['a thrown string', 'boom'],
    ['a missing bridge type error', new TypeError('cannot read properties of undefined')],
    ['null', null],
  ])(
    'reports %s as the bridge being unavailable rather than as a typed failure',
    (_case, cause) => {
      const described = describeVersionsFailure(cause);

      expect(described).toBe('the bridge to the main process is unavailable');
      for (const code of IPC_FAILURE_CODES) {
        expect(described).not.toContain(code);
      }
    },
  );

  it('never leaks the thrown message into the panel', () => {
    const described = describeVersionsFailure(
      new IpcCallError('handler-failed', 'C:\\Users\\someone\\secret-path exploded'),
    );

    expect(described).not.toContain('secret-path');
  });
});
