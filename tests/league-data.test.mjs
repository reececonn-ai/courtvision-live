// Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { askHighlights, homeChance, leagueTable, mergeHighlights, parseHighlights, playersOut, rssNews, TEAM_IDS } from '../public/nba-feeds.js';

const read = file => fs.readFileSync(new URL('../public/' + file, import.meta.url), 'utf8');
const quiet = { addEventListener() {}, getElementById: () => null, body: { classList: { contains: () => false } } };
const context = { console, URLSearchParams, Intl, document: quiet, queueMicrotask, addEventListener() {}, dispatchEvent() {}, Event: class {} };
context.window = context;
vm.createContext(context);
vm.runInContext('var TEAM_DATA=' + read('index.html').match(/const TEAM_DATA\s*=\s*(\[[\s\S]*?\]);/)[1], context);
for (const file of ['league-data.js', 'nba-news.js']) vm.runInContext(read(file), context);
const data = context.cvLeagueData, { mixChance, missing, espnTotal, rankOf } = data.math, news = context.cvNews;
const plain = value => JSON.parse(JSON.stringify(value));

const entry = (id, title, published = '2026-12-28T03:49:52+00:00') => `<entry><yt:videoId>${id}</yt:videoId><title>${title}</title><published>${published}</published></entry>`;

test('every ESPN team number matches a team in the app', () => {
  assert.deepEqual(Object.values(TEAM_IDS).sort(), Array.from(context.TEAM_DATA, t => t[0]).sort());
});

test('full-game highlights are matched to the right teams and day', () => {
  const videos = parseHighlights(
    entry('aaaaaaaaaa1', 'TRAIL BLAZERS at PISTONS | FULL GAME HIGHLIGHTS | December 27, 2026') +
    entry('aaaaaaaaaa2', '76ERS at CLIPPERS | FULL GAME HIGHLIGHTS | December 27, 2026') +
    entry('aaaaaaaaaa3', 'NBA&#39;s Nightly Recap | December 26, 2026') +
    entry('aaaaaaaaaa4', 'Steph Curry drains the deep three') +
    entry('aaaaaaaaaa5', 'TEAM STARS at TEAM STRIPES | FULL GAME HIGHLIGHTS | December 27, 2026'));
  assert.deepEqual(videos.map(v => [v.kind, v.away, v.home, v.day]), [
    ['game', 'Portland Trail Blazers', 'Detroit Pistons', '2026-12-27'],
    ['game', 'Philadelphia 76ers', 'LA Clippers', '2026-12-27'],
    ['recap', undefined, undefined, '2026-12-26']
  ]);
  data.use({ videos });
  // 03:00 UTC on the 28th is still the evening of the 27th in the United States.
  assert.match(data.videoFor({ away: 'Portland Trail Blazers', home: 'Detroit Pistons', date: '2026-12-28T00:00:00Z' }), /v=aaaaaaaaaa1$/);
  assert.equal(data.videoFor({ away: 'Detroit Pistons', home: 'Portland Trail Blazers', date: '2026-12-28T00:00:00Z' }), null);
  assert.equal(data.videoFor({ away: 'Portland Trail Blazers', home: 'Detroit Pistons', date: '2026-12-29T00:00:00Z' }), null);
});

test('a refused highlights request is tried again, and saved videos stay up if it fails', async () => {
  const saved = [{ id: 'aaaaaaaaaaa', kind: 'recap', published: new Date(Date.now() - 86400000).toISOString() }], feed = '<feed></feed>';
  const answers = list => { let n = 0; const get = async () => { const x = list[Math.min(n++, list.length - 1)]; if (x instanceof Error) throw x; return x; }; get.count = () => n; return get; };
  const once = answers([new Error('HTTP 503'), feed]);
  assert.equal((await askHighlights(saved, once)).length, 1);
  assert.equal(once.count(), 2);
  assert.equal((await askHighlights(saved, answers([new Error('HTTP 503')]))).length, 1);
  await assert.rejects(askHighlights(null, answers([new Error('HTTP 503')])), /503/);
  const slow = answers([new Error('timed out')]);
  assert.equal((await askHighlights(saved, slow)).length, 1);
  assert.equal(slow.count(), 1); // a slow answer is not worth waiting for twice
});

test('older highlights are kept for a week, without repeats', () => {
  const now = Date.parse('2026-12-28T06:00:00Z'), video = (id, published) => ({ id, published, kind: 'game' });
  const merged = mergeHighlights([video('old', '2026-12-10T00:00:00Z'), video('b', '2026-12-26T00:00:00Z')], [video('b', '2026-12-26T00:00:00Z'), video('c', '2026-12-28T00:00:00Z')], now);
  assert.deepEqual(merged.map(v => v.id), ['c', 'b']);
  assert.equal(mergeHighlights(null, [], now).length, 0);
});

test('ESPN chances are read for the home team, whichever side is filled in', () => {
  const side = value => ({ statistics: [{ name: 'gameProjection', value }] });
  assert.equal(homeChance({ homeTeam: side(69.2), awayTeam: side(30.8) }), 69.2);
  assert.equal(homeChance({ homeTeam: {}, awayTeam: side(34.1) }), 65.9);
  assert.equal(homeChance({ homeTeam: {}, awayTeam: {} }), null);
  assert.equal(homeChance(null), null);
});

test('mixed win chances sit between the two forecasts and never break', () => {
  const mixed = mixChance(.4, .7);
  assert.ok(mixed > .55 && mixed < .7);
  assert.ok(Math.abs(mixChance(.6, .7) + mixChance(.4, .3) - 1) < 1e-9, 'both teams must add up to 100%');
  assert.equal(mixChance(.4, NaN), .4);
  assert.equal(mixChance(NaN, .7), .7);
});

test('league ratings come out per 100 possessions', () => {
  const offence = ['avgPoints', 'avgFieldGoalsMade', 'avgFieldGoalsAttempted', 'avgThreePointFieldGoalsMade', 'avgFreeThrowsAttempted', 'avgTurnovers', 'avgOffensiveRebounds'];
  const table = leagueTable({
    categories: [{ name: 'general', names: ['gamesPlayed'] }, { name: 'offensive', names: offence }, { name: 'defensive', names: ['avgDefensiveRebounds'] }],
    teams: [{ team: { id: '25' }, categories: [
      { name: 'general', displayName: 'Own General', values: [31] },
      { name: 'offensive', displayName: 'Own Offensive', values: [120, 44, 90, 12, 22, 12, 11] }, { name: 'offensive', displayName: 'Opponent Offensive', values: [108, 40, 88, 12, 20, 15, 10] },
      { name: 'defensive', displayName: 'Own Defensive', values: [34] }, { name: 'defensive', displayName: 'Opponent Defensive', values: [32] }
    ] }]
  }, { categories: [{ name: 'projections', names: ['projectedw', 'probmakeplayoffs'] }], teams: [{ team: { id: '25' }, categories: [{ name: 'projections', values: [48.77, 90.4] }] }, { team: { id: '999' }, categories: [] }] });
  const okc = table['Oklahoma City Thunder'];
  assert.deepEqual(Object.keys(table), ['Oklahoma City Thunder']);
  assert.ok(okc.pace > 95 && okc.pace < 103, 'pace ' + okc.pace);
  assert.ok(Math.abs(okc.attack / okc.defence - 120 / 108) < .002);
  assert.equal(okc.espnWins, 48.8);
  assert.deepEqual(leagueTable(null, undefined), {});
});

test('only players listed as out are kept, with this season’s averages', () => {
  const player = (fullName, proTeamId, injuryStatus, stats) => ({ player: { fullName, proTeamId, injuryStatus, stats } });
  const list = playersOut({ players: [
    player('Star Player', 24, 'OUT', [{ id: '002027', statSourceId: 0, stats: { 40: 957, 42: 30 }, averageStats: { 0: 31.93 } }]),
    player('Not Played', 9, 'OUT', []), player('Playing', 9, 'ACTIVE', []), player('Free Agent', 0, 'OUT', [])
  ] });
  assert.deepEqual(list, [{ name: 'Star Player', team: 'San Antonio Spurs', games: 30, points: 31.9, minutes: 31.9 }, { name: 'Not Played', team: 'Golden State Warriors', games: 0, points: 0, minutes: 0 }]);
});

test('an owner’s missing players count regulars on their own teams only', () => {
  const out = [
    { name: 'A Star', team: 'San Antonio Spurs', games: 30, points: 31.9, minutes: 32 }, { name: 'B Bench', team: 'San Antonio Spurs', games: 20, points: 3, minutes: 9 },
    { name: 'C Hurt', team: 'San Antonio Spurs', games: 0, points: 0, minutes: 0 }, { name: 'D Other', team: 'Utah Jazz', games: 30, points: 25, minutes: 34 }
  ];
  const m = missing(['San Antonio Spurs'], out);
  assert.deepEqual(plain(m.regulars.map(p => p.name)), ['A Star']);
  assert.deepEqual(plain(m.waiting.map(p => p.name)), ['C Hurt']);
  assert.equal(m.points, 31.9);
});

test('ESPN’s owner total keeps wins that were banked before a trade', () => {
  const teams = { X: { espnWins: 50 }, Y: { espnWins: 30 } };
  // 12 wins banked from a traded team, plus 10 of X's 20 wins earned since it arrived.
  assert.equal(espnTotal({ w: 22, teams: [{ name: 'X', w: 20 }] }, teams), 52);
  assert.equal(espnTotal({ w: 5, teams: [{ name: 'Missing', w: 5 }] }, teams), null);
});

test('ranks put the best defence first even though it is the lowest number', () => {
  const teams = { A: { attack: 120, defence: 105 }, B: { attack: 110, defence: 115 }, C: { attack: 115, defence: 110 } };
  assert.equal(rankOf('A', 'attack', false, teams).rank, 1);
  assert.equal(rankOf('A', 'defence', true, teams).rank, 1);
  assert.equal(rankOf('B', 'defence', true, teams).rank, 3);
});

test('a story that names only an injured player finds the right team', () => {
  data.use({ out: [{ name: 'Cade Cunningham', team: 'Detroit Pistons' }, { name: 'Luka Dončić', team: 'Los Angeles Lakers' }, { name: 'Jaime Jaquez Jr.', team: 'Miami Heat' }] });
  const about = headline => Array.from(news.relatedTeams({ headline }), t => t[0]);
  assert.deepEqual(about('Cade Cunningham Out At Least Two More Weeks'), ['Detroit Pistons']);
  assert.deepEqual(about('Luka Doncic To Miss Christmas Game Vs. 76ers With Thigh Contusion'), ['Los Angeles Lakers']);
  assert.deepEqual(about('Jaime Jaquez Jr Out Against Hawks With Sprained Ankle'), ['Miami Heat']);
  assert.deepEqual(about('Somebody Else Signs New Shoe Deal'), []);
});

test('headlines are not mistaken for news that did not happen', () => {
  const kind = headline => news.newsKind({ headline });
  assert.equal(kind('Josh Hart Hopes For Extension With Knicks'), null);
  assert.equal(kind('Ausar Thompson To Play Some Center While Pistons Deal With Frontcourt Injuries'), null);
  assert.equal(kind('DeMar DeRozan Away From Nuggets As Trade Or Release Explored'), 'RUMOUR');
  assert.equal(kind('Donte DiVincenzo Returning On Christmas From Achilles Tear'), 'BACK IN ACTION');
  assert.equal(kind('LeBron James to play tonight'), 'BACK IN ACTION');
  assert.equal(kind('Cade Cunningham Out At Least Two More Weeks'), 'INJURY');
});

test('news feeds keep only links to the site they came from', () => {
  const item = url => `<item><title>Dončić &amp; co</title><link>${url}</link><description>&lt;p&gt;Hurt&apos;s &lt;b&gt;bad&lt;/b&gt;&lt;/p&gt;</description><pubDate>Mon, 28 Dec 2026 01:00:00 GMT</pubDate></item>`;
  const list = rssNews(item('https://basketball.realgm.com/wiretap/1/x') + item('https://evil.example/wiretap/1/x'), 'RealGM', /^https:\/\/basketball\.realgm\.com\/wiretap\/\d+\//i);
  assert.equal(list.length, 1);
  assert.equal(list[0].headline, 'Dončić & co');
  assert.equal(list[0].summary, "Hurt's bad");
});
