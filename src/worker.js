import {
  HIGHLIGHTS_URL, PLAYERS_OUT_FILTER, PLAYERS_OUT_URL, POWER_INDEX_URL, TEAM_STATS_URL,
  chanceUrl, homeChance, leagueTable, mergeHighlights, parseHighlights, playersOut, rssNews
} from "./nba-feeds.js";

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8" };

const ALL_TEAMS = [
  "Atlanta Hawks","Boston Celtics","Brooklyn Nets","Charlotte Hornets","Chicago Bulls","Cleveland Cavaliers",
  "Dallas Mavericks","Denver Nuggets","Detroit Pistons","Golden State Warriors","Houston Rockets","Indiana Pacers",
  "LA Clippers","Los Angeles Lakers","Memphis Grizzlies","Miami Heat","Milwaukee Bucks","Minnesota Timberwolves",
  "New Orleans Pelicans","New York Knicks","Oklahoma City Thunder","Orlando Magic","Philadelphia 76ers","Phoenix Suns",
  "Portland Trail Blazers","Sacramento Kings","San Antonio Spurs","Toronto Raptors","Utah Jazz","Washington Wizards"
];

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...JSON_HEADERS, "cache-control": "no-store" },
  });
}

function roomNameFromUrl(url) {
  const match = url.pathname.match(/^\/(?:api|ws)\/rooms\/([^/]+)/);
  return match ? decodeURIComponent(match[1]).trim().toLowerCase() : "";
}

function validRoomName(name) {
  return /^[a-z0-9][a-z0-9-]{5,39}$/.test(name);
}


function nbaCacheTtl(kind, value) {
  if (kind === "standings") return 300;
  if (kind === "scoreboard") {
    const m = String(value || "").match(/^(\d{4})(\d{2})(\d{2})$/);
    if (!m) return 90;
    const requested = Date.UTC(+m[1], +m[2] - 1, +m[3]);
    const ageDays = Math.floor((Date.now() - requested) / 86400000);
    return ageDays >= 2 ? 86400 : 90;
  }
  return 120;
}


function sydneyDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Australia/Sydney",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date).reduce((o, p) => (o[p.type] = p.value, o), {});
  return parts.year + "-" + parts.month + "-" + parts.day;
}

function parseNbaStandingsForHistory(data) {
  const records = {};
  const entries = [];
  const walk = value => {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) return value.forEach(walk);
    if (value.team && Array.isArray(value.stats)) entries.push(value);
    if (Array.isArray(value.children)) value.children.forEach(walk);
    if (value.standings) walk(value.standings);
    if (Array.isArray(value.entries)) value.entries.forEach(walk);
  };
  walk(data);

  const statValue = (entry, keys) => {
    for (const key of keys) {
      const stat = entry.stats.find(s => {
        const label = String(s.name || s.abbreviation || s.displayName || "").toLowerCase();
        return label === key || label.includes(key);
      });
      const n = Number(stat?.value ?? stat?.displayValue);
      if (Number.isFinite(n)) return n;
    }
    return null;
  };

  for (const entry of entries) {
    const name = String(entry.team?.displayName || entry.team?.name || "").trim();
    if (!ALL_TEAMS.includes(name)) continue;
    let wins = statValue(entry, ["wins", "win"]);
    let losses = statValue(entry, ["losses", "loss"]);
    const rank = statValue(entry, ["playoffseed", "rank", "seed"]);
    if (wins == null || losses == null) {
      const summary = String(entry.note?.description || entry.summary || entry.records?.[0]?.summary || "");
      const m = summary.match(/(\d+)\s*[-–]\s*(\d+)/);
      if (m) { wins = Number(m[1]); losses = Number(m[2]); }
    }
    if (Number.isFinite(wins) && Number.isFinite(losses)) {
      records[name] = { w: wins, l: losses, rank: Number.isFinite(rank) ? rank : null };
      // Scoring margin per game, so past title odds can be worked out the same way as today's.
      const average = key => Number(entry.stats.find(s => String(s.name || "").toLowerCase() === key)?.value);
      const margin = average("avgpointsfor") - average("avgpointsagainst");
      if (wins + losses && Number.isFinite(margin)) records[name].margin = Math.round(margin * 100) / 100;
    }
  }
  return records;
}

function mergeDailySnapshot(list, snapshot, max = 220) {
  const next = Array.isArray(list) ? [...list] : [];
  const key = String(snapshot?.key || "");
  if (!key) return next.slice(-max);
  const i = next.findIndex(x => String(x?.key || "") === key && !!x.demo === !!snapshot.demo);
  if (i >= 0) {
    const prevAt = Date.parse(next[i]?.at || 0) || 0;
    const newAt = Date.parse(snapshot.at || 0) || 0;
    if (newAt >= prevAt) next[i] = snapshot;
  } else {
    next.push(snapshot);
  }
  return next
    .filter(Boolean)
    .sort((a, b) => String(a.key || "").localeCompare(String(b.key || "")))
    .slice(-max);
}

// Small answers built from other free feeds, shared by everyone. Failures are
// remembered briefly too, so a feed that is down is not asked again on every visit.
async function sharedFeed(url, ttl, ctx, build) {
  const cache = caches.default, key = new Request(url.origin + url.pathname + url.search, { method: "GET" });
  const hit = await cache.match(key);
  if (hit) return hit;
  let body, seconds = ttl;
  try { body = { ok: true, fetchedAt: new Date().toISOString(), ...await build() }; }
  catch (error) { console.warn(url.pathname, "unavailable", String(error?.message || error)); body = { ok: false, error: "Temporarily unavailable" }; seconds = 180; }
  const response = json(body);
  response.headers.set("cache-control", "public, max-age=" + Math.min(seconds, 300) + ", s-maxage=" + seconds);
  ctx.waitUntil(cache.put(key, response.clone()));
  return response;
}

async function fetchFeed(url, headers = {}, type = "json") {
  const response = await fetch(url, { headers: { accept: type === "json" ? "application/json" : "application/xml, text/xml", ...headers }, signal: AbortSignal.timeout(7500) });
  if (!response.ok) throw new Error("HTTP " + response.status);
  if (type === "json") return response.json();
  // Some older feeds are not UTF-8, which would garble names like Dončić.
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > 1500000) throw new Error("Feed too large");
  const start = new TextDecoder().decode(bytes.slice(0, 120));
  return new TextDecoder(/encoding=["']iso-8859-1/i.test(start) ? "windows-1252" : "utf-8").decode(bytes);
}

async function cachedNbaResponse(request, upstreamUrl, ttl, ctx, bypass = false) {
  const cache = caches.default;
  const cacheUrl = new URL(request.url);
  cacheUrl.searchParams.delete("fresh");
  const cacheKey = new Request(cacheUrl.toString(), { method: "GET" });
  if (!bypass) {
    const hit = await cache.match(cacheKey);
    if (hit) {
      const headers = new Headers(hit.headers);
      headers.set("x-courtvision-cache", "HIT");
      return new Response(hit.body, { status: hit.status, statusText: hit.statusText, headers });
    }
  }

  const ask = url => fetch(url, {
    signal: AbortSignal.timeout(7500),
    headers: { "accept": "application/json" },
    cf: { cacheTtl: 0, cacheEverything: false },
  });
  let upstream = await ask(upstreamUrl);
  // ESPN now and then refuses one address. The same data is on its other one.
  if (!upstream.ok && upstream.status !== 404 && upstreamUrl.startsWith("https://site.api.espn.com/")) {
    upstream = await ask(upstreamUrl.replace("https://site.api.", "https://site.web.api."));
  }
  if (!upstream.ok) {
    return json({ ok: false, error: "NBA upstream unavailable", status: upstream.status }, 502);
  }

  const body = await upstream.text();
  const headers = new Headers({
    "content-type": "application/json; charset=utf-8",
    "cache-control": `public, max-age=${ttl}`,
    "x-courtvision-cache": "MISS",
    "x-courtvision-upstream-fetched-at": new Date().toISOString(),
  });
  const response = new Response(body, { status: 200, headers });
  ctx.waitUntil(cache.put(cacheKey, response.clone()));
  return response;
}



async function fetchOfficialNblJson(upstreamUrl) {
  const response = await fetch(upstreamUrl, {
    signal: AbortSignal.timeout(9000),
    headers: {
      "accept": "application/json",
      "origin": "https://nbl.com.au",
      "referer": "https://nbl.com.au/",
      "user-agent": "Mozilla/5.0 CourtVision-NBL-Hub",
      "sec-fetch-site": "same-site",
      "sec-fetch-mode": "cors",
      "sec-fetch-dest": "empty"
    },
    cf: { cacheTtl: 0, cacheEverything: false },
  });
  if (!response.ok) throw new Error("Official NBL feed unavailable");
  return response.json();
}

async function cachedNblResponse(request, upstreamUrl, ttl, ctx, bypass = false) {
  const cache = caches.default;
  const cacheUrl = new URL(request.url);
  cacheUrl.searchParams.delete("fresh");
  const cacheKey = new Request(cacheUrl.toString(), { method: "GET" });
  if (!bypass) {
    const hit = await cache.match(cacheKey);
    if (hit) return new Response(hit.body, { status: hit.status, headers: hit.headers });
  }
  const upstream = await fetch(upstreamUrl, {
    signal: AbortSignal.timeout(9000),
    headers: {
      "accept": "application/json",
      "origin": "https://nbl.com.au",
      "referer": "https://nbl.com.au/",
      "user-agent": "Mozilla/5.0 CourtVision-NBL-Hub",
      "sec-fetch-site": "same-site",
      "sec-fetch-mode": "cors",
      "sec-fetch-dest": "empty"
    },
    cf: { cacheTtl: 0, cacheEverything: false },
  });
  if (!upstream.ok) return json({ ok: false, error: "Official NBL feed unavailable", status: upstream.status }, 502);
  const body = await upstream.text();
  const response = new Response(body, {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "public, max-age=" + ttl,
      "x-courtvision-source": "nbl.com.au",
      "x-courtvision-upstream-fetched-at": new Date().toISOString()
    }
  });
  ctx.waitUntil(cache.put(cacheKey, response.clone()));
  return response;
}

// ---- League protection -------------------------------------------------------
// The browser app keeps the league in state.sharedSnapshot.draft. These helpers
// let the room refuse saves that would lose drafted teams or newer changes.
const LEAGUE_TEAMS = 30;
const BACKUPS_KEPT = 30;

function draftedCount(state) {
  const assignments = state?.sharedSnapshot?.draft?.assignments || state?.assignments || {};
  return Object.keys(assignments).length;
}

// Returns a reason to refuse the save, or "" when it is safe.
export function saveProblem(current, body) {
  const before = draftedCount(current);
  const after = draftedCount({ ...current, ...body.state });
  if (body.baseVersion === undefined) {
    // Pages loaded before this protection existed do not say which version they edited.
    return before >= LEAGUE_TEAMS ? "This page is out of date. Refresh it to make changes." : "";
  }
  if (Number(body.baseVersion) !== Number(current.version)) return "The league changed on another device first.";
  if (before - after > 1 && body.reset !== true) return "That save would remove drafted teams.";
  return "";
}

function cleanRenames(list) {
  return (Array.isArray(list) ? list : []).slice(0, 12)
    .map(pair => [String(pair?.[0] || "").slice(0, 80), String(pair?.[1] || "").slice(0, 80)])
    .filter(([from, to]) => from && to && from !== to);
}

export function renameHistory(list, renames) {
  const names = new Map(renames);
  return (Array.isArray(list) ? list : []).map(day => ({
    ...day,
    rows: (day.rows || []).map(row => names.has(row.name) ? { ...row, name: names.get(row.name) } : row),
  }));
}

function defaultState(room) {
  return {
    version: 1,
    room,
    updatedAt: new Date().toISOString(),
    screen: "wheel",
    phase: "main",
    startingBudget: 50,
    teamCap: 5,
    currentTeam: null,
    currentBid: null,
    wheel: { spinning: false, targetTeam: null, selectedTeam: null, spinId: null },
    players: Array.from({ length: 6 }, (_, i) => ({
      name: `Player ${i + 1}`,
      remaining: 50,
      teams: [],
    })),
    assignments: {},
    tradeProposals: [],
    tradeLedger: { banked: {}, teams: {}, events: [] },
    passed: [],
    available: [...ALL_TEAMS],
    history: [],
    message: "",
  };
}

export class DraftRoom {
  constructor(ctx) {
    this.ctx = ctx;
    this.stateCache = null;
  }

  async ensureSeasonAlarm() {
    const existing = await this.ctx.storage.getAlarm();
    if (existing == null) {
      await this.ctx.storage.setAlarm(Date.now() + 60 * 1000);
    }
  }

  async captureSeasonStandings() {
    const upstream = await fetch("https://site.api.espn.com/apis/v2/sports/basketball/nba/standings?season=2027", {
      headers: { "accept": "application/json" },
    });
    if (!upstream.ok) throw new Error("Standings HTTP " + upstream.status);
    const data = await upstream.json();
    const records = parseNbaStandingsForHistory(data);
    if (Object.keys(records).length < LEAGUE_TEAMS) throw new Error("Incomplete standings snapshot");
    const snapshot = {
      key: sydneyDateKey(),
      at: new Date().toISOString(),
      demo: false,
      records,
    };
    const history = await this.ctx.storage.get("competitionRawHistory");
    const merged = mergeDailySnapshot(history, snapshot);
    await this.ctx.storage.put("competitionRawHistory", merged);
    return snapshot;
  }

  async alarm() {
    try {
      await this.captureSeasonStandings();
    } catch (error) {
      console.warn("CourtVision season snapshot failed", error);
    } finally {
      await this.ctx.storage.setAlarm(Date.now() + 6 * 60 * 60 * 1000);
    }
  }

  async state(room) {
    await this.ensureSeasonAlarm();
    if (this.stateCache) return this.stateCache;
    const stored = await this.ctx.storage.get("state");
    const fresh = defaultState(room);

    if (!stored) {
      this.stateCache = fresh;
      return fresh;
    }

    const hasActivity =
      Object.keys(stored.assignments || {}).length > 0 ||
      (stored.passed || []).length > 0 ||
      (stored.history || []).length > 0;

    this.stateCache = {
      ...fresh,
      ...stored,
      players: Array.isArray(stored.players) && stored.players.length ? stored.players : fresh.players,
      assignments: stored.assignments || {},
      passed: Array.isArray(stored.passed) ? stored.passed : [],
      history: Array.isArray(stored.history) ? stored.history : [],
      available:
        Array.isArray(stored.available) && (stored.available.length || hasActivity)
          ? stored.available
          : fresh.available,
    };

    if (!this.stateCache.screen || this.stateCache.screen === "lobby") {
      this.stateCache.screen = "wheel";
    }

    return this.stateCache;
  }

  // Keep the league as it was before the first change of each day, and before
  // every reset or restore, so a mistake can always be undone from Settings.
  async backup(current, reason = "") {
    if (!draftedCount(current)) return;
    const day = sydneyDateKey();
    const key = "backup:" + (reason ? new Date().toISOString() + " " + reason : day);
    if (!reason) {
      if (this.backupDay === day) return;
      this.backupDay = day;
      if (await this.ctx.storage.get(key)) return;
    }
    await this.ctx.storage.put(key, { savedAt: new Date().toISOString(), reason: reason || "daily", state: current });
    const keys = [...(await this.ctx.storage.list({ prefix: "backup:" })).keys()].sort();
    const old = keys.slice(0, Math.max(0, keys.length - BACKUPS_KEPT));
    if (old.length) await this.ctx.storage.delete(old);
  }

  async save(next) {
    const normalized = {
      ...next,
      version: Number(next.version || 0) + 1,
      updatedAt: new Date().toISOString(),
    };
    this.stateCache = normalized;
    await this.ctx.storage.put("state", normalized);
    const payload = JSON.stringify({ type: "state", state: normalized });
    for (const socket of this.ctx.getWebSockets()) {
      try { socket.send(payload); } catch (_) {}
    }
    return normalized;
  }

  async fetch(request) {
    const url = new URL(request.url);
    const room = request.headers.get("x-courtvision-room") || "draft-public";

    if (url.pathname.endsWith("/socket")) {
      if (request.headers.get("Upgrade") !== "websocket") {
        return new Response("Expected WebSocket", { status: 426 });
      }
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      server.send(JSON.stringify({ type: "state", state: await this.state(room) }));
      return new Response(null, { status: 101, webSocket: client });
    }

    if (url.pathname.endsWith("/competition-history")) {
      await this.ensureSeasonAlarm();

      if (request.method === "GET") {
        const [rich, raw, alarmAt] = await Promise.all([
          this.ctx.storage.get("competitionHistory"),
          this.ctx.storage.get("competitionRawHistory"),
          this.ctx.storage.getAlarm(),
        ]);
        return json({
          ok: true,
          rich: Array.isArray(rich) ? rich : [],
          raw: Array.isArray(raw) ? raw : [],
          alarmAt: alarmAt || null,
        });
      }

      if (request.method === "POST") {
        let body;
        try { body = await request.json(); }
        catch (_) { return json({ ok: false, error: "Invalid JSON" }, 400); }

        const snapshot = body?.snapshot;
        if (!snapshot || typeof snapshot !== "object" || !snapshot.key || !Array.isArray(snapshot.rows)) {
          return json({ ok: false, error: "Expected a competition snapshot" }, 400);
        }
        if (snapshot.demo) return json({ ok: true, ignored: "demo" });

        const clean = {
          key: String(snapshot.key).slice(0, 10),
          at: String(snapshot.at || new Date().toISOString()),
          demo: false,
          rows: snapshot.rows.slice(0, 12).map(r => ({
            name: String(r.name || "").slice(0, 80),
            rank: Number(r.rank) || null,
            w: Number(r.w) || 0,
            l: Number(r.l) || 0,
            projected: Number(r.projected) || 0,
            probability: Number(r.probability) || 0,
          })),
        };

        const current = await this.ctx.storage.get("competitionHistory");
        const merged = mergeDailySnapshot(current, clean);
        await this.ctx.storage.put("competitionHistory", merged);
        return json({ ok: true, count: merged.length });
      }

      return json({ ok: false, error: "Method not allowed" }, 405);
    }

    if (url.pathname.endsWith("/backups") && request.method === "GET") {
      const entries = [...(await this.ctx.storage.list({ prefix: "backup:" })).entries()];
      return json({
        ok: true,
        backups: entries.sort((a, b) => String(b[1].savedAt).localeCompare(String(a[1].savedAt))).map(([key, b]) => ({
          key, savedAt: b.savedAt, reason: b.reason, teams: draftedCount(b.state),
          lastAction: String(b.state?.sharedSnapshot?.draft?.lastAction || "").slice(0, 120),
        })),
      });
    }

    if (url.pathname.endsWith("/restore") && request.method === "POST") {
      const body = await request.json().catch(() => null);
      const key = String(body?.key || "");
      const saved = key.startsWith("backup:") ? await this.ctx.storage.get(key) : null;
      if (!saved?.state) return json({ ok: false, error: "That backup no longer exists" }, 404);
      const current = await this.state(room);
      await this.backup(current, "before restore");
      return json({ ok: true, state: await this.save({ ...saved.state, room, version: current.version }) });
    }

    if (request.method === "GET") {
      return json({ ok: true, state: await this.state(room) });
    }

    if (request.method === "PUT") {
      let body;
      try { body = await request.json(); }
      catch (_) { return json({ ok: false, error: "Invalid JSON" }, 400); }

      if (!body || !body.state || typeof body.state !== "object" || Array.isArray(body.state)) {
        return json({ ok: false, error: "Expected { state: {...} }" }, 400);
      }

      const current = await this.state(room);
      const problem = saveProblem(current, body);
      if (problem) return json({ ok: false, error: problem, state: current }, 409);
      await this.backup(current, body.reset === true ? "before reset" : "");

      const next = { ...current, ...body.state, room, version: current.version };
      const renames = cleanRenames(body.renames);
      const draft = next.sharedSnapshot?.draft;
      // Daily standings history is kept by the room, so ordinary saves leave it out.
      if (draft && !Array.isArray(draft.competitionSnapshots)) {
        const history = current.sharedSnapshot?.draft?.competitionSnapshots;
        if (Array.isArray(history)) draft.competitionSnapshots = history;
      }
      if (renames.length) {
        if (draft?.competitionSnapshots) draft.competitionSnapshots = renameHistory(draft.competitionSnapshots, renames);
        const rich = await this.ctx.storage.get("competitionHistory");
        if (Array.isArray(rich)) await this.ctx.storage.put("competitionHistory", renameHistory(rich, renames));
      }
      const saved = await this.save(next);
      return json(body.baseVersion === undefined ? { ok: true, state: saved } : { ok: true, version: saved.version });
    }

    if (request.method === "POST" && url.pathname.endsWith("/reset")) {
      const body = await request.json().catch(() => null);
      const current = await this.state(room);
      if (draftedCount(current) && body?.confirm !== room) {
        return json({ ok: false, error: "This room has drafted teams. Use Settings in the main app to reset it." }, 409);
      }
      await this.backup(current, "before reset");
      return json({ ok: true, state: await this.save({ ...defaultState(room), version: current.version }) });
    }

    return json({ ok: false, error: "Method not allowed" }, 405);
  }

  async webSocketMessage(socket, message) {
    if (message === "ping") {
      try { socket.send("pong"); } catch (_) {}
    }
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === "/api/health") {
      return json({
        ok: true,
        service: "courtvision-live",
        now: new Date().toISOString(),
        nbaProxy: true,
        nblProxy: true,
        nbaCacheSeconds: { standings: 300, liveScoreboard: 90, historicalScoreboard: 86400 },
        seasonMemory: true,
        seasonSnapshotEveryHours: 6,
      });
    }

    // One shared news cache; short enough to surface notable live injury reports.
    // Never touches the draft Durable Object or triggers scheduled background work.
    if (url.pathname === "/api/nba/news") {
      const key = new Request(url.origin + "/api/nba/news?layout=6", { method: "GET" });
      const cache = caches.default;
      const hit = await cache.match(key);
      if (hit) return hit;
      try {
        const results = await Promise.allSettled([ (async()=>{
        const upstream = await fetch("https://site.api.espn.com/apis/site/v2/sports/basketball/nba/news?limit=50", {
          headers: { accept: "application/json" },
          signal: AbortSignal.timeout(5500),
        });
        if (!upstream.ok) throw new Error("ESPN news unavailable");
        const data = await upstream.json();
        return (Array.isArray(data?.articles) ? data.articles : []).slice(0, 50).map(a => ({
          source: 'ESPN',
          headline: String(a.headline || "").slice(0, 180),
          summary: String(a.description || a.story || "").replace(/<[^>]*>/g, "").slice(0, 260),
          published: String(a.published || a.lastModified || ""),
          image: (a.images || []).map(i => String(i.url || "")).find(u => /^https:\/\/(?:[a-z0-9-]+\.)*espncdn\.com\//i.test(u)) || "",
          teams: (a.categories || []).filter(c => c.type === "team" || c.team).map(c => ({ id: String(c.team?.id || c.id || ""), name: String(c.team?.displayName || c.team?.description || c.description || "") })),
          url: String(a.links?.web?.href || a.links?.mobile?.href || ""),
          category: /injur|out for|questionable|doubtful|ruled out|surgery|availability/i.test(a.headline || "") ? "INJURY" :
            /trad|sign|waiv|acquir|deal|contract/i.test(a.headline || "") ? "ROSTER" : "NBA NEWS",
        })).filter(a => a.headline && /^https:\/\/(www\.)?espn\.com\//.test(a.url));
        })(),(async()=>{
          return rssNews(await fetchFeed('https://www.cbssports.com/rss/headlines/nba/',{},'xml'),'CBS Sports',/^https:\/\/www\.cbssports\.com\/nba\/news\//i);
        })(),(async()=>{
          return rssNews(await fetchFeed('https://basketball.realgm.com/rss/wiretap/0/0.xml',{},'xml'),'RealGM',/^https:\/\/basketball\.realgm\.com\/wiretap\/\d+\//i);
        })()]);
        const sources=results.map((r,i)=>({name:['ESPN','CBS Sports','RealGM'][i],ok:r.status==='fulfilled',count:r.status==='fulfilled'?r.value.length:0}));
        if(!sources.some(s=>s.ok&&s.count))throw new Error('News unavailable');
        const articles=results.flatMap(r=>r.status==='fulfilled'?r.value:[]).sort((a,b)=>Date.parse(b.published)-Date.parse(a.published));
        const response = json({ ok: true, sources, fetchedAt: new Date().toISOString(), articles });
        response.headers.set("cache-control", "public, max-age=300, s-maxage=300");
        ctx.waitUntil(cache.put(key, response.clone()));
        return response;
      } catch (_) {
        // Cache failures temporarily too: do not hammer upstream on every viewer.
        const response = json({ ok: false, articles: [], error: "News temporarily unavailable" });
        response.headers.set("cache-control", "public, max-age=180, s-maxage=180");
        ctx.waitUntil(cache.put(key, response.clone()));
        return response;
      }
    }


    if (url.pathname.startsWith("/api/nbl/")) {
      if (request.method !== "GET") return json({ ok: false, error: "Method not allowed" }, 405);
      const kind = url.pathname.slice("/api/nbl/".length);
      const fresh = url.searchParams.get("fresh") === "1";
      const year = "2026";
      const base = "https://prod.rosetta.nbl.com.au/get/";
      let upstream = "", ttl = 180;
      if (kind === "scoreboard") {
        upstream = base + "nbl/matches/in/season/" + year + "/regular?limit=400&offset=0";
        ttl = 90;
      } else if (kind === "standings") {
        upstream = base + "nbl/standings/" + year + "/regular";
        ttl = 300;
      } else if (kind === "players") {
        upstream = base + "nbl/players/in/season/" + year;
        ttl = 1800;
      } else if (kind === "leaders") {
        try {
          const seasons = await fetchOfficialNblJson(base + "nbl/seasons");
          const season = (Array.isArray(seasons?.data) ? seasons.data : []).find(x => String(x.year) === year && String(x.season_type).toLowerCase() === "regular");
          if (!season?.id) return json({ ok: false, error: "Current NBL season unavailable" }, 502);
          const metrics = {
            points: "points_average",
            rebounds: "rebounds_average",
            assists: "assists_average",
            steals: "steals_average",
            blocks: "blocks_average"
          };
          const metric = String(url.searchParams.get("metric") || "points");
          if (!metrics[metric]) return json({ ok: false, error: "Unknown leader category" }, 400);
          upstream = base + "nbl/stats/leaders/for/season/id/" + encodeURIComponent(season.id) + "?limit=12&sort=-" + metrics[metric];
          ttl = 600;
        } catch (_) {
          return json({ ok: false, error: "NBL leaders temporarily unavailable" }, 502);
        }
      } else if (kind === "summary") {
        const event = String(url.searchParams.get("event") || "");
        if (!/^[a-z0-9-]{1,80}$/i.test(event)) return json({ ok: false, error: "Invalid match" }, 400);
        upstream = base + "match/" + encodeURIComponent(event);
        ttl = 60;
      } else if (kind === "injuries") {
        upstream = "https://site.api.espn.com/apis/site/v2/sports/basketball/nbl/injuries";
        try { return await cachedNbaResponse(request, upstream, 900, ctx, fresh); }
        catch (_) { return json({ ok: false, error: "Injury feed temporarily unavailable" }, 502); }
      } else {
        return json({ ok: false, error: "Unknown NBL feed" }, 404);
      }
      try { return await cachedNblResponse(request, upstream, ttl, ctx, fresh); }
      catch (_) { return json({ ok: false, error: "Official NBL feed temporarily unavailable" }, 502); }
    }

    if (url.pathname === "/api/nba/standings") {
      const season = String(url.searchParams.get("season") || "2027");
      if (!/^\d{4}$/.test(season)) return json({ ok: false, error: "Invalid season" }, 400);
      const upstream = "https://site.api.espn.com/apis/v2/sports/basketball/nba/standings?season=" + encodeURIComponent(season);
      const bypass = url.searchParams.get("fresh") === "1";
      return cachedNbaResponse(request, upstream, nbaCacheTtl("standings", season), ctx, bypass);
    }

    if (url.pathname === "/api/nba/team-detail") {
      if (request.method !== "GET") return json({ ok: false, error: "Method not allowed" }, 405);
      const team = String(url.searchParams.get("team") || "").toLowerCase();
      const kind = String(url.searchParams.get("kind") || "");
      if (!/^[a-z0-9]{2,4}$/.test(team) || !["roster", "schedule", "injuries"].includes(kind)) return json({ ok: false, error: "Invalid team detail request" }, 400);
      const upstream = kind === "injuries" ? "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/injuries" : "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/" + encodeURIComponent(team) + "/" + kind + "?season=2027";
      return cachedNbaResponse(request, upstream, 120, ctx);
    }

    if (url.pathname === "/api/nba/extra") {
      if (request.method !== "GET") return json({ ok: false, error: "Method not allowed" }, 405);
      const kind = url.searchParams.get("kind");
      const team = String(url.searchParams.get("team") || "").toLowerCase();
      let upstream, ttl = 120;
      if (["teamstats", "teamnews"].includes(kind)) {
        if (!/^[a-z0-9]{2,4}$/.test(team)) return json({ ok: false, error: "Invalid team" }, 400);
        upstream = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/" + team + "/statistics?season=2027&seasontype=2";
        ttl = 900;
        if (kind === "teamnews") { upstream = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/news?limit=6&team=" + team; ttl = 1800; }
      } else return json({ ok: false, error: "Unknown statistics feed" }, 400);
      try { return await cachedNbaResponse(request, upstream, ttl, ctx); }
      catch (_) { return json({ ok: false, error: "Optional statistics feed unavailable" }, 502); }
    }

    // Whole-game highlights from the NBA's own YouTube channel, plus its nightly recap.
    if (url.pathname === "/api/nba/highlights") {
      if (request.method !== "GET") return json({ ok: false, error: "Method not allowed" }, 405);
      url.search = "";
      return sharedFeed(url, 600, ctx, async () => {
        const cache = caches.default, archive = new Request(url.origin + "/api/nba/highlights?archive=1", { method: "GET" });
        const older = await cache.match(archive).then(r => r?.json()).catch(() => null);
        const videos = mergeHighlights(older, parseHighlights(await fetchFeed(HIGHLIGHTS_URL, {}, "xml")));
        const saved = json(videos);
        saved.headers.set("cache-control", "public, max-age=691200");
        ctx.waitUntil(cache.put(archive, saved));
        return { videos };
      });
    }

    // ESPN's chance of each home team winning. One small request per game, shared for half an hour.
    if (url.pathname === "/api/nba/chances") {
      if (request.method !== "GET") return json({ ok: false, error: "Method not allowed" }, 405);
      const ids = [...new Set(String(url.searchParams.get("games") || "").split(","))].sort();
      if (ids.length > 16 || !ids.every(id => /^\d{6,12}$/.test(id))) return json({ ok: false, error: "Invalid games" }, 400);
      url.search = "?games=" + ids.join(",");
      return sharedFeed(url, 1800, ctx, async () => {
        const found = await Promise.allSettled(ids.map(async id => [id, homeChance(await fetchFeed(chanceUrl(id)))]));
        const chances = Object.fromEntries(found.flatMap(r => r.status === "fulfilled" && r.value[1] !== null ? [r.value] : []));
        if (!Object.keys(chances).length) throw new Error("No chances published");
        return { chances };
      });
    }

    // Attack, defence and pace for all 30 teams, with ESPN's own forecast of final wins.
    if (url.pathname === "/api/nba/league") {
      if (request.method !== "GET") return json({ ok: false, error: "Method not allowed" }, 405);
      url.search = "";
      return sharedFeed(url, 3600, ctx, async () => {
        const [stats, power] = await Promise.allSettled([fetchFeed(TEAM_STATS_URL), fetchFeed(POWER_INDEX_URL)]);
        const teams = leagueTable(stats.value, power.value);
        if (Object.keys(teams).length < LEAGUE_TEAMS) throw new Error("Incomplete league table");
        return { teams };
      });
    }

    // Players listed as out, with how much they were scoring.
    if (url.pathname === "/api/nba/out") {
      if (request.method !== "GET") return json({ ok: false, error: "Method not allowed" }, 405);
      url.search = "";
      return sharedFeed(url, 900, ctx, async () => {
        const data = await fetchFeed(PLAYERS_OUT_URL, { "x-fantasy-filter": PLAYERS_OUT_FILTER });
        if (!Array.isArray(data?.players)) throw new Error("Unexpected player list");
        return { players: playersOut(data) };
      });
    }

    if (url.pathname === "/api/nba/summary") {
      if (request.method !== "GET") return json({ ok: false, error: "Method not allowed" }, 405);
      const event = String(url.searchParams.get("event") || "");
      if (!/^\d{1,15}$/.test(event)) return json({ ok: false, error: "Invalid event" }, 400);
      const upstream = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=" + encodeURIComponent(event);
      return cachedNbaResponse(request, upstream, 60, ctx, url.searchParams.get("fresh") === "1");
    }

    if (url.pathname === "/api/nba/scoreboard") {
      const dates = String(url.searchParams.get("dates") || "");
      if (!/^\d{8}$/.test(dates)) return json({ ok: false, error: "Invalid dates" }, 400);
      const upstream = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=" + encodeURIComponent(dates);
      return cachedNbaResponse(request, upstream, nbaCacheTtl("scoreboard", dates), ctx);
    }

    if (url.pathname === "/draft" || url.pathname === "/friends") {
      return Response.redirect(new URL("/?room=draft-4e6u6d5p46", url), 302);
    }

    if (url.pathname.startsWith("/api/rooms/") || url.pathname.startsWith("/ws/rooms/")) {
      const room = roomNameFromUrl(url);
      if (!validRoomName(room)) return json({ ok: false, error: "Invalid room name" }, 400);

      const id = env.DRAFT_ROOM.idFromName(room);
      const stub = env.DRAFT_ROOM.get(id);
      const forwarded = new URL(request.url);
      if (forwarded.pathname.startsWith("/ws/")) {
        forwarded.pathname = forwarded.pathname.replace(/^\/ws\//, "/api/");
      }
      const headers = new Headers(request.headers);
      headers.set("x-courtvision-room", room);
      return stub.fetch(new Request(forwarded, {
        method: request.method,
        headers,
        body: request.method === "GET" || request.method === "HEAD" ? undefined : request.body,
      }));
    }

    return env.ASSETS.fetch(request);
  },
};
