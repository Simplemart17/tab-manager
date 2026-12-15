// Rules without a browser or a database: sites and addresses, search
// filters, suggested groups, ordering, and the retry pause.

import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

mock.module('../app/services/data.js', { defaultExport: {} });

const { siteOf, isPrivateHost, isWebUrl } = await import('../app/utils/domain.js');
const { findTabs } = await import('../app/services/search.js');
const { default: grouping } = await import('../app/services/smart-grouping.js');
const { sortSpaces, sortByPosition, workspaceNameProblem, tabCountText } = await import('../app/utils/ordering.js');
const { createRetryGate } = await import('../app/services/retry-gate.js');

const DAY = 24 * 60 * 60 * 1000;

test('a site is the part of the host name one owner registers', () => {
  const cases = {
    'docs.google.com': 'google.com',
    'www.bbc.co.uk': 'bbc.co.uk',
    'example.com': 'example.com',
    'someone.github.io': 'someone.github.io',
    'www.t.co': 't.co',
    '192.168.1.10': '192.168.1.10',
    localhost: 'localhost',
  };
  for (const [host, site] of Object.entries(cases)) assert.equal(siteOf(host), site, host);
});

test('hosts on a private network are recognised', () => {
  for (const host of ['localhost', 'wiki', '10.0.0.1', '192.168.1.1', '172.20.0.1', '127.0.0.1', 'nas.local', 'hr.corp', '[::1]']) {
    assert.equal(isPrivateHost(host), true, host);
  }
  for (const host of ['example.com', '8.8.8.8', '172.40.0.1', '10.example.com']) {
    assert.equal(isPrivateHost(host), false, host);
  }
});

test('only web pages are saved and opened', () => {
  assert.equal(isWebUrl('https://example.com'), true);
  for (const url of ['chrome://settings', 'javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,x', '', undefined]) {
    assert.equal(isWebUrl(url), false, String(url));
  }
});

const now = new Date('2026-12-15T12:00:00').getTime();
const collections = [
  {
    id: 'work', name: 'Work', spaceId: 's1', note: 'remember', createdAt: now - 400 * DAY,
    tabs: [
      { id: 'a', title: 'Reddit', url: 'https://www.reddit.com/', addedAt: now - DAY },
      { id: 'b', title: 'Old', url: 'https://t.co/x' },
    ],
  },
  { id: 'home', name: 'Homework', spaceId: 's2', createdAt: now - 2 * DAY, tabs: [{ id: 'c', title: 'Maths', url: 'https://example.com/' }] },
];
const found = (query, filters) => findTabs(collections, query, filters, now).map(({ tab }) => tab.id);

test('the collection and website filters match exactly', () => {
  assert.deepEqual(found('', { collectionName: 'Work' }), ['a', 'b']);
  assert.deepEqual(found('', { urlDomain: 't.co' }), ['b']);
});

test('the date filter uses the collection\'s date for tabs without one', () => {
  assert.deepEqual(found('', { dateAdded: 'week' }), ['a', 'c']);
  assert.deepEqual(found('', { dateAdded: 'today' }), []);
  assert.deepEqual(found('', { dateAdded: 'year' }), ['a', 'c']);
});

test('search results carry what a collection card shows', () => {
  const [{ collection }] = findTabs(collections, 'reddit', {}, now);
  assert.equal(collection.note, 'remember');
  assert.equal(collection.totalTabs, 2);
  assert.equal(tabCountText(1, collection.totalTabs), '1 of 2 tabs');
  assert.equal(tabCountText(1), '1 tab');
});

test('smart groups follow the site, not the first part of the host name', () => {
  const tab = (id, url, title = '') => ({ id, url, title });
  const groups = grouping.suggestGroups([
    tab(1, 'https://docs.google.com/1'),
    tab(2, 'https://mail.google.com/2'),
    tab(3, 'https://app.foo.com/'),
    tab(4, 'https://app.bar.com/'),
    tab(5, 'chrome://settings', 'Settings constructor'),
    tab(6, 'chrome://extensions', 'Settings constructor'),
    tab(7, 'https://one.test.com/', 'constructor notes'),
    tab(8, 'https://two.org/', 'constructor ideas'),
  ]);
  assert.deepEqual(groups.map((g) => [g.name, g.tabs.map((t) => t.id)]), [
    ['Google', [1, 2]],
    ['Constructor', [7, 8]],
  ]);
});

test('two sites with the same name are told apart', () => {
  const groups = grouping.suggestGroups(
    ['https://amazon.com/1', 'https://amazon.com/2', 'https://amazon.de/1', 'https://amazon.de/2'].map((url, id) => ({ id, url }))
  );
  assert.deepEqual(groups.map((g) => g.name).sort(), ['amazon.com', 'amazon.de']);
});

test('workspaces are listed by name, collections as arranged by hand', () => {
  const names = (list) => list.map((item) => item.name);
  const spaces = [{ id: 1, name: 'work' }, { id: 2, name: 'Home' }];
  assert.deepEqual(names(sortSpaces(spaces)), ['Home', 'work']);
  assert.deepEqual(names(sortSpaces(spaces, false)), ['work', 'Home']);
  assert.deepEqual(
    names(sortByPosition([{ name: 'new' }, { name: 'second', position: 1 }, { name: 'first', position: 0 }])),
    ['first', 'second', 'new']
  );
});

test('workspace names are required and unique', () => {
  const spaces = [{ id: 1, name: 'Work' }];
  assert.ok(workspaceNameProblem('', spaces));
  assert.ok(workspaceNameProblem('work', spaces));
  assert.equal(workspaceNameProblem('work', spaces, 1), null);
});

test('the retry pause says how long it lasts', () => {
  let time = 0;
  const gate = createRetryGate({ baseMs: 100, maxMs: 150, now: () => time });
  assert.equal(gate.opensIn(), 0);
  gate.record(false);
  time = 40;
  assert.equal(gate.opensIn(), 60);
  gate.record(false);
  assert.equal(gate.opensIn(), 150);
  gate.record(true);
  assert.equal(gate.opensIn(), 0);
});
