import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  mergeTabs,
  reconcileLegacyTabs,
  normalizeTabIds,
  sameTabOrder,
  sameTabContent,
  tabIds,
} from '../app/services/sync-merge.js';

const tab = (id, url = `https://example.com/${id}`) => ({ id, url, title: id, favicon: '' });
const ids = (tabs) => tabs.map((t) => t.id);

test('mergeTabs keeps a tab added locally that the cloud has never seen', () => {
  const merged = mergeTabs([tab('a'), tab('b'), tab('new')], [tab('a'), tab('b')], ['a', 'b']);
  assert.deepEqual(ids(merged), ['a', 'b', 'new']);
});

test('mergeTabs keeps local tabs when the cloud copy is empty and nothing was synced before', () => {
  // The interrupted-upload case: the cloud lost the tabs, this device still has them.
  const merged = mergeTabs([tab('a'), tab('b')], [], []);
  assert.deepEqual(ids(merged), ['a', 'b']);
});

test('mergeTabs appends a tab another device added', () => {
  const merged = mergeTabs([tab('a'), tab('mine')], [tab('a'), tab('theirs')], ['a']);
  assert.deepEqual(ids(merged), ['a', 'mine', 'theirs']);
});

test('mergeTabs drops a tab another device deleted', () => {
  const merged = mergeTabs([tab('a'), tab('b'), tab('mine')], [tab('a')], ['a', 'b']);
  assert.deepEqual(ids(merged), ['a', 'mine']);
});

test('mergeTabs does not bring back a tab deleted locally', () => {
  const merged = mergeTabs([tab('a')], [tab('a'), tab('b')], ['a', 'b']);
  assert.deepEqual(ids(merged), ['a']);
});

test('mergeTabs preserves local order', () => {
  const merged = mergeTabs([tab('c'), tab('a'), tab('b')], [tab('a'), tab('b'), tab('c')], ['a', 'b', 'c']);
  assert.deepEqual(ids(merged), ['c', 'a', 'b']);
});

test('mergeTabs handles concurrent add, delete and local add together', () => {
  const merged = mergeTabs(
    [tab('a'), tab('b'), tab('local-new')],
    [tab('b'), tab('c'), tab('remote-new')],
    ['a', 'b', 'c']
  );
  // a: deleted remotely. c: deleted locally. Both additions survive.
  assert.deepEqual(ids(merged), ['b', 'local-new', 'remote-new']);
});

test('reconcileLegacyTabs pairs by URL and adopts the remote id', () => {
  const local = [{ id: 'l1', url: 'https://a.com', title: 'A' }, { id: 'l2', url: 'https://b.com', title: 'B' }];
  const remote = [{ id: 'r1', url: 'https://a.com', title: 'A' }, { id: 'r2', url: 'https://b.com', title: 'B' }];
  const merged = reconcileLegacyTabs(local, remote);
  assert.deepEqual(ids(merged), ['r1', 'r2']);
});

test('reconcileLegacyTabs never drops a tab that only one side has', () => {
  const local = [{ id: 'l1', url: 'https://a.com' }, { id: 'l2', url: 'https://only-local.com' }];
  const remote = [{ id: 'r1', url: 'https://a.com' }, { id: 'r3', url: 'https://only-remote.com' }];
  const merged = reconcileLegacyTabs(local, remote);
  assert.deepEqual(merged.map((t) => t.url), [
    'https://a.com',
    'https://only-local.com',
    'https://only-remote.com',
  ]);
});

test('reconcileLegacyTabs keeps every local tab when the cloud copy was wiped', () => {
  const local = [{ id: 'l1', url: 'https://a.com' }, { id: 'l2', url: 'https://b.com' }];
  assert.deepEqual(reconcileLegacyTabs(local, []), local);
});

test('reconcileLegacyTabs pairs duplicate URLs one-to-one', () => {
  const local = [{ id: 'l1', url: 'https://a.com' }, { id: 'l2', url: 'https://a.com' }];
  const remote = [{ id: 'r1', url: 'https://a.com' }];
  const merged = reconcileLegacyTabs(local, remote);
  assert.deepEqual(ids(merged), ['r1', 'l2']);
});

test('normalizeTabIds replaces invalid and repeated ids only', () => {
  const good = '11111111-1111-4111-8111-111111111111';
  let n = 0;
  const makeId = () => `22222222-2222-4222-8222-${String(++n).padStart(12, '0')}`;
  const { tabs, changed } = normalizeTabIds(
    [{ id: good, url: 'x' }, { id: good, url: 'y' }, { id: 42, url: 'z' }],
    makeId
  );
  assert.equal(changed, true);
  assert.equal(tabs[0].id, good);
  assert.equal(new Set(ids(tabs)).size, 3);
  assert.deepEqual(tabs.map((t) => t.url), ['x', 'y', 'z']);
});

test('normalizeTabIds leaves a clean list untouched', () => {
  const list = [{ id: '11111111-1111-4111-8111-111111111111', url: 'x' }];
  const { tabs, changed } = normalizeTabIds(list, () => 'unused');
  assert.equal(changed, false);
  assert.equal(tabs[0], list[0]);
});

test('sameTabOrder and sameTabContent', () => {
  assert.equal(sameTabOrder([tab('a'), tab('b')], [tab('a'), tab('b')]), true);
  assert.equal(sameTabOrder([tab('a'), tab('b')], [tab('b'), tab('a')]), false);
  assert.equal(sameTabOrder([tab('a')], []), false);
  assert.equal(sameTabContent([tab('a')], [{ ...tab('a'), title: 'renamed' }]), false);
  assert.equal(sameTabContent([tab('a')], [tab('a')]), true);
  assert.deepEqual(tabIds([tab('a'), tab('b')]), ['a', 'b']);
  assert.deepEqual(tabIds(undefined), []);
});
