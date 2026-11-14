
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, symlinkSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findCycle, isAcyclic, CycleError } from '../src/index.js';

/**
 * Create a temporary directory tree for a test and return its path.
 * The caller is responsible for cleaning up with rmSync.
 */
function makeTempTree() {
  return mkdtempSync(join(tmpdir(), 'slck-'));
}

test('returns null for a tree with no symlinks', () => {
  const root = makeTempTree();
  try {
    mkdirSync(join(root, 'a'));
    mkdirSync(join(root, 'a', 'b'));
    writeFileSync(join(root, 'a', 'b', 'file.txt'), 'hello');
    assert.equal(findCycle(root), null);
    assert.equal(isAcyclic(root), true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('detects a symlink that points to its own parent directory', () => {
  const root = makeTempTree();
  try {
    const parent = join(root, 'parent');
    mkdirSync(parent);
    symlinkSync(parent, join(parent, 'self'));
    const cycle = findCycle(root);
    assert.ok(cycle, 'expected a cycle');
    assert.equal(cycle.path, join(parent, 'self'));
    assert.equal(cycle.target, parent);
    assert.equal(isAcyclic(root), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('detects a symlink that points to an ancestor two levels up', () => {
  const root = makeTempTree();
  try {
    const a = join(root, 'a');
    const b = join(a, 'b');
    mkdirSync(b, { recursive: true });
    symlinkSync(a, join(b, 'up'));
    const cycle = findCycle(root);
    assert.ok(cycle, 'expected a cycle');
    assert.equal(cycle.path, join(b, 'up'));
    assert.equal(cycle.target, a);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('does not report a symlink to a sibling directory as a cycle', () => {
  const root = makeTempTree();
  try {
    const left = join(root, 'left');
    const right = join(root, 'right');
    mkdirSync(left);
    mkdirSync(right);
    symlinkSync(right, join(left, 'to-right'));
    assert.equal(findCycle(root), null);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('does not report a symlink to a file as a cycle', () => {
  const root = makeTempTree();
  try {
    const file = join(root, 'file.txt');
    writeFileSync(file, 'content');
    symlinkSync(file, join(root, 'link-to-file'));
    assert.equal(findCycle(root), null);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('ignores a broken symlink', () => {
  const root = makeTempTree();
  try {
    symlinkSync(join(root, 'missing'), join(root, 'dangling'));
    assert.equal(findCycle(root), null);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('detects a cycle formed by two symlinks pointing at each other', () => {
  const root = makeTempTree();
  try {
    const a = join(root, 'a');
    const b = join(root, 'b');
    mkdirSync(a);
    mkdirSync(b);
    symlinkSync(b, join(a, 'to-b'));
    symlinkSync(a, join(b, 'to-a'));
    const cycle = findCycle(root);
    assert.ok(cycle, 'expected a cycle');
    // The walk order is deterministic: entries are read in directory order,
    // and `a` sorts before `b` on the filesystems we target.  The first
    // symlink encountered is a/to-b, whose target b is not yet an ancestor,
    // so the cycle is closed later by b/to-a.
    assert.equal(cycle.path, join(b, 'to-a'));
    assert.equal(cycle.target, a);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('detects a cycle when the root itself is a self-referential symlink', () => {
  const root = makeTempTree();
  try {
    const real = join(root, 'real');
    mkdirSync(real);
    const link = join(root, 'link');
    symlinkSync(real, link);
    symlinkSync(link, join(real, 'back'));
    const cycle = findCycle(link);
    assert.ok(cycle, 'expected a cycle');
    assert.equal(cycle.path, join(real, 'back'));
    assert.equal(cycle.target, real);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('returns null for a non-existent root', () => {
  assert.equal(findCycle('/no/such/path/for/slck'), null);
});

test('CycleError carries the offending path and target', () => {
  const err = new CycleError('/a/link', '/a');
  assert.equal(err.name, 'CycleError');
  assert.equal(err.path, '/a/link');
  assert.equal(err.target, '/a');
  assert.match(err.message, /cycle/);
});

test('isAcyclic returns false when findCycle returns a cycle', () => {
  const root = makeTempTree();
  try {
    const dir = join(root, 'dir');
    mkdirSync(dir);
    symlinkSync(dir, join(dir, 'loop'));
    assert.equal(isAcyclic(root), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
