// Runs the real browser sync code on several pretend phones against the real
// server code, with storage in memory. Nothing here touches the live league.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { DraftRoom, saveProblem } from "../src/worker.js";

const html = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const syncCode = html.slice(html.indexOf('const CV_SYNC_SCHEMA='), html.indexOf("let draftActionLocked=false;"))
  + html.slice(html.indexOf("function cvTakeServerState("), html.indexOf("function saveState(){"));
const tradesCode = fs.readFileSync(new URL("../public/trades.js", import.meta.url), "utf8");
const TEAMS = Array.from({ length: 30 }, (_, i) => "Team " + (i + 1));
const OWNERS = ["ANA", "BEN", "CAL", "DEE", "EVA", "FIN"];
const ROOM = "draft-4e6u6d5p46";
const wait = ms => new Promise(r => setTimeout(r, ms));

function memoryStorage() {
  const map = new Map(), copy = v => v === undefined ? undefined : structuredClone(v);
  return {
    map, alarm: null,
    get: async k => copy(map.get(k)),
    put: async (k, v) => { map.set(k, copy(v)); },
    delete: async keys => { for (const k of [].concat(keys)) map.delete(k); },
    list: async ({ prefix = "" } = {}) => new Map([...map].filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k, copy(v)])),
    getAlarm: async () => 1, setAlarm: async () => {},
  };
}

function makeServer() {
  const storage = memoryStorage(), sockets = new Set(), stats = { puts: 0 };
  const room = new DraftRoom({ storage, getWebSockets: () => [...sockets] });
  // Durable Objects handle one request at a time while storage is busy.
  let queue = Promise.resolve();
  const call = (method, path = "", body) => {
    if (method === "PUT") stats.puts++;
    const run = async () => {
      const res = await room.fetch(new Request("https://x.test/api/rooms/" + ROOM + path, {
        method, headers: { "x-courtvision-room": ROOM, "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      }));
      return { status: res.status, ok: res.ok, data: await res.json() };
    };
    return (queue = queue.then(run, run));
  };
  return { storage, sockets, stats, call };
}

function league(players = OWNERS) {
  const assignments = Object.fromEntries(TEAMS.map((t, i) => [t, { player: players[i % 6], amount: 5, barrel: false }]));
  return {
    players: players.map(name => ({ name, budget: 50, remaining: 25, teams: TEAMS.filter(t => assignments[t].player === name) })),
    teamCap: 5, available: [], passed: [], assignments, history: ["drafted"], lastAction: "done", tradeProposals: [],
    tradeLedger: { banked: {}, teams: {}, events: [] },
  };
}
const blank = () => ({
  players: OWNERS.map((_, i) => ({ name: "Player " + (i + 1), budget: 50, remaining: 50, teams: [] })),
  teamCap: 5, available: [...TEAMS], passed: [], assignments: {}, history: [], tradeProposals: [], tradeLedger: { banked: {}, teams: {}, events: [] },
});

function makePhone(server, name, start = blank()) {
  const phone = { online: true, notices: [], loseReplies: 0, failNext: 0 };
  const store = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
  const doc = { hidden: false, body: { classList: { contains: () => true } }, querySelector: () => null, addEventListener() {}, getElementById: id => id === "toast" ? {} : null };
  class Socket {
    constructor() { this.readyState = 0; this.on = {}; this.sent = m => { if (phone.online) queueMicrotask(() => this.on.message?.({ data: m })); };
      this.entry = { send: this.sent };
      setTimeout(async () => { if (!phone.online) { this.readyState = 3; this.on.close?.(); return; }
        this.readyState = 1; server.sockets.add(this.entry); this.on.open?.();
        const { data } = await server.call("GET"); this.sent(JSON.stringify({ type: "state", state: data.state })); }, 1); }
    addEventListener(t, f) { this.on[t] = f; }
    close() { this.readyState = 3; server.sockets.delete(this.entry); this.on.close?.(); }
  }
  const context = {
    console: { warn() {}, log() {} }, state: structuredClone(start), currentTeam: null, spinning: false, wheelRotation: 0,
    STORAGE_KEY: "league", localStorage: store(), sessionStorage: store(), crypto: globalThis.crypto, document: doc,
    location: { search: "?room=" + ROOM, href: "https://x.test/?room=" + ROOM, protocol: "https:", host: "x.test" },
    history: { replaceState() {} }, WebSocket: Socket, URL, URLSearchParams, AbortSignal, Event, setTimeout, clearTimeout, queueMicrotask,
    toast: m => phone.notices.push(m), renderAll() {}, updateRoomConnection() {}, showScreenLocal() {}, drawWheel() {}, renderBarrel() {}, showReveal() {},
    reconcileState() { const s = context.state; for (const p of s.players) p.teams = TEAMS.filter(t => s.assignments[t]?.player === p.name); },
    fetch: async (url, options = {}) => {
      if (!phone.online || phone.failNext-- > 0) throw new TypeError("offline");
      phone.failNext = Math.max(0, phone.failNext);
      const path = String(url).split(ROOM)[1] || "";
      const res = await server.call(options.method || "GET", path, options.body ? JSON.parse(options.body) : undefined);
      if (options.method === "PUT" && phone.loseReplies > 0) { phone.loseReplies--; throw new TypeError("reply lost"); }
      return { ok: res.ok, status: res.status, json: async () => structuredClone(res.data) };
    },
  };
  context.window = context; context.globalThis = context; context.addEventListener = () => {}; context.dispatchEvent = () => {};
  vm.createContext(context);
  vm.runInContext(syncCode + "\nObject.assign(globalThis,{cvStartSync,cvPushNow,cvCommit,persist,cvSharedKey,cvReady:()=>cvSyncReady,cvRename:r=>cvPendingRenames.push(...r),cvReset:()=>{cvAllowReset=true},cvSettle:async()=>{while(cvSyncInFlight||cvSyncTimer){await cvSyncInFlight;await new Promise(r=>setTimeout(r,15))}}});", context);
  return Object.assign(phone, { name, context, get state() { return context.state; } });
}

async function seeded(names = OWNERS) {
  const server = makeServer();
  const first = await server.call("PUT", "", { baseVersion: 1, state: { sharedSnapshot: { schema: "courtvision-old-ui-v1", rev: 1, origin: "seed", draft: { ...league(names), competitionSnapshots: [{ key: "2026-11-01", rows: names.map((name, i) => ({ name, rank: i + 1 })) }] } } } });
  assert.equal(first.status, 200);
  server.stats.puts = 0;
  return server;
}
const saved = async server => (await server.call("GET")).data.state.sharedSnapshot.draft;
async function join(server, ...names) {
  const phones = names.map(n => makePhone(server, n));
  await Promise.all(phones.map(p => p.context.cvStartSync()));
  await wait(10);
  return phones;
}

test("a new phone whose first load fails never overwrites the draft", async () => {
  const server = await seeded();
  const phone = makePhone(server, "new");
  phone.failNext = 1;
  phone.context.cvStartSync();
  phone.context.persist();
  await wait(20);
  assert.equal(Object.keys((await saved(server)).assignments).length, 30);
  assert.equal(server.stats.puts, 0, "nothing may be sent before the league has loaded");
  await wait(120);
  assert.equal(Object.keys(phone.state.assignments).length, 30, "it catches up by itself");
});

test("opening and refreshing the page saves nothing", async () => {
  const server = await seeded();
  const phones = await join(server, "a", "b", "c");
  for (const p of phones) { for (let i = 0; i < 5; i++) p.context.persist(); await p.context.cvSettle(); }
  assert.equal(server.stats.puts, 0);
});

test("an out-of-date phone cannot undo a trade", async () => {
  const server = await seeded();
  const [fresh, stale] = await join(server, "fresh", "stale");
  stale.online = false;
  fresh.state.assignments["Team 1"].player = "BEN"; fresh.state.assignments["Team 2"].player = "ANA";
  assert.equal(await fresh.context.cvPushNow(), "saved");
  await wait(5);
  stale.online = true;
  stale.state.lastAction = "something small";
  assert.equal(await stale.context.cvPushNow(), "conflict");
  const now = await saved(server);
  assert.equal(now.assignments["Team 1"].player, "BEN");
  assert.equal(stale.state.assignments["Team 1"].player, "BEN", "the old phone loads the trade");
  assert.ok(stale.notices.some(n => /changed the league first/.test(n)), "and the person is told");
});

test("pages opened before this update can look but not save", async () => {
  const server = await seeded();
  const old = await server.call("PUT", "", { state: { sharedSnapshot: { schema: "courtvision-old-ui-v1", rev: 9e15, origin: "old", draft: blank() } } });
  assert.equal(old.status, 409);
  assert.equal(Object.keys((await saved(server)).assignments).length, 30);
});

test("six people voting at once all count, and the trade happens once", async () => {
  const server = await seeded();
  const phones = await join(server, ...OWNERS);
  const records = Object.fromEntries(TEAMS.map((t, i) => [t, { w: 10 + i, l: 5 }]));
  let trades = 0;
  for (const p of phones) {
    p.context.cvCompetition = {
      records: () => records, recordsFresh: () => true,
      executeTrade(proposal) {
        const s = p.context.state;
        if (s.tradeLedger.events.some(e => e.id === proposal.id)) throw new Error("applied twice");
        s.assignments[proposal.offeredTeam].player = proposal.partner; s.assignments[proposal.requestedTeam].player = proposal.requester;
        s.tradeLedger.events.push({ id: proposal.id }); trades++;
        return { offeredRecord: records[proposal.offeredTeam], requestedRecord: records[proposal.requestedTeam], at: "now" };
      },
    };
    vm.runInContext(tradesCode, p.context);
  }
  await phones[0].context.cvCommit(() => {
    phones[0].context.state.tradeProposals.unshift({ id: "t1", requester: "ANA", partner: "BEN", offeredTeam: "Team 1", requestedTeam: "Team 2", status: "voting", votes: { ANA: "yes" }, electorate: OWNERS, needed: 4 });
  });
  await wait(10);
  await Promise.all(phones.slice(1).map(p => p.context.cvTrades.cast("t1", p.name, p.name === "FIN" ? "no" : "yes")));
  const now = await saved(server), proposal = now.tradeProposals[0];
  assert.equal(proposal.status, "completed");
  assert.ok(Object.values(proposal.votes).filter(v => v === "yes").length >= 4);
  assert.equal(now.assignments["Team 1"].player, "BEN");
  assert.equal(now.tradeLedger.events.length, 1);
});

test("an approved trade waits when NBA records are not available", async () => {
  const server = await seeded();
  const [phone] = await join(server, "ANA");
  phone.context.cvCompetition = { records: () => ({}), recordsFresh: () => false, executeTrade() { throw new Error("must not run"); } };
  vm.runInContext(tradesCode, phone.context);
  await phone.context.cvCommit(() => {
    phone.state.tradeProposals.unshift({ id: "t2", requester: "ANA", partner: "BEN", offeredTeam: "Team 1", requestedTeam: "Team 2", status: "voting", votes: { ANA: "yes", CAL: "yes", DEE: "yes" }, electorate: OWNERS, needed: 4 });
  });
  await phone.context.cvTrades.cast("t2", "EVA", "yes");
  let now = await saved(server);
  assert.equal(now.tradeProposals[0].status, "voting");
  assert.equal(now.assignments["Team 1"].player, "ANA");
  phone.context.cvCompetition = { records: () => ({}), recordsFresh: () => true, executeTrade: p => { phone.state.assignments[p.offeredTeam].player = p.partner; return { offeredRecord: { w: 1, l: 1 }, requestedRecord: { w: 1, l: 1 }, at: "now" }; } };
  await phone.context.cvTrades.finish("t2");
  now = await saved(server);
  assert.equal(now.tradeProposals[0].status, "completed");
});

test("a vote made with no connection is not shown as saved", async () => {
  const server = await seeded();
  const [phone] = await join(server, "a");
  phone.failNext = 9;
  const result = await phone.context.cvCommit(() => { phone.state.lastAction = "voted"; });
  assert.deepEqual({ ok: result.ok, reason: result.reason }, { ok: false, reason: "offline" });
  assert.equal(phone.state.lastAction, "done");
});

test("a save whose reply is lost is recognised as our own", async () => {
  const server = await seeded();
  const [phone] = await join(server, "a");
  server.sockets.clear();
  phone.loseReplies = 1;
  phone.state.lastAction = "bid edited";
  assert.equal(await phone.context.cvPushNow(), "offline");
  assert.equal(await phone.context.cvPushNow(), "saved");
  assert.equal((await saved(server)).lastAction, "bid edited");
  assert.ok(!phone.notices.some(n => /Someone else/.test(n)));
});

test("renaming someone also renames them in saved history", async () => {
  const server = await seeded();
  await server.call("POST", "/competition-history", { snapshot: { key: "2026-11-01", rows: OWNERS.map(name => ({ name, w: 1, l: 1 })) } });
  const [phone] = await join(server, "a");
  phone.state.players[0].name = "ANNIE";
  for (const a of Object.values(phone.state.assignments)) if (a.player === "ANA") a.player = "ANNIE";
  phone.context.cvRename([["ANA", "ANNIE"]]);
  assert.equal(await phone.context.cvPushNow(), "saved");
  const rich = (await server.call("GET", "/competition-history")).data.rich;
  assert.ok(rich[0].rows.some(r => r.name === "ANNIE") && !rich[0].rows.some(r => r.name === "ANA"));
  const now = await saved(server);
  assert.ok(now.competitionSnapshots[0].rows.some(r => r.name === "ANNIE"), "history kept and renamed");
});

test("a reset needs to be deliberate and can be undone from a backup", async () => {
  const server = await seeded();
  const { version } = (await server.call("GET")).data.state;
  const wipe = { schema: "courtvision-old-ui-v1", rev: 2, origin: "x", draft: blank() };
  assert.equal((await server.call("PUT", "", { baseVersion: version, state: { sharedSnapshot: wipe } })).status, 409);
  assert.equal((await server.call("POST", "/reset")).status, 409);
  assert.equal((await server.call("PUT", "", { baseVersion: version, reset: true, state: { sharedSnapshot: wipe } })).status, 200);
  assert.equal(Object.keys((await saved(server)).assignments).length, 0);
  const { backups } = (await server.call("GET", "/backups")).data;
  const full = backups.find(b => b.teams === 30);
  assert.ok(full);
  assert.equal((await server.call("POST", "/restore", { key: full.key })).status, 200);
  assert.equal(Object.keys((await saved(server)).assignments).length, 30);
});

test("one admin correction at a time is still allowed", () => {
  const state = n => ({ version: 5, sharedSnapshot: { draft: { assignments: Object.fromEntries(TEAMS.slice(0, n).map(t => [t, {}])) } } });
  assert.equal(saveProblem(state(30), { baseVersion: 5, state: state(29) }), "");
  assert.notEqual(saveProblem(state(30), { baseVersion: 5, state: state(20) }), "");
  assert.notEqual(saveProblem(state(30), { baseVersion: 4, state: state(30) }), "");
});
