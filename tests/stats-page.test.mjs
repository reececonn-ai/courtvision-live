// Run with: npm test
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const read = f => fs.readFileSync(new URL("../public/" + f, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const html = read("index.html");
const TEAM_DATA = vm.runInNewContext(html.match(/const TEAM_DATA = (\[[\s\S]*?\n\]);/)[1]);
const content = JSON.parse(html.match(/^const defaultTeamContent = (\{.*\});?\s*$/m)[1]);
const TEAMS = TEAM_DATA.map(t => t[0]).sort();
const OWNERS = ["ANA", "BEN", "CAL", "DEE", "EVA", "FIN"];
const plain = x => JSON.parse(JSON.stringify(x));

function app() {
  const element = { innerHTML: "", textContent: "", style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], append() {}, setAttribute() {}, remove() {} };
  const assignments = Object.fromEntries(TEAMS.map((t, i) => [t, { player: OWNERS[i % 6], amount: 3 + i % 9 }]));
  const context = {
    console: { warn() {}, log() {}, error() {} }, Intl, Date, Math, JSON, Float32Array, Float64Array, WeakMap, Map, Set, setTimeout: () => 0, setInterval: () => 0, clearTimeout() {}, clearInterval() {},
    TEAM_DATA, STORAGE_KEY: "x", CV_SYNC_ROOM: "test-room", localStorage: { getItem: () => null, setItem() {} }, teamByName: n => TEAM_DATA.find(t => t[0] === n),
    state: { players: OWNERS.map(name => ({ name, budget: 50, remaining: 0, teams: TEAMS.filter(t => assignments[t].player === name) })), assignments, teamContent: content, history: [], competitionSnapshots: [], tradeLedger: { banked: {}, teams: {}, events: [] } },
    document: { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, body: element, createElement: () => ({ ...element }), hidden: false },
    navigator: {}, location: { search: "" }, addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }), fetch: async () => { throw new Error("no network in tests"); },
    updateTickerForScreen() {}, closeTeamPreview() {}, openTeamPreview() {}, renderAll() {}, showScreen() {}, showScreenLocal() {}, setTicker() {}, saveState() {}, logoUrl: a => a, money: String, escapeHtml: String, escapeAttr: String, toast() {}, reconcileState() {},
  };
  context.window = context; vm.createContext(context);
  for (const f of ["season-model.js", "season-results.js", "competition.js", "nerd-studio.js"]) vm.runInContext(read(f), context);
  return context;
}
const page = app(), { cvResults: results, cvModel: model } = page;
const FIXTURES = model.fixtures.map(([h, a]) => [TEAMS[h], TEAMS[a]]);

// A made-up season: real fixtures, invented scores, saved once a day like the site does.
function season(count, { digits = 4, skip = () => false } = {}) {
  let seed = 7; const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const table = Object.fromEntries(TEAMS.map(t => [t, { w: 0, l: 0, points: 0 }])), truth = [], days = [], busy = new Set(); let n = 0;
  const key = () => new Date(Date.UTC(2026, 9, 21 + n)).toISOString().slice(0, 10);
  const save = () => { if (!skip(n)) days.push({ key: key(), records: Object.fromEntries(TEAMS.map(t => { const r = table[t], g = r.w + r.l; return [t, { w: r.w, l: r.l, margin: g ? Number((r.points / g).toFixed(digits)) : undefined }]; })) }); };
  for (const [home, away] of FIXTURES.slice(0, count)) {
    if (busy.has(home) || busy.has(away)) { save(); n++; busy.clear(); }
    busy.add(home); busy.add(away);
    const margin = (random() < .55 ? 1 : -1) * (1 + Math.floor(random() * 28));
    for (const [t, m] of [[home, margin], [away, -margin]]) { table[t][m > 0 ? "w" : "l"]++; table[t].points += m; }
    truth.push({ day: key(), home, away, homeWon: margin > 0, margin: Math.abs(margin) });
  }
  save();
  return { days, truth, table };
}
const build = (s, extra = {}) => results.build({ days: s.days, names: TEAMS, fixtures: FIXTURES, assignments: page.state.assignments, events: [], ...extra });
const bare = g => ({ day: g.day, home: g.home, away: g.away, homeWon: g.homeWon, margin: g.margin });
const order = (a, b) => (a.day + a.home).localeCompare(b.day + b.home);

test("every result comes back exactly from the daily saves", () => {
  const s = season(900), r = build(s);
  assert.equal(r.complete, true);
  assert.deepEqual(plain(r.games.map(bare)).sort(order), s.truth.sort(order));
});

test("owner and team records add up to the standings", () => {
  const s = season(600), r = build(s), owners = results.ownerStats(r.games, OWNERS), teams = results.teamStats(r.games, TEAMS);
  for (const t of TEAMS) assert.deepEqual([teams[t].home.w + teams[t].away.w, teams[t].home.l + teams[t].away.l], [s.table[t].w, s.table[t].l], t);
  for (const o of OWNERS) {
    const mine = TEAMS.filter(t => page.state.assignments[t].player === o);
    assert.equal(owners[o].home.w + owners[o].away.w, mine.reduce((n, t) => n + s.table[t].w, 0), o);
    for (const p of OWNERS) if (p !== o) assert.equal(owners[o].against[p].w, owners[p].against[o].l);
  }
});

test("a missed day, late points and rounded margins never lose a result", () => {
  const missed = season(400, { skip: n => n === 12 }), r = build(missed);
  assert.ok(r.games.length >= 390);
  // The win shows up before the points do, then a second save puts it right.
  const s = season(300), last = s.days.at(-1), before = s.days.at(-2), stale = { key: last.key, records: Object.fromEntries(TEAMS.map(t => [t, { ...last.records[t], margin: before.records[t].margin * (before.records[t].w + before.records[t].l) / (last.records[t].w + last.records[t].l) }])) };
  assert.deepEqual(plain(build({ days: [...s.days.slice(0, -1), stale, last] }).games.map(bare)).sort(order), s.truth.sort(order));
  // One decimal place is not enough to pair games by margin. Real scores settle it.
  const rough = season(300, { digits: 1 }), today = rough.days.at(-1).key, finals = rough.truth.filter(g => g.day === today).map(g => ({ day: g.day, home: g.home, away: g.away, homeScore: g.homeWon ? 100 + g.margin : 100, awayScore: g.homeWon ? 100 : 100 + g.margin }));
  const fixed = build(rough, { finals });
  assert.equal(fixed.games.length, 300);
  assert.deepEqual(plain(fixed.games.filter(g => g.day === today).map(bare)).sort(order), rough.truth.filter(g => g.day === today).sort(order));
});

test("results before a trade stay with the old owner", () => {
  const s = season(600), [a, b] = [TEAMS[0], TEAMS[1]], half = s.days[Math.floor(s.days.length / 2)].records;
  const now = { ...page.state.assignments, [a]: { player: "BEN" }, [b]: { player: "ANA" } };
  const r = build(s, { assignments: now, events: [{ at: "2026-12-01T00:00:00Z", requester: "ANA", partner: "BEN", offeredTeam: a, requestedTeam: b, offeredRecord: half[a], requestedRecord: half[b] }] });
  const mine = r.games.filter(g => g.home === a || g.away === a).map(g => g.home === a ? g.homeOwner : g.awayOwner), played = half[a].w + half[a].l;
  assert.deepEqual(plain(mine), plain(mine.map((_, i) => i < played ? "ANA" : "BEN")));
});

test("runs are counted properly", () => {
  const list = "WWLWWWLLLLW".split("").map((x, i) => ({ day: "d" + i, won: x === "W" }));
  assert.deepEqual(plain(results.longestRun(list, true)), { n: 3, from: "d3", to: "d5", live: false });
  assert.deepEqual(plain(results.longestRun(list, false)), { n: 4, from: "d6", to: "d9", live: false });
});

test("finishing places agree with the title odds and add to 100", () => {
  const owners = [212, 210, 208, 205, 200, 190].map(expected => ({ expected, variance: 80, games: 410 })), odds = model.titleOdds(owners), { places, mark } = model.finishOdds(owners);
  places.forEach((row, i) => { assert.ok(Math.abs(row[0] - odds[i]) < 1e-6); assert.ok(Math.abs(row.reduce((a, b) => a + b, 0) - 100) < 1e-6); });
  for (let p = 0; p < 6; p++) assert.ok(Math.abs(places.reduce((n, row) => n + row[p], 0) - 100) < 1e-6);
  assert.ok(mark > 212 / 410 && mark < .56);
  const level = model.finishOdds([{ expected: 220, variance: 0, games: 410 }, { expected: 220, variance: 0, games: 410 }]);
  assert.deepEqual(plain(level.places), [[50, 50], [50, 50]]);
});

function rowsAt(count) {
  const s = season(count), records = Object.fromEntries(TEAMS.map(t => { const r = s.table[t], n = r.w + r.l; return [t, { w: r.w, l: r.l, margin: n ? r.points / n : 0 }]; }));
  return { records, rows: page.cvCompetition.calculateProbabilities(page.cvCompetition.ownerSummaries(records)) };
}

test("a pretend trade moves only the games to come, and changes nothing real", () => {
  const { records, rows } = rowsAt(500), m = page.cvCompetition.forecast(records), { swapTeams } = page.cvNerdStudio.math, before = JSON.stringify(page.state.assignments);
  const [a, b] = [rows[0].teams[0].name, rows[1].teams[0].name], swap = swapTeams(rows, m, a, b), total = list => list.reduce((n, r) => n + r.projected, 0);
  assert.ok(Math.abs(total(swap.rows) - total(rows)) < 1e-6);
  const gain = (m[b].expected - m[b].w) - (m[a].expected - m[a].w), changed = swap.rows.find(r => r.name === rows[0].name);
  assert.ok(Math.abs(changed.projected - rows[0].projected - gain) < 1e-6);
  assert.equal(changed.w, rows[0].w);
  assert.equal(swapTeams(rows, m, a, a), null);
  assert.equal(JSON.stringify(page.state.assignments), before);
});

test("both results of a game balance out to today's odds", () => {
  const { records, rows } = rowsAt(500), [home, away] = [rows[0].teams[0].name, rows[1].teams[0].name], c = page.cvCompetition;
  const [x] = page.cvNerdStudio.math.swings(rows, records, [{ home, away }], r => c.calculateProbabilities(c.ownerSummaries(r)));
  for (const side of ["home", "away"]) assert.ok(Math.abs(x.change.reduce((n, o) => n + o[side], 0)) < 1e-6);
  assert.ok(x.change.find(o => o.name === rows[0].name).home > 0 && x.change.find(o => o.name === rows[1].name).away > 0);
});

test("every page draws cleanly before, during and after the season", () => {
  for (const count of [0, 60, 600, 1230]) {
    const { rows } = rowsAt(count), T = page.cvNerdStudio._test;
    T.gather(rows, [], [], true);
    for (const tab of ["race", "owners", "teams", "draft", "whatif"]) {
      const out = T.html(tab);
      assert.ok(out.includes("nx-card"), tab + " is empty at " + count);
      assert.doesNotMatch(out.replace(/<[^>]*>/g, " "), /NaN|undefined|Infinity|null|\[object/, tab + " at " + count + " games");
    }
  }
});
