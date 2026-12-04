import { describe, expect, it } from 'vitest';
import { hardenedWebPreferences } from './window-options';

/**
 * These assertions are the renderer's security boundary. If one of them is
 * ever relaxed, the renderer gains Node or filesystem reach, so the test is
 * written as a regression guard rather than a description.
 */
describe('hardenedWebPreferences', () => {
  const preferences = hardenedWebPreferences('/app/preload.cjs');

  it('isolates the renderer from Node and the filesystem', () => {
    expect(preferences.contextIsolation).toBe(true);
    expect(preferences.sandbox).toBe(true);
    expect(preferences.nodeIntegration).toBe(false);
    expect(preferences.nodeIntegrationInWorker).toBe(false);
    expect(preferences.nodeIntegrationInSubFrames).toBe(false);
  });

  it('keeps web security on and leaves no second unhardened renderer', () => {
    expect(preferences.webSecurity).toBe(true);
    expect(preferences.allowRunningInsecureContent).toBe(false);
    expect(preferences.webviewTag).toBe(false);
    expect(preferences.experimentalFeatures).toBe(false);
  });

  it('loads the preload it is given', () => {
    expect(preferences.preload).toBe('/app/preload.cjs');
  });
});
