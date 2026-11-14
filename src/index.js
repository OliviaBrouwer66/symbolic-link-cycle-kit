
/**
 * Public entry point for symbolic-link-cycle-kit.
 *
 * Re-exports the small surface of the library so that consumers can import
 * from the package root without knowing the internal file layout.
 */

export { CycleError, findCycle, isAcyclic } from './core.js';
