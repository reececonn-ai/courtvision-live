/* Free NBA feeds beyond standings and scores. Every function here takes what a
   feed sent and returns only the few fields the site shows, so phones download
   a few KB instead of hundreds. Nothing here reads or writes the draft. */

// ESPN's own team numbers, used by all of its feeds.
export const TEAM_IDS = {
  1: "Atlanta Hawks", 2: "Boston Celtics", 3: "New Orleans Pelicans", 4: "Chicago Bulls", 5: "Cleveland Cavaliers",
  6: "Dallas Mavericks", 7: "Denver Nuggets", 8: "Detroit Pistons", 9: "Golden State Warriors", 10: "Houston Rockets",
  11: "Indiana Pacers", 12: "LA Clippers", 13: "Los Angeles Lakers", 14: "Miami Heat", 15: "Milwaukee Bucks",
  16: "Minnesota Timberwolves", 17: "Brooklyn Nets", 18: "New York Knicks", 19: "Orlando Magic", 20: "Philadelphia 76ers",
  21: "Phoenix Suns", 22: "Portland Trail Blazers", 23: "Sacramento Kings", 24: "San Antonio Spurs", 25: "Oklahoma City Thunder",
  26: "Utah Jazz", 27: "Washington Wizards", 28: "Toronto Raptors", 29: "Memphis Grizzlies", 30: "Charlotte Hornets"
};
const DAY = 86400000;
const nickname = name => name === "Portland Trail Blazers" ? "TRAIL BLAZERS" : name.split(" ").at(-1).toUpperCase();
const BY_NICKNAME = Object.fromEntries(Object.values(TEAM_IDS).map(name => [nickname(name), name]));
const round = (n, places = 1) => Number.isFinite(n) ? Math.round(n * 10 ** places) / 10 ** places : null;

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = text => String(text || "").replace(/&(?:#(x[0-9a-f]+|\d+)|(amp|lt|gt|quot|apos|nbsp));/gi, (_, code, word) => {
  if (word) return ENTITIES[word.toLowerCase()];
  const n = /^x/i.test(code) ? parseInt(code.slice(1), 16) : Number(code);
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
});
const plain = text => decode(decode(String(text || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")).replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();

/* ---------- News ---------- */

export function rssNews(xml, source, allowed) {
  return [...String(xml).matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].slice(0, 50).flatMap(match => {
    const field = name => plain(match[1].match(new RegExp("<" + name + "\\b[^>]*>([\\s\\S]*?)<\\/" + name + ">", "i"))?.[1]);
    const headline = field("title"), url = field("link"), date = Date.parse(field("pubDate"));
    if (!headline || !Number.isFinite(date) || !allowed.test(url)) return [];
    return [{ headline: headline.slice(0, 180), summary: field("description").slice(0, 260), url, published: new Date(date).toISOString(), source, teams: [] }];
  });
}

/* ---------- Highlights: the NBA's own YouTube channel ---------- */

// The channel's full-length videos. Its main list is mostly short clips, which push whole games off the end.
export const HIGHLIGHTS_URL = "https://www.youtube.com/feeds/videos.xml?playlist_id=UULFWJ2lWNubArHWmf3FIHbfcQ";

export function parseHighlights(xml) {
  return [...String(xml).matchAll(/<entry>([\s\S]*?)<\/entry>/g)].flatMap(([, entry]) => {
    const id = entry.match(/<yt:videoId>([\w-]{11})<\/yt:videoId>/)?.[1], published = Date.parse(entry.match(/<published>([^<]+)</)?.[1] || "");
    const title = plain(entry.match(/<title>([\s\S]*?)<\/title>/)?.[1]), day = Date.parse(title.split("|").at(-1).trim() + " UTC");
    if (!id || !Number.isFinite(published) || !Number.isFinite(day)) return [];
    const video = { id, day: new Date(day).toISOString().slice(0, 10), published: new Date(published).toISOString() };
    const game = title.match(/^(.+?)\s+(?:at|vs\.?|@)\s+(.+?)\s*\|\s*FULL GAME HIGHLIGHTS/i);
    if (game) {
      const away = BY_NICKNAME[game[1].trim().toUpperCase()], home = BY_NICKNAME[game[2].trim().toUpperCase()];
      return away && home ? [{ ...video, kind: "game", away, home }] : [];
    }
    if (/nightly recap/i.test(title)) return [{ ...video, kind: "recap" }];
    if (/top 10 plays/i.test(title)) return [{ ...video, kind: "top10" }];
    return [];
  });
}

// The feed only holds the newest 15 videos, so keep the ones already seen for a week.
export function mergeHighlights(older, newer, now = Date.now()) {
  const byId = new Map([...(older || []), ...newer].map(v => [v.id, v]));
  return [...byId.values()].filter(v => now - Date.parse(v.published) < 8 * DAY).sort((a, b) => b.published.localeCompare(a.published)).slice(0, 160);
}

// YouTube now and then refuses one request and answers the next, so ask twice.
// If it still refuses, the videos already saved stay up.
export async function askHighlights(older, get) {
  const ask = () => get(HIGHLIGHTS_URL, {}, "xml");
  try {
    return mergeHighlights(older, parseHighlights(await ask().catch(error => /^HTTP 5/.test(error?.message) ? ask() : Promise.reject(error))));
  } catch (error) {
    if (!older?.length) throw error;
    return mergeHighlights(older, []);
  }
}

/* ---------- Game chances: ESPN's matchup predictor ---------- */

export const chanceUrl = id => `https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba/events/${id}/competitions/${id}/predictor`;

// The home team's chance of winning, as a percentage. ESPN sometimes fills in only one side.
export function homeChance(data) {
  const side = team => Number((data?.[team]?.statistics || []).find(s => s.name === "gameProjection")?.value ?? NaN);
  const home = side("homeTeam"), away = side("awayTeam"), chance = Number.isFinite(home) ? home : 100 - away;
  return chance > 0 && chance < 100 ? round(chance) : null;
}

/* ---------- League table of attack, defence and ESPN's forecast ---------- */

export const TEAM_STATS_URL = "https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/statistics/byteam?season=2027&seasontype=2&limit=50";
export const POWER_INDEX_URL = "https://site.web.api.espn.com/apis/fitt/v3/sports/basketball/nba/powerindex?region=us&lang=en&season=2027&limit=50";

export function leagueTable(stats, power) {
  const table = {};
  // Column names come once at the top; each team then only sends values.
  const columns = data => { const names = {}; for (const c of data?.categories || []) if (c.names?.length && !names[c.name]) names[c.name] = c.names; return names; };
  const statNames = columns(stats), powerNames = columns(power);
  for (const row of stats?.teams || []) {
    const name = TEAM_IDS[row.team?.id];
    if (!name) continue;
    const read = (group, side, key) => {
      const values = (row.categories || []).find(c => c.name === group && new RegExp("^" + side, "i").test(c.displayName || ""))?.values;
      const n = Number(values?.[(statNames[group] || []).indexOf(key)] ?? NaN);
      return Number.isFinite(n) ? n : NaN;
    };
    // Possessions are not counted anywhere, so they are worked out from the box
    // score with the formula Basketball-Reference publishes.
    const side = (who, against) => {
      const get = key => read("offensive", who, key), shots = get("avgFieldGoalsAttempted"), made = get("avgFieldGoalsMade"), again = get("avgOffensiveRebounds");
      const secondChances = 1.07 * again / (again + read("defensive", against, "avgDefensiveRebounds")) * (shots - made);
      return { points: get("avgPoints"), possessions: shots + .4 * get("avgFreeThrowsAttempted") - secondChances + get("avgTurnovers"),
        shooting: 100 * (made + .5 * get("avgThreePointFieldGoalsMade")) / shots };
    };
    const own = side("Own", "Opponent"), other = side("Opponent", "Own"), pace = (own.possessions + other.possessions) / 2;
    if (!(pace > 60 && pace < 140)) continue;
    table[name] = { games: read("general", "Own", "gamesPlayed") || null, attack: round(100 * own.points / pace), defence: round(100 * other.points / pace), pace: round(pace),
      shooting: round(own.shooting), allowed: round(other.shooting) };
  }
  for (const row of power?.teams || []) {
    const name = TEAM_IDS[row.team?.id];
    if (!name) continue;
    const read = (group, key) => { const v = (row.categories || []).find(c => c.name === group)?.values?.[(powerNames[group] || []).indexOf(key)]; return v == null ? NaN : Number(v); };
    const wins = read("projections", "projectedw");
    if (wins > 0 && wins <= 82) table[name] = { ...table[name], espnWins: round(wins), playoffs: round(read("projections", "probmakeplayoffs"), 0) };
  }
  return table;
}

/* ---------- Players listed as out ---------- */

export const PLAYERS_OUT_URL = "https://lm-api-reads.fantasy.espn.com/apis/v3/games/fba/seasons/2027/segments/0/leaguedefaults/3?view=kona_player_info";
export const PLAYERS_OUT_FILTER = JSON.stringify({ players: { filterInjured: { value: true }, limit: 100, sortPercOwned: { sortAsc: false, sortPriority: 1 },
  filterStatsForTopScoringPeriodIds: { value: 1, additionalValue: ["002027"] } } });

// Points, minutes and games are this season's. A player yet to appear has games: 0.
export function playersOut(data) {
  return (data?.players || []).flatMap(({ player } = {}) => {
    const team = TEAM_IDS[player?.proTeamId];
    if (!team || !player.fullName || player.injuryStatus !== "OUT") return [];
    const season = (player.stats || []).find(s => s.id === "002027" && s.statSourceId === 0), games = Number(season?.stats?.["42"]) || 0;
    return [{ name: player.fullName, team, games, points: games ? round(Number(season.averageStats?.["0"])) || 0 : 0, minutes: games ? round(Number(season.stats?.["40"]) / games) || 0 : 0 }];
  });
}

/* ---------- ESPN headlines ---------- */

export const ESPN_NEWS_URL = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/news?limit=50";

export function espnNews(data) {
  return (Array.isArray(data?.articles) ? data.articles : []).slice(0, 50).map(a => ({
    source: "ESPN",
    headline: String(a.headline || "").slice(0, 180),
    summary: String(a.description || a.story || "").replace(/<[^>]*>/g, "").slice(0, 260),
    published: String(a.published || a.lastModified || ""),
    image: (a.images || []).map(i => String(i.url || "")).find(u => /^https:\/\/(?:[a-z0-9-]+\.)*espncdn\.com\//i.test(u)) || "",
    teams: (a.categories || []).filter(c => c.type === "team" || c.team).map(c => ({ id: String(c.team?.id || c.id || ""), name: String(c.team?.displayName || c.team?.description || c.description || "") })),
    url: String(a.links?.web?.href || a.links?.mobile?.href || ""),
    category: /injur|out for|questionable|doubtful|ruled out|surgery|availability/i.test(a.headline || "") ? "INJURY" :
      /trad|sign|waiv|acquir|deal|contract/i.test(a.headline || "") ? "ROSTER" : "NBA NEWS",
  })).filter(a => a.headline && /^https:\/\/(www\.)?espn\.com\//.test(a.url));
}

/* ---------- League leaders ---------- */

const LEADER_STATS = [
  ["points", "offensive", "avgPoints"], ["rebounds", "general", "avgRebounds"], ["assists", "offensive", "avgAssists"],
  ["threes", "offensive", "avgThreePointFieldGoalsMade"], ["steals", "defensive", "avgSteals"], ["blocks", "defensive", "avgBlocks"],
];
export const leadersUrl = (group, stat) => "https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/statistics/byathlete?isqualified=true&page=1&limit=5&season=2027&seasontype=2&sort=" + encodeURIComponent(group + "." + stat + ":desc");

export function leaderRows(data, group, stat) {
  const at = (data?.categories || []).find(c => c.name === group)?.names?.indexOf(stat) ?? -1;
  return at < 0 ? [] : (data.athletes || []).flatMap(({ athlete, categories }) => {
    const value = Number(categories?.find(c => c.name === group)?.values?.[at] ?? NaN), team = TEAM_IDS[athlete?.teamId];
    return athlete?.displayName && team && Number.isFinite(value) ? [{ id: String(athlete.id || ""), name: athlete.displayName, team, value: round(value) }] : [];
  }).slice(0, 5);
}

/* ---------- Asking ----------
   The server asks first and shares the answer with everyone. ESPN sometimes
   refuses the server, so a phone can then ask for itself with the same code. */

export async function askChances(ids, get) {
  const found = await Promise.allSettled(ids.map(async id => [id, homeChance(await get(chanceUrl(id)))]));
  const chances = Object.fromEntries(found.flatMap(r => r.status === "fulfilled" && r.value[1] !== null ? [r.value] : []));
  if (!Object.keys(chances).length) throw new Error("No chances published");
  return { chances };
}

export async function askLeague(get) {
  const [stats, power] = await Promise.allSettled([get(TEAM_STATS_URL), get(POWER_INDEX_URL)]);
  const teams = leagueTable(stats.value, power.value);
  if (Object.keys(teams).length < 30) throw new Error("Incomplete league table");
  return { teams };
}

export async function askLeaders(get) {
  const found = await Promise.allSettled(LEADER_STATS.map(async ([key, group, stat]) => [key, leaderRows(await get(leadersUrl(group, stat)), group, stat)]));
  const leaders = Object.fromEntries(found.flatMap(r => r.status === "fulfilled" && r.value[1].length ? [r.value] : []));
  // A half-filled board looks broken, so it is all six or nothing.
  if (Object.keys(leaders).length < LEADER_STATS.length) throw new Error("Incomplete leaders");
  return { leaders };
}
