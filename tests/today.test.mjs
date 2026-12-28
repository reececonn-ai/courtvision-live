// Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { askChances, askLeaders, espnNews, leaderRows } from '../public/nba-feeds.js';

const read = file => fs.readFileSync(new URL('../public/' + file, import.meta.url), 'utf8');
const quiet = { addEventListener() {}, getElementById: () => null, querySelectorAll: () => [] };
const context = { console, Intl, document: quiet };
context.window = context;
vm.createContext(context);
vm.runInContext(read('league-data.js') + '\n' + read('today.js'), context);
const { cvToday: today, cvLeagueData: data } = context, { tip, ownerGames, ownerLine, legend, bestOfDay, leadersMarkup, use } = today.math;
const plain = value => JSON.parse(JSON.stringify(value));

const rows = [
  { name: 'ANNA', teams: [{ name: 'Boston Celtics' }, { name: 'Utah Jazz' }] },
  { name: 'BEN', teams: [{ name: 'Miami Heat' }, { name: 'Chicago Bulls' }] }
];
const game = (id, away, home, more = {}) => ({ id, away, home, status: 'SCHEDULED', date: '2026-12-29T01:00:00Z', awayScore: 0, homeScore: 0, ...more });
const final = (id, away, home, awayScore, homeScore, more = {}) => game(id, away, home, { status: 'FINAL', awayScore, homeScore, awayWinner: awayScore > homeScore, homeWinner: homeScore > awayScore, ...more });

test('a team is only tipped when it is clearly more likely to win', () => {
  const g = game('1', 'Miami Heat', 'Boston Celtics');
  assert.equal(tip(g, () => ({ home: 60, away: 40 })).side, 'home');
  assert.equal(tip(g, () => ({ home: 40, away: 60 })).side, 'away');
  assert.equal(tip(g, () => ({ home: 52, away: 48 })).side, null);
  assert.deepEqual(plain(tip(g, () => null)), { home: null, side: null });
});

test('finished games are judged on the chance ESPN gave beforehand', () => {
  data.use({ chances: { 401: 70, 402: 35, 403: 80, 404: 51 } });
  const games = [final('401', 'Miami Heat', 'Boston Celtics', 90, 100), final('402', 'Utah Jazz', 'Chicago Bulls', 90, 100), final('403', 'Miami Heat', 'Utah Jazz', 80, 81), final('404', 'Chicago Bulls', 'Boston Celtics', 99, 90)];
  // 404 was a toss-up, so nobody was tipped and it does not count.
  assert.equal(today.tipsLine(games), 'ESPN’s tips got 2 of 3 right.');
  assert.equal(today.tipsLine(games.slice(0, 2)), '');
  assert.match(today.rowParts(games[1], { owner: () => 'BEN' }), /Upset/);
  assert.doesNotMatch(today.rowParts(games[0], { owner: () => 'BEN' }), /Upset/);
});

test('every owner gets the same line of games, in the order they are played', () => {
  use({ rows, chance: () => ({ home: 64, away: 36 }), games: [
    game('2', 'Utah Jazz', 'Chicago Bulls', { date: '2026-12-29T03:00:00Z' }),
    final('1', 'Miami Heat', 'Boston Celtics', 101, 99)
  ], tomorrow: [] });
  assert.deepEqual(plain(ownerGames(rows[0])).map(x => [x.team, x.state, x.chance]), [['Boston Celtics', 'lost', null], ['Utah Jazz', 'next', 36]]);
  assert.deepEqual(plain(ownerGames(rows[1])).map(x => [x.team, x.state, x.chance]), [['Miami Heat', 'won', null], ['Chicago Bulls', 'next', 64]]);
  assert.equal(legend(), 'Today’s games are under each name, with the chance of winning. The coloured bar is their wins, team by team.');
});

test('a game between two of the same owner’s teams shows both of them', () => {
  use({ rows, games: [final('1', 'Utah Jazz', 'Boston Celtics', 101, 99)], tomorrow: [] });
  assert.deepEqual(plain(ownerGames(rows[0])).map(x => x.state), ['won', 'lost']);
  assert.match(ownerLine(rows[1]), /No games today/);
  assert.equal(legend(), 'Today’s results are under each name. The coloured bar is their wins, team by team.');
});

test('a day without games shows tomorrow instead, and postponed games are left out', () => {
  use({ rows, chance: () => null, games: [game('1', 'Miami Heat', 'Utah Jazz', { status: 'POSTPONED' })], tomorrow: [game('2', 'Miami Heat', 'Boston Celtics')] });
  assert.match(legend(), /^Tomorrow’s games/);
  assert.match(ownerLine(rows[1]), /12:00/); // no chance published yet, so the start time
  use({ games: [], tomorrow: [] });
  assert.equal(legend(), '');
});

const feed = (group, stat, athletes) => ({ categories: [{ name: group, names: ['other', stat] }], athletes: athletes.map(([name, teamId, value]) => ({ athlete: { id: '7', displayName: name, teamId }, categories: [{ name: group, values: [0, value] }] })) });

test('league leaders are read from the right column and credited to the right owner', async () => {
  assert.deepEqual(leaderRows(feed('offensive', 'avgPoints', [['Star <One>', '2', 31.27], ['No Team', '999', 30]]), 'offensive', 'avgPoints'), [{ id: '7', name: 'Star <One>', team: 'Boston Celtics', value: 31.3 }]);
  assert.deepEqual(leaderRows({}, 'offensive', 'avgPoints'), []);
  const answer = async url => { const [, group, stat] = decodeURIComponent(url).match(/sort=(\w+)\.(\w+):desc/); return feed(group, stat, [['Star <One>', '2', 10]]); };
  const { leaders } = await askLeaders(answer);
  assert.deepEqual(Object.keys(leaders), ['points', 'rebounds', 'assists', 'threes', 'steals', 'blocks']);
  use({ rows, games: [], recent: [], leaders });
  const html = leadersMarkup();
  assert.match(html, /ANNA has 6 of the 6 leaders/);
  assert.match(html, /Star &lt;One&gt;/);
  await assert.rejects(askLeaders(async url => { if (/avgBlocks/.test(url)) throw new Error('refused'); return answer(url); }), /Incomplete/);
});

test('best of the day uses the latest day with results', () => {
  const at = Date.parse('2026-12-29T09:00:00Z'), best = (stat, value, name) => ({ stat, value, name, id: '1', team: 'Utah Jazz' });
  use({ rows, games: [game('9', 'Miami Heat', 'Utah Jazz', { date: '2026-12-29T10:00:00Z', best: [] })], recent: [
    final('1', 'Miami Heat', 'Utah Jazz', 1, 2, { date: '2026-12-28T01:00:00Z', best: [best('points', 30, 'A'), best('points', 41, 'B'), best('assists', 9, 'C')] }),
    final('2', 'Miami Heat', 'Utah Jazz', 1, 2, { date: '2026-12-27T01:00:00Z', best: [best('points', 60, 'Older')] })
  ] });
  const found = plain(bestOfDay(at));
  assert.equal(found.word, 'yesterday');
  assert.deepEqual(found.top.map(b => [b.label, b.name, b.value]), [['Points', 'B', 41], ['Assists', 'C', 9]]);
});

test('one refused game does not lose the others, and ESPN news keeps only ESPN links', async () => {
  const side = value => ({ homeTeam: { statistics: [{ name: 'gameProjection', value }] } });
  assert.deepEqual(await askChances(['11', '22'], async url => { if (url.includes('/22/')) throw new Error('refused'); return side(61.2); }), { chances: { 11: 61.2 } });
  await assert.rejects(askChances(['22'], async () => { throw new Error('refused'); }));
  const news = espnNews({ articles: [{ headline: 'Star ruled out', links: { web: { href: 'https://www.espn.com/nba/story/_/id/1' } } }, { headline: 'Elsewhere', links: { web: { href: 'https://example.com/x' } } }] });
  assert.deepEqual(news.map(a => [a.headline, a.category]), [['Star ruled out', 'INJURY']]);
});
