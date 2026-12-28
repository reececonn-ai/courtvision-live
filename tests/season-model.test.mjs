import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const read = f => fs.readFileSync(new URL("../public/" + f, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const html = read("index.html");
const TEAM_DATA = vm.runInNewContext(html.match(/const TEAM_DATA = (\[[\s\S]*?\n\]);/)[1]);
const content = JSON.parse(html.match(/^const defaultTeamContent = (\{.*\});?\s*$/m)[1]);
const LINES = Object.fromEntries(Object.entries(content).map(([k, v]) => [k, parseFloat(v.wins)]));
const TEAMS = TEAM_DATA.map(t => t[0]);
const OWNERS = ["ANA", "BEN", "CAL", "DEE", "EVA", "FIN"];
const close = (a, b, by, why) => assert.ok(Math.abs(a - b) <= by, `${why}: ${a} vs ${b}`);

function app() {
  const element = { innerHTML: "", textContent: "", style: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], appendChild() {}, setAttribute() {}, dataset: {} };
  const assignments = Object.fromEntries(TEAMS.map((t, i) => [t, { player: OWNERS[i % 6], amount: 5 }]));
  const context = {
    console: { warn() {}, log() {}, error() {} }, Intl, Date, Math, JSON, Float32Array, Float64Array, WeakMap, Map, Set, setTimeout: () => 0, setInterval: () => 0, clearTimeout() {}, clearInterval() {},
    TEAM_DATA, STORAGE_KEY: "x", CV_SYNC_ROOM: "test-room", localStorage: { getItem: () => null, setItem() {} },
    state: { players: OWNERS.map(name => ({ name, budget: 50, remaining: 0, teams: TEAMS.filter(t => assignments[t].player === name) })), assignments, teamContent: content, history: [], competitionSnapshots: [], tradeLedger: { banked: {}, teams: {}, events: [] } },
    document: { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, body: element, createElement: () => ({ ...element }), hidden: false },
    navigator: {}, location: { search: "" }, addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }), fetch: async () => { throw new Error("no network in tests"); },
    updateTickerForScreen() {}, closeTeamPreview() {}, openTeamPreview() {}, renderAll() {}, showScreen() {}, showScreenLocal() {}, setTicker() {}, saveState() {}, logoUrl: a => a, money: String, escapeHtml: String, escapeAttr: String, toast() {},
    reconcileState() { for (const p of context.state.players) p.teams = TEAMS.filter(t => context.state.assignments[t].player === p.name); },
  };
  context.window = context; vm.createContext(context);
  vm.runInContext(read("season-model.js"), context); vm.runInContext(read("competition.js"), context);
  return context;
}
const model = app().cvModel;
const recordsAt = share => Object.fromEntries(TEAMS.map((t, i) => { const n = Math.round(82 * share), w = Math.round(n * (LINES[t] / 82)); return [t, { w, l: n - w, margin: (LINES[t] - 41) / 2.6 }]; }));

test("fixtures: 1,230 games, 41 home and 41 away for nearly every team", () => {
  const start = model.teams({}, LINES), home = {}, away = {};
  assert.equal(start.toPlay.length, 1230);
  for (const [h, a] of start.toPlay) { home[h] = (home[h] || 0) + 1; away[a] = (away[a] || 0) + 1; assert.notEqual(h, a); }
  for (const t of TEAMS) { assert.equal(home[t] + away[t], 82, t); close(home[t], 41, 1, t + " home games"); }
});

test("projected wins always add up to the number of games", () => {
  for (const share of [0, .2, .5, .8, 1]) {
    const total = Object.values(model.teams(recordsAt(share), LINES)).reduce((s, t) => s + t.expected, 0);
    close(total, 1230, share === 1 ? 45 : 20, "at " + share);
  }
});

test("a finished season has no doubt left", () => {
  const f = model.teams(recordsAt(1), LINES);
  for (const t of TEAMS) { assert.equal(f[t].expected, f[t].w); assert.equal(f[t].variance, 0); }
  assert.deepEqual([...model.titleOdds([{ expected: 220, variance: 0, games: 410 }, { expected: 219, variance: 0, games: 410 }])], [100, 0]);
  assert.deepEqual([...model.titleOdds([{ expected: 220, variance: 0, games: 410 }, { expected: 220, variance: 0, games: 410 }])], [50, 50]);
});

test("odds are fair, repeatable and add to 100", () => {
  const even = model.titleOdds(Array.from({ length: 6 }, () => ({ expected: 205, variance: 90, games: 410 })));
  close(even.reduce((a, b) => a + b, 0), 100, 1e-6, "total");
  for (const p of even) close(p, 100 / 6, 1, "equal owners");
  const again = model.titleOdds(Array.from({ length: 6 }, () => ({ expected: 205, variance: 90, games: 410 })));
  assert.deepEqual([...again], [...even]);
});

test("one more win never lowers your title chance", () => {
  const owners = [212, 210, 208, 205, 200, 190].map(expected => ({ expected, variance: 80, games: 410 }));
  const before = model.titleOdds(owners);
  for (let i = 0; i < 6; i++) { const after = model.titleOdds(owners.map((o, k) => k === i ? { ...o, expected: o.expected + .5 } : o)); assert.ok(after[i] >= before[i]); }
});

test("a team that wins big is rated above one that scrapes by with the same record", () => {
  const r = recordsAt(.4), [a, b] = ["Boston Celtics", "Miami Heat"];
  r[a] = { w: 20, l: 13, margin: 8 }; r[b] = { w: 20, l: 13, margin: 0 };
  const lines = { ...LINES, [a]: 45, [b]: 45 }, f = model.teams(r, lines);
  assert.ok(f[a].expected > f[b].expected + 3);
  assert.ok(model.gameChance(f[a], f[b]) > .6);
  close(model.gameChance(f[a], f[a]), .57, .02, "home edge between equals");
});

test("games between two teams of one owner add no doubt", () => {
  const f = model.teams({}, LINES), pair = ["Boston Celtics", "New York Knicks"];
  assert.ok(model.squad(f, pair).variance < f[pair[0]].variance + f[pair[1]].variance);
});

test("a trade changes the future, not the past", () => {
  const c = app(), cv = c.cvCompetition, day = "2026-12-01T03:00:00Z", then = recordsAt(.2), later = recordsAt(.4);
  const totals = (records, league) => Object.fromEntries(cv.ownerSummaries(records, league).map(r => [r.name, r.w + "-" + r.l]));
  const before = totals(then, cv.leagueAt(day));
  const [x, y] = [TEAMS[0], TEAMS[1]], s = c.state, today = totals(later);
  s.tradeLedger = { banked: { ANA: { w: later[x].w, l: later[x].l }, BEN: { w: later[y].w, l: later[y].l } }, teams: { [x]: { owner: "BEN", w: later[x].w, l: later[x].l }, [y]: { owner: "ANA", w: later[y].w, l: later[y].l } },
    events: [{ id: "t", at: "2026-12-20T00:00:00Z", requester: "ANA", partner: "BEN", offeredTeam: x, requestedTeam: y, offeredRecord: later[x], requestedRecord: later[y] }] };
  s.assignments[x].player = "BEN"; s.assignments[y].player = "ANA"; c.reconcileState();
  assert.deepEqual(totals(later), today, "nobody gains or loses a win at the moment of the trade");
  assert.deepEqual(totals(then, cv.leagueAt(day)), before, "the earlier day is unchanged");
  assert.deepEqual(totals(later, cv.leagueAt("2026-12-21T00:00:00Z")), today, "rebuilding after the trade matches the live table");
});

test("missing margins are filled between known days", () => {
  const cv = app().cvCompetition, t = TEAMS[0], day = (key, w, l, extra) => ({ key, records: { [t]: { w, l, ...extra } } });
  const out = cv.withMargins([day("2026-10-22", 1, 1), day("2026-10-24", 2, 2), day("2026-10-26", 3, 3)], { teams: [t], days: { "2026-10-22": [10] } }, { [t]: { w: 5, l: 5, margin: 5 } });
  assert.equal(out[0].records[t].margin, 5);
  close(out[1].records[t].margin, 20 / 4, 1e-9, "between known points");
  close(out[2].records[t].margin, 30 / 6, 1e-9, "between known points");
});
