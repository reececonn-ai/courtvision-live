// Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../public/nerd-studio.js', import.meta.url), 'utf8');
const context = {
  console, URLSearchParams, location: { search: '' }, state: {},
  localStorage: { getItem: () => null, setItem() {} },
  addEventListener() {}
};
context.window = context;
vm.createContext(context);
vm.runInContext(source, context);
const { squadBalance, luckGap, priceLine, draftBoard, formFor } = context.cvNerdStudio.math;

const team = (name, w, l, extra = {}) => ({ name, w, l, ownerW: w, ownerL: l, ...extra });
const owner = (teams, bankedW = 0, bankedL = 0) => ({
  name: 'OWNER', teams, bankedW, bankedL,
  w: bankedW + teams.reduce((n, t) => n + t.ownerW, 0),
  l: bankedL + teams.reduce((n, t) => n + t.ownerL, 0)
});
const names = list => Array.from(list, t => t.name);

test('a team below its preseason tip is not blamed while it is winning', () => {
  // The case that prompted this: OKC showed as both carrying and holding back.
  const b = squadBalance(owner([
    team('Oklahoma City Thunder', 18, 14), team('Memphis Grizzlies', 22, 11),
    team('Dallas Mavericks', 19, 11), team('Indiana Pacers', 14, 17), team('Chicago Bulls', 13, 18)
  ]));
  assert.deepEqual(names(b.carrying), ['Memphis Grizzlies']);
  assert.deepEqual(names(b.holding), ['Chicago Bulls']);
  assert.equal(b.total, 15);
});

test('no team can ever be both, and the parts always add up', () => {
  let seed = 7;
  const random = n => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 5000; i++) {
    const teams = Array.from({ length: 1 + random(6) }, (_, k) => team('Team ' + k, random(42), random(42)));
    const b = squadBalance(owner(teams, random(20), random(20)));
    assert.ok(!b.carrying.some(t => b.holding.includes(t)));
    assert.equal(b.teams.reduce((n, t) => n + t.net, 0) + b.banked.net, b.total);
  }
});

test('ties share the label, and all-winning or all-losing squads are handled', () => {
  assert.deepEqual(names(squadBalance(owner([team('A', 20, 11), team('B', 20, 11), team('C', 4, 25)])).carrying), ['A', 'B']);
  assert.deepEqual(names(squadBalance(owner([team('A', 20, 11), team('B', 16, 15)])).holding), []);
  assert.deepEqual(names(squadBalance(owner([team('A', 5, 11), team('B', 6, 15)])).carrying), []);
});

test('after a trade only wins earned for this owner count', () => {
  const traded = { ...team('Utah Jazz', 30, 10), ownerW: 2, ownerL: 6 };
  const b = squadBalance(owner([traded, team('Dallas Mavericks', 19, 11)], 14, 5));
  assert.deepEqual(names(b.holding), ['Utah Jazz']);
  assert.equal(b.total, 13);
});

test('luck compares wins with scoring margin', () => {
  assert.ok(luckGap(team('Philadelphia 76ers', 20, 11, { margin: -1.3 })).gap > 5);
  assert.ok(luckGap(team('Indiana Pacers', 14, 17, { margin: 1.2 })).gap < -2);
  assert.equal(luckGap(team('Too early', 3, 1, { margin: 9 })), null);
  assert.equal(luckGap(team('No data', 20, 11)), null);
});

test('draft prices and drafters survive trades, including a team traded twice', () => {
  const drafted = { A: { player: 'X', amount: 24 }, B: { player: 'Y', amount: 3 }, C: { player: 'Z', amount: 0, barrel: true } };
  const now = structuredClone(drafted), events = [];
  const trade = (one, two) => {
    const a = { ...now[one] }, b = { ...now[two] };
    now[one] = { ...b, player: b.player }; now[two] = { ...a, player: a.player };
    events.push({ offeredTeam: one, requestedTeam: two });
  };
  trade('A', 'B'); trade('B', 'C');
  const board = draftBoard(now, events);
  assert.deepEqual([board.A.price, board.B.price, board.C.price], [24, 3, 0]);
  assert.deepEqual([board.A.owner, board.B.owner, board.C.owner], ['X', 'Y', 'Z']);
  assert.equal(board.C.barrel, true);
});

test('price line recovers a known price, and form adds up last tens', () => {
  const fit = priceLine(Array.from({ length: 10 }, (_, i) => ({ price: i, line: 27 + 1.5 * i })));
  assert.ok(Math.abs(fit.base - 27) < 1e-9 && Math.abs(fit.perDollar - 1.5) < 1e-9);
  assert.equal(priceLine([{ price: 1, line: 30 }]), null);
  const f = formFor({ teams: [team('A', 20, 10, { margin: 2, last10: { w: 7, l: 3 } }), team('B', 10, 20, { margin: -4, last10: { w: 2, l: 8 } })] });
  assert.deepEqual([f.w, f.l, f.margin], [9, 11, -1]);
});
