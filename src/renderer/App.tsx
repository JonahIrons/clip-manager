import { useEffect, useState, type JSX } from 'react';
import { describeVersionsFailure, type VersionsState } from './version-panel';

/**
 * The version panel: the renderer's end of the typed bridge.
 *
 * It exists to prove the spine rather than to be the final shell — the
 * library grid, player, and statistics views replace it in later tasks — but
 * what it proves is real: a renderer method decided in the preload, a
 * validated call into the main process, and a typed response rendered here.
 *
 * Plain `useState` and `useEffect`: TanStack Query and Zustand arrive with
 * the views that need caching and shared state, and one call made once at
 * mount needs neither.
 */
export function App(): JSX.Element {
  const [state, setState] = useState<VersionsState>({ status: 'loading' });

  useEffect(() => {
    // Set false by the cleanup below, so a reply arriving after the component
    // is gone is dropped instead of updating state on an unmounted tree.
    let active = true;

    const load = async (): Promise<void> => {
      try {
        const versions = await window.clipManager.app.versions();
        if (active) {
          setState({ status: 'loaded', versions });
        }
      } catch (cause) {
        // Inside the async function, so a bridge that is missing entirely
        // throws into this branch rather than escaping the effect.
        if (active) {
          setState({ status: 'failed', reason: describeVersionsFailure(cause) });
        }
      }
    };

    // `load` handles its own failures, so there is no rejection to attach to.
    void load();

    return () => {
      active = false;
    };
  }, []);

  return (
    <main>
      <h1>Clip Manager</h1>
      <p>The project scaffold is running. No library is attached yet.</p>

      <section aria-labelledby="versions-heading">
        <h2 id="versions-heading">Versions</h2>
        {state.status === 'loading' && <p>Reading versions from the main process…</p>}
        {state.status === 'failed' && <p role="alert">Versions unavailable: {state.reason}.</p>}
        {state.status === 'loaded' && (
          <dl>
            <dt>App</dt>
            <dd>{state.versions.app}</dd>
            <dt>Electron</dt>
            <dd>{state.versions.electron}</dd>
            <dt>Node</dt>
            <dd>{state.versions.node}</dd>
          </dl>
        )}
      </section>
    </main>
  );
}
