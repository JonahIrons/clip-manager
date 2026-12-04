/**
 * Preload script. It runs before the renderer loads and is the only place
 * allowed to bridge main-process capability into the renderer.
 *
 * The hardened window options and the single namespaced `clipManager` bridge
 * are added in the next sub-tasks; this file exists so the Vite preload build
 * target has an entry point.
 */

export {};
