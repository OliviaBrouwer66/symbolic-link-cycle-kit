# symbolic-link-cycle-kit

Detect cyclic symbolic links during a filesystem walk before they turn into infinite recursion.

```js
import { findCycle, isAcyclic, CycleError } from 'symbolic-link-cycle-kit';

// findCycle returns the first cycle it finds, or null.
const cycle = findCycle('/some/tree');
if (cycle) {
  console.log(`cycle at ${cycle.path} -> ${cycle.target}`);
}

// isAcyclic is the boolean convenience wrapper.
if (isAcyclic('/some/tree')) {
  console.log('safe to walk');
}

// CycleError is thrown when a cycle is detected; construct one to signal a
// cycle from your own code.
const err = new CycleError('/some/tree/link', '/some/tree');
console.log(err.message);
```

The library walks the tree iteratively, resolving each directory with `fs.realpathSync.native` and keeping the set of real paths currently on the ancestor chain. A symbolic link whose resolved target is already on that chain is a cycle. The same check catches a real directory whose real path is already an ancestor, which can happen with bind mounts.

## Why this exists

A naive recursive traversal follows a symbolic link into a directory it has already visited and never returns. Tools that walk trees for backup, linting, or packaging hit this and hang or blow the stack. The trade-off here is between speed and correctness: resolving every directory with `realpathSync.native` is slower than comparing `(dev, ino)` pairs with `lstatSync`, but it is the only portable way to catch cycles that cross filesystems or bind mounts, and it works on Windows without a separate code path. The walk is iterative so that a deep tree does not overflow the call stack before the cycle is found.

## The awkward edge

`findCycle` returns the *first* cycle in directory order, not all of them, and the order depends on how the filesystem returns entries. If a tree contains several independent cycles, only one is reported. The function is meant to answer "can I safely walk this?", not to enumerate every problem. Callers that need a full report should remove the reported link and call again.

Broken symlinks (targets that do not exist) are skipped, not reported. They are not cycles and walking them would just fail later.

## Design notes

The window stores values eagerly rather than keeping running aggregates. Running
sums drift with floating point over long streams, and recomputing from a small
buffer is cheap enough that the drift is not worth the speed.

## Performance

The window keeps a bounded buffer, so `push` is constant time and memory does not
grow with the length of the stream. `peak` and `trough` are linear in the window
size, which is the trade that keeps `push` cheap.

## Contributing

Issues and pull requests are welcome. Please keep the dependency list empty —
that constraint is the point of the project, not an oversight.

