// Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = file => fs.readFileSync(new URL('../public/' + file, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const TEAM_DATA = vm.runInNewContext(read('index.html').match(/const TEAM_DATA = (\[[\s\S]*?\n\]);/)[1]);
const plain = value => JSON.parse(JSON.stringify(value));

const context = { TEAM_DATA, Intl, state: {}, document: { getElementById: () => null, addEventListener() {} }, navigator: {}, setTimeout: () => 0, teamByName: n => TEAM_DATA.find(t => t[0] === n), logoUrl: a => a, escapeHtml: String };
context.window = context;
vm.createContext(context);
for (const f of ['team-colours.js', 'weekly.js']) vm.runInContext(read(f), context);
const { cvTeamColours: colours, cvWeekly: { math } } = context;

/* ---------- Team colours ---------- */

test('every team’s colour can be seen on the dark pages', () => {
  for (const [name, , first, second] of TEAM_DATA) {
    assert.match(colours.mark(name), /^#[0-9a-f]{6}$/);
    assert.ok(colours.contrast(colours.mark(name)) >= 3, name + ' is too dark to see');
    assert.ok(colours.contrast(colours.second(name)) >= 3, name);
    if (colours.contrast(first) >= 3) assert.equal(colours.mark(name), first.toLowerCase(), name + ' should keep its own colour');
    else if (colours.mark(name) === '#ffffff') assert.equal(second, '#FFFFFF');
  }
  assert.equal(colours.mark('Denver Nuggets'), '#fec524'); // navy vanishes, gold does not
});

test('white words can be read on top of every team’s page', () => {
  const light = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0);
  for (const [name] of TEAM_DATA) {
    const back = light(colours.deep(name));
    assert.ok(1.05 / (back + .05) >= 7, name);
    assert.ok((light('#cfe4f6') + .05) / (back + .05) >= 4.5, name);
  }
});

test('a bar shows only teams with something to show, and unknown teams get a plain colour', () => {
  const bar = colours.bar([['Boston Celtics', 20], ['Utah Jazz', 0], ['', 3]]);
  assert.equal(bar.match(/flex-grow/g).length, 2);
  assert.match(bar, /flex-grow:20;background:#007a33/);
  assert.match(bar, /flex-grow:3;background:#6e8aa3/);
});

/* ---------- The weekly recap ---------- */

test('an NBA week is Tuesday to Monday in Sydney', () => {
  assert.equal(math.weekOf('2026-12-22'), '2026-12-22');
  assert.equal(math.weekOf('2026-12-28'), '2026-12-22');
  assert.equal(math.weekOf('2026-12-29'), '2026-12-29');
  assert.equal(math.weekOf('2027-01-03'), '2026-12-29');
  assert.equal(math.weekLabel('2026-12-22'), '22–28 Dec');
  assert.equal(math.weekLabel('2026-12-29'), '29 Dec – 4 Jan');
});

const game = (day, home, away, homeWon, margin, homeOwner, awayOwner) => ({ day, home, away, homeWon, margin, homeOwner, awayOwner });
const HAWKS = 'Atlanta Hawks', BULLS = 'Chicago Bulls', JAZZ = 'Utah Jazz', HEAT = 'Miami Heat';
const games = [
  game('2026-12-21', JAZZ, HAWKS, true, 40, 'CAL', 'ANA'), // the week before
  game('2026-12-22', HAWKS, BULLS, true, 10, 'ANA', 'BEN'),
  game('2026-12-24', HAWKS, JAZZ, true, 4, 'ANA', 'CAL'),
  game('2026-12-26', BULLS, JAZZ, false, 21, 'BEN', 'CAL'),
  game('2026-12-28', HEAT, BULLS, true, 2, 'ANA', 'BEN'),
  game('2026-12-29', HAWKS, BULLS, false, 50, 'ANA', 'BEN'), // the week after
];
const standings = (...list) => list.map(([name, probability], i) => ({ name, rank: i + 1, probability }));
const recap = extra => math.build({ week: '2026-12-22', games, names: ['ANA', 'BEN', 'CAL'], before: standings(['BEN', 50.6], ['ANA', 30.4], ['CAL', 19]), after: standings(['ANA', 60.4], ['BEN', 30.4], ['CAL', 9.2]), ...extra });

test('only that week’s games count, and owners are listed in table order', () => {
  const r = recap();
  assert.equal(r.games, 4);
  assert.deepEqual(plain(r.rows.map(x => [x.name, x.w, x.l, x.rank, x.moved, x.change])), [['ANA', 3, 0, 1, 1, 30], ['BEN', 0, 3, 2, -1, -21], ['CAL', 1, 1, 3, 0, -10]]);
  assert.equal(math.headline(r), 'ANA had the best week, going 3–0.');
  assert.equal(math.movesLine(r), 'ANA took the lead. BEN dropped to 2nd.');
  assert.equal(math.build({ week: '2026-11-03', games, names: ['ANA'], before: null, after: null }), null);
});

test('the best and worst teams are never the same team, and one game is not enough', () => {
  const r = recap();
  assert.equal(r.best.name, HAWKS);
  assert.equal(r.worst.name, BULLS);
  assert.equal(r.big.margin, 21);
  assert.equal(r.big.winner.owner, 'CAL');
  const even = math.build({ week: '2026-12-22', games: [game('2026-12-22', HAWKS, BULLS, true, 5, 'ANA', 'BEN'), game('2026-12-23', BULLS, HAWKS, true, 5, 'BEN', 'ANA')], names: ['ANA', 'BEN'], before: null, after: null });
  assert.equal(even.best, null);
  assert.equal(even.worst, null);
  assert.equal(math.headline(even), 'ANA and BEN shared the best week, going 1–1.');
});

test('the biggest upset is the winner given the smallest chance', () => {
  const r = recap({ chanceOf: g => g.home === BULLS ? .8 : g.home === HEAT ? .35 : .7 });
  assert.equal(r.upset.winner.team, JAZZ);
  assert.equal(Math.round(r.upset.chance), 20);
  assert.equal(recap({ chanceOf: () => .55 }).upset, null); // nothing under 40%
  assert.equal(recap({ chanceOf: () => null }).upset, null);
  const own = math.build({ week: '2026-12-22', games: [game('2026-12-22', HAWKS, HEAT, false, 9, 'ANA', 'ANA')], names: ['ANA'], before: null, after: null, chanceOf: () => .9 });
  assert.equal(math.stories(own)[0].copy, 'both ANA’s teams · had a 10% chance');
  assert.deepEqual([own.rows[0].w, own.rows[0].l], [1, 1]); // both sides count, as in the table
});

test('games stay with whoever owned the team that night, and the trade is told', () => {
  const traded = games.map(g => g.day === '2026-12-28' ? { ...g, homeOwner: 'CAL' } : g);
  const trades = [{ at: '2026-12-27T03:00:00Z', requester: 'ANA', partner: 'CAL', offeredTeam: HEAT, requestedTeam: JAZZ }, { at: '2026-12-10T03:00:00Z', requester: 'BEN', partner: 'CAL', offeredTeam: BULLS, requestedTeam: JAZZ }];
  const r = recap({ games: traded, trades });
  assert.deepEqual(plain(r.rows.map(x => [x.name, x.w, x.l])), [['ANA', 2, 0], ['BEN', 0, 3], ['CAL', 2, 1]]);
  assert.deepEqual(plain(math.stories(r).at(-1)), { label: 'Trade', team: HEAT, title: 'Heat for Jazz', copy: 'ANA swapped with CAL' });
});

test('last week’s recap stays up until this week’s final game is over', () => {
  const season = { games }, open = [{ status: 'IN' }], over = [{ status: 'FINAL' }, { status: 'POSTPONED' }];
  const pick = (...x) => plain(math.weeks(season, ...x));
  assert.deepEqual(pick('2026-12-28', open), { list: ['2026-12-15', '2026-12-22', '2026-12-29'], show: '2026-12-15', live: '2026-12-22' });
  assert.equal(pick('2026-12-28', over).show, '2026-12-22');
  assert.equal(pick('2026-12-30', open).show, '2026-12-22');
  assert.deepEqual(plain(math.weeks(null)), { list: [], show: null, live: null });
});

test('the text version holds every owner and never shows a bad number', () => {
  const words = math.plainText(recap({ chanceOf: () => .7 }));
  for (const name of ['ANA', 'BEN', 'CAL']) assert.match(words, new RegExp(name + ' \\d+–\\d+ · title chance \\d+% \\((up|down) \\d+\\)'));
  assert.doesNotMatch(words, /NaN|undefined|null/);
  const first = math.build({ week: '2026-12-22', games, names: ['ANA', 'BEN', 'CAL'], before: null, after: null });
  assert.doesNotMatch(math.plainText(first), /NaN|undefined|null/);
});
