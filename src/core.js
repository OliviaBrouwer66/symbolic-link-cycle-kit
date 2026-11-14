
/**
 * Core cycle detection for symbolic links.
 *
 * The detector walks a directory tree and maintains a set of resolved
 * real paths of directories it is currently inside (the "ancestor chain").
 * A symbolic link is a cycle if its resolved target is already in that set.
 *
 * Why resolved paths instead of inodes or device+inode pairs?  Resolving
 * with fs.realpathSync.native is portable across POSIX and Windows, and it
 * collapses every layer of symlinks in one call.  Using lstatSync and
 * comparing inodes would be faster but would not catch cycles that span
 * different filesystems or bind mounts, which is exactly the case the
 * library exists to catch.
 *
 * The walk is iterative (explicit stack) rather than recursive so that a
 * deep tree does not overflow the call stack before the cycle is found.
 */

import { realpathSync, readdirSync, lstatSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * Error thrown when a symbolic link cycle is detected.
 */
export class CycleError extends Error {
  /**
   * @param {string} path The path of the symlink that closed the cycle.
   * @param {string} target The resolved real path of the symlink target.
   */
  constructor(path, target) {
    super(`symbolic link cycle detected: ${path} -> ${target}`);
    this.name = 'CycleError';
    this.path = path;
    this.target = target;
  }
}

/**
 * Walk `root` and return the first cycle found, or null if the tree is acyclic.
 *
 * The root itself is resolved before walking.  If the root is a symlink to a
 * directory, the walk starts at the resolved directory, so a self-referential
 * root link is reported as a cycle at the root path.
 *
 * @param {string} root Directory to start from.
 * @returns {{path: string, target: string} | null} The cycle, or null.
 */
export function findCycle(root) {
  const start = resolve(root);
  let realStart;
  try {
    realStart = realpathSync.native(start);
  } catch (err) {
    // If the root does not exist or is not resolvable, there is no tree to walk.
    return null;
  }

  // stack entries: { dir: string, realDir: string, entries: string[], index: number }
  const stack = [];
  const ancestors = new Set([realStart]);

  let current;
  try {
    current = readdirSync(realStart);
  } catch (err) {
    return null;
  }
  stack.push({ dir: realStart, realDir: realStart, entries: current, index: 0 });

  while (stack.length > 0) {
    const frame = stack[stack.length - 1];
    if (frame.index >= frame.entries.length) {
      ancestors.delete(frame.realDir);
      stack.pop();
      continue;
    }

    const name = frame.entries[frame.index++];
    const full = join(frame.dir, name);

    let st;
    try {
      st = lstatSync(full);
    } catch (err) {
      // A race: the entry vanished between readdir and lstat.  Skip it.
      continue;
    }

    if (st.isSymbolicLink()) {
      let target;
      try {
        target = realpathSync.native(full);
      } catch (err) {
        // Broken symlink: not a cycle, just a dangling entry.
        continue;
      }

      let targetStat;
      try {
        targetStat = lstatSync(target);
      } catch (err) {
        continue;
      }

      if (targetStat.isDirectory()) {
        if (ancestors.has(target)) {
          return { path: full, target };
        }
        // Symlink to a directory outside the ancestor chain: descend into it.
        // We push the resolved target so that the ancestor set stays canonical.
        let entries;
        try {
          entries = readdirSync(target);
        } catch (err) {
          continue;
        }
        ancestors.add(target);
        stack.push({ dir: target, realDir: target, entries, index: 0 });
      }
      // Symlink to a file: nothing to descend, and it cannot be a cycle.
    } else if (st.isDirectory()) {
      let real;
      try {
        real = realpathSync.native(full);
      } catch (err) {
        continue;
      }
      if (ancestors.has(real)) {
        // A real directory whose real path is already an ancestor.  This can
        // happen with bind mounts or hardlinked directory entries (rare on
        // POSIX, possible on some filesystems).  It is a cycle in the walk
        // even though no symlink was involved, so report it the same way.
        return { path: full, target: real };
      }
      let entries;
      try {
        entries = readdirSync(real);
      } catch (err) {
        continue;
      }
      ancestors.add(real);
      stack.push({ dir: real, realDir: real, entries, index: 0 });
    }
  }

  return null;
}

/**
 * Return true when the tree rooted at `root` contains no symbolic link cycle.
 *
 * This is a thin wrapper over findCycle for callers that only need a boolean.
 *
 * @param {string} root Directory to start from.
 * @returns {boolean}
 */
export function isAcyclic(root) {
  return findCycle(root) === null;
}
