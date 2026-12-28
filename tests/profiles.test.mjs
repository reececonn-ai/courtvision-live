// Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { fingerprint, stamped } from '../scripts/stamp-version.mjs';

const read = file => fs.readFileSync(new URL('../public/' + file, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const html = read('index.html');
const TEAM_DATA = vm.runInNewContext(html.match(/const TEAM_DATA = (\[[\s\S]*?\n\]);/)[1]);
const plain = value => JSON.parse(JSON.stringify(value));
const element = () => ({ innerHTML: '', textContent: '', value: '', style: {}, dataset: {}, options: [], classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], setAttribute() {}, append() {}, appendChild() {} });

// The page's own scripts with no network, unless a test hands over an answer.
function app(answer = () => { throw new Error('no network in tests'); }) {
  const body = element(), owners = ['ANA', 'BEN', 'CAL', 'DEE', 'EVA', 'FIN'], teams = TEAM_DATA.map(t => t[0]).sort();
  const assignments = Object.fromEntries(teams.map((t, i) => [t, { player: owners[i % 6], amount: 5 }]));
  const context = {
    console: { warn() {}, log() {}, error() {} }, Intl, AbortSignal, AbortController, setTimeout: () => 0, setInterval: () => 0, clearTimeout() {}, clearInterval() {},
    TEAM_DATA, STORAGE_KEY: 'x', CV_SYNC_ROOM: 'test-room', localStorage: { getItem: () => null, setItem() {} }, teamByName: n => TEAM_DATA.find(t => t[0] === n),
    state: { players: owners.map(name => ({ name, budget: 50, remaining: 0, teams: teams.filter(t => assignments[t].player === name) })), assignments, teamContent: {}, history: [], competitionSnapshots: [] },
    document: { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, body, documentElement: body, createElement: element, hidden: false },
    navigator: {}, location: { search: '' }, addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
    fetch: async url => ({ ok: true, status: 200, json: async () => answer(String(url)) }),
    fetchJSON: async url => answer(String(url)),
    runPool: async (list, work) => { for (const x of list) await work(x); },
    renderAll() {}, showScreen() {}, showScreenLocal() {}, setTicker() {}, saveState() {}, updateTickerForScreen() {}, closeTeamPreview() {}, openTeamPreview() {}, logoUrl: a => a, money: String, escapeHtml: String, escapeAttr: String
  };
  context.window = context;
  vm.createContext(context);
  for (const f of ['season-model.js', 'season-results.js', 'competition.js', 'league-data.js', 'profiles.js']) vm.runInContext(read(f), context);
  return context;
}
const page = app(), { cvCompetition: comp, cvProfiles: profiles } = page, { inOrder, allTeams, gapLine, lastTen, squadFrom, injuriesFor } = profiles.math;

const side = (homeAway, id, name, score, winner) => ({ homeAway, winner, score, team: { id, displayName: name, abbreviation: name.slice(0, 3).toUpperCase() } });
const event = (id, { type = 2, note = '', score = n => String(n), state = 'post' } = {}) => ({
  id, date: '2026-12-27T01:00Z', seasonType: { type },
  competitions: [{
    date: '2026-12-27T01:00Z', notes: note ? [{ headline: note }] : [],
    status: { type: { name: state === 'post' ? 'STATUS_FINAL' : 'STATUS_IN_PROGRESS', state, completed: state === 'post', shortDetail: 'Final' } },
    competitors: [side('home', '24', 'San Antonio Spurs', score(132), true), side('away', '1', 'Atlanta Hawks', score(96), false)]
  }]
});

test('scores are read from both of ESPN’s formats', () => {
  for (const score of [n => String(n), n => ({ value: n, displayValue: String(n) })]) {
    const [g] = comp.parseScoreboard({ events: [event('1', { score })] }, true);
    assert.deepEqual([g.homeScore, g.awayScore, g.status], [132, 96, 'FINAL']);
  }
});

test('the NBA Cup final is left out, because it does not count in the standings', () => {
  const games = comp.parseScoreboard({ events: [event('1'), event('2', { note: 'NBA Cup Championship' })] }, true);
  assert.deepEqual(plain(games.map(g => g.id)), ['1']);
});

const team = (name, w, l, extra = {}) => ({ name, w, l, last10: { w: 6, l: 4 }, margin: 1, ...extra });
const owner = (name, winPct, w, l, teams = []) => ({ name, winPct, w, l, projected: 200, teams });

test('owners are in table order and the gaps are to the people either side', () => {
  const rows = inOrder([owner('CAL', 50, 50, 50), owner('ANA', 60, 60, 40), owner('BEN', 59, 59, 41)]);
  assert.deepEqual(plain(rows.map(r => r.name)), ['ANA', 'BEN', 'CAL']);
  assert.equal(gapLine(rows, 0), '1.0 point ahead of BEN on win %.');
  assert.equal(gapLine(rows, 1), '1.0 point behind ANA, 9.0 points ahead of CAL on win %.');
  assert.equal(gapLine(inOrder([owner('ANA', 50, 5, 5), owner('BEN', 50, 4, 4)]), 0), 'Level with BEN.');
});

test('teams are ranked by win % and last 10s add up', () => {
  const teams = [team('Miami Heat', 10, 10), team('Boston Celtics', 9, 1), team('Utah Jazz', 0, 0, { last10: null })];
  assert.deepEqual(plain(allTeams([owner('ANA', 50, 19, 11, teams)]).map(t => t.name).slice(0, 2)), ['Boston Celtics', 'Miami Heat']);
  assert.deepEqual(plain(lastTen(teams)), { w: 12, l: 8 });
  assert.equal(lastTen([team('Utah Jazz', 0, 0, { last10: null })]), null);
});

test('a team’s players are its current roster, with averages and injuries', () => {
  const stats = { results: [{ name: 'game', leaders: [
    { athlete: { id: '1', displayName: 'Star Player' }, statistics: [{ stats: [{ name: 'gamesPlayed', value: 20 }, { name: 'avgPoints', value: 28.44 }, { name: 'avgRebounds', value: 5 }, { name: 'avgAssists', value: 7 }] }] },
    { athlete: { id: '9', displayName: 'Traded Player' }, statistics: [{ stats: [{ name: 'gamesPlayed', value: 12 }, { name: 'avgPoints', value: 30 }] }] }
  ] }] };
  const roster = { athletes: [{ id: '1', displayName: 'Star Player', position: { abbreviation: 'G' } }, { id: '2', displayName: 'New Player', position: { abbreviation: 'C' } }] };
  const list = injuriesFor({ injuries: [{ displayName: 'Boston Celtics', injuries: [{ status: 'Out', athlete: { displayName: 'Star Player' } }, { status: 'Out', athlete: {} }] }] }, 'Boston Celtics');
  assert.equal(list.length, 1);
  const squad = squadFrom(stats, roster, list);
  assert.deepEqual(plain(squad.map(p => [p.name, p.points, p.games, p.status || ''])), [['Star Player', 28.44, 20, 'Out'], ['New Player', null, 0, '']]);
  // Without a roster the averages still show, rather than nobody.
  assert.equal(squadFrom(stats, null, []).length, 2);
});

test('old "day to day" notes are dropped, but anyone still out is kept', () => {
  const ago = days => new Date(Date.now() - days * 86400000).toISOString(), who = displayName => ({ displayName });
  const list = injuriesFor({ injuries: [{ displayName: 'Miami Heat', injuries: [
    { status: 'Day-To-Day', date: ago(1), athlete: who('Sore Ankle') },
    { status: 'Day-To-Day', date: ago(30), athlete: who('Back Playing') },
    { status: 'Day-To-Day', date: ago(2), athlete: who('Old News'), shortComment: 'Scored eight in a preseason loss.' },
    { status: 'Out', date: ago(60), athlete: who('Long Term') }
  ] }] }, 'Miami Heat');
  assert.deepEqual(plain(list.map(x => x.athlete.displayName)), ['Sore Ankle', 'Long Term']);
});

test('a failed request keeps the games already on the page', async () => {
  let down = false;
  const today = new Date(); today.setUTCMinutes(0, 0, 0);
  const live = event('77', { state: 'in' }); live.date = live.competitions[0].date = today.toISOString();
  const p = app(url => { if (down || !/scoreboard/.test(url)) throw new Error('offline'); return { events: [live] }; });
  await p.refreshCompetitionBoard(true);
  assert.equal(p.cvCompetition.todayGames().length, 1);
  down = true;
  await p.refreshCompetitionBoard(true);
  assert.equal(p.cvCompetition.todayGames().length, 1);
});

test('version.txt matches this release, so open phones update themselves', () => {
  assert.equal(stamped(), fingerprint(), 'index.html changed: run "npm run stamp"');
});

test('every file the page asks for exists', () => {
  for (const [, file] of html.matchAll(/(?:src|href)="\/?([\w.-]+\.(?:js|css|png|webmanifest))(?:\?v=[\w.]+)?"/g)) assert.ok(fs.existsSync(new URL('../public/' + file, import.meta.url)), file);
  const manifest = JSON.parse(read('manifest.webmanifest'));
  for (const icon of manifest.icons) assert.ok(fs.existsSync(new URL('../public' + icon.src, import.meta.url)), icon.src);
});
