import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const read = f => fs.readFileSync(new URL("../public/" + f, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const TEAM_DATA = vm.runInNewContext(read("index.html").match(/const TEAM_DATA = (\[[\s\S]*?\n\]);/)[1]);
const context = { TEAM_DATA, state: {}, console, Intl, Date, Math, Event: class {}, document: { addEventListener() {}, getElementById: () => null }, addEventListener() {}, dispatchEvent() {}, fetch: async () => { throw new Error("offline"); } };
context.window = context; vm.createContext(context);
for (const f of ["season-model.js", "nba-news.js", "daily-brief.js"]) vm.runInContext(read(f), context);
const { cvNews, cvDailyBrief, cvModel } = context;
const TEAMS = TEAM_DATA.map(t => t[0]), NOW = Date.parse("2026-12-28T08:00:00Z"); // 7 pm in Sydney

const story = (headline, teams = [], hoursAgo = 5, summary = "") => ({ headline, summary, published: new Date(NOW - hoursAgo * 3600000).toISOString(), url: "https://www.espn.com/nba/story/_/id/" + headline.length + hoursAgo, teams: teams.map(name => ({ name })) });
const about = a => [...cvNews.relatedTeams(a)].map(t => t[0]);
const forecast = cvModel.teams({}, Object.fromEntries(TEAMS.map((t, i) => [t, 25 + i])));
context.cvCompetition = { forecast: () => forecast };
const OWNERS = ["ANA", "BEN", "CAL", "DEE", "EVA", "FIN"], CHANCE = [40, 30, 20, 9, 1, 0];
const rows = OWNERS.map((name, i) => ({ name, w: 80, l: 75, left: 255, projected: 215 - i * 3, variance: 120, probability: CHANCE[i], teams: TEAMS.filter((_, t) => t % 6 === i).map(n => ({ name: n })) }));
const game = (id, home, away, hs, as, when, status = "FINAL") => ({ id, home, away, homeScore: hs, awayScore: as, homeWinner: status === "FINAL" && hs > as, awayWinner: status === "FINAL" && as > hs, status, date: new Date(when) });
const pick = extra => cvDailyBrief.pick({ rows, records: {}, now: NOW, ...extra });
const tags = items => [...items].map(i => i.tag);

test("a story belongs to the player's team, not the opponent", () => {
  assert.deepEqual(about(story("Victor Wembanyama to sit out Hawks matchup after Christmas Day ankle sprain", ["San Antonio Spurs"])), ["San Antonio Spurs"]);
  assert.deepEqual(about(story("Tyler Herro (back) returns to Bucks' starting lineup vs. Magic", ["Milwaukee Bucks"])), ["Milwaukee Bucks"]);
  assert.deepEqual(about(story("76ers rule out LeBron James (lower back) vs. Clippers", ["Philadelphia 76ers"])), ["Philadelphia 76ers"]);
  assert.deepEqual(about(story("Gary Trent Jr. released by Bucks, expected to sign with Blazers")), ["Milwaukee Bucks", "Portland Trail Blazers"]);
});

test("stories get the right label, and talk is not news", () => {
  const kind = h => cvNews.newsKind({ headline: h });
  assert.equal(kind("Victor Wembanyama to sit out Hawks matchup after Christmas Day ankle sprain"), "INJURY");
  assert.equal(kind("Pistons' Cunningham (knee) to miss at least two more weeks"), "INJURY");
  assert.equal(kind("Bulls' Caleb Wilson shakes off rust, adjusts to bench role in return from injury"), "BACK IN ACTION");
  assert.equal(kind("Tyler Herro (back) returns to Bucks' starting lineup vs. Magic"), "BACK IN ACTION");
  assert.equal(kind("Knicks sign Karl-Anthony Towns to four-year extension"), "ROSTER MOVE");
  assert.equal(kind("Suns acquire Jalen Green in trade with Rockets"), "TRADE");
  assert.equal(kind("Grizzlies' Ja Morant suspended 25 games"), "SUSPENSION");
  assert.equal(kind("Star guard requests trade from Hawks"), "RUMOUR");
  for (const h of ["Knicks' Josh Hart reflects on his own contract hopes after KAT extension", "Jenkins: Terminating Gary Trent Jr.'s contract was 'best decision' for Bucks", "Oklahoma City Thunder vs. Houston Rockets: Game Highlights", "NBA Power Rankings: Lakers continue to cement contender status", "Fantasy adds, NBA bets to make Sunday"]) assert.equal(kind(h), null, h);
});

test("serious news about contenders comes first, one story per team, two at most", () => {
  const [ana, , , , eva] = OWNERS.map((_, i) => TEAMS[i]);
  const items = pick({ articles: [
    story("Smith questionable with sore foot", [ana], 2), story("Jones to miss six weeks after surgery", [ana], 20), story("Jones injury update: exits practice", [ana], 30),
    story("Brown to miss six weeks after surgery", [eva], 20), story("White signs two-year deal", [TEAMS[1]], 3)] });
  const news = [...items].filter(i => i.report);
  assert.equal(news.length, 2);
  assert.match(news[0].title, /^Jones to miss/); assert.equal(news[0].owner, "ANA");
  assert.match(news[1].title, /^Brown/);
});

test("'out tonight' disappears once the game has been played", () => {
  const a = story("Smith ruled out vs. Magic", [TEAMS[0]], 8), g = game("1", TEAMS[0], TEAMS[7], 100, 95, NOW - 6 * 3600000);
  assert.ok(tags(pick({ articles: [a] })).includes("INJURY"));
  assert.ok(!tags(pick({ articles: [a], recent: [g] })).includes("INJURY"));
});

test("a day that has just started does not replace yesterday's results", () => {
  const yesterday = [game("1", TEAMS[0], TEAMS[1], 110, 100, NOW - 30 * 3600000), game("2", TEAMS[6], TEAMS[2], 110, 100, NOW - 29 * 3600000)];
  const today = [game("3", TEAMS[1], TEAMS[2], 100, 90, NOW - 4 * 3600000), game("4", TEAMS[3], TEAMS[4], 0, 0, NOW + 3600000, "SCHEDULED")];
  const first = pick({ recent: yesterday, games: today })[0];
  assert.equal(first.tag, "LATEST RESULTS"); assert.match(first.title, /^ANA had the best day, 2–0/); assert.match(first.copy, /finished yesterday\.$/);
  const done = pick({ recent: yesterday, games: [today[0]] })[0];
  assert.match(done.title, /^BEN had the best day, 1–0/); assert.match(done.copy, /finished today\.$/);
});

test("small daily wobbles in title chance are not a story", () => {
  const snap = p => [{ key: "2026-12-27", model: 2, demo: false, rows: OWNERS.map((name, i) => ({ name, probability: p[i] })) }];
  assert.ok(!tags(pick({ snapshots: snap([38, 32, 20, 9, 1, 0]) })).includes("TITLE RACE"));
  const moved = [...pick({ snapshots: snap([33, 36, 21, 9, 1, 0]) })].find(i => i.tag === "TITLE RACE");
  assert.equal(moved.title, "ANA up to 40%"); assert.match(moved.copy, /since yesterday: ANA \+7 to 40%, BEN −6 to 30%\./);
  const old = snap([10, 60, 20, 9, 1, 0]).map(s => ({ ...s, model: undefined }));
  assert.ok(!tags(pick({ snapshots: old })).includes("TITLE RACE"), "older odds used a different method");
});

test("upsets are found and the biggest upcoming game is named", () => {
  const strong = TEAMS[29], weak = TEAMS[0], upset = game("9", strong, weak, 98, 104, NOW - 5 * 3600000);
  const next = game("10", TEAMS[7], TEAMS[6], 0, 0, NOW + 15 * 3600000, "SCHEDULED");
  const items = [...pick({ recent: [upset], tomorrow: [next] })];
  const u = items.find(i => i.tag === "UPSET"); assert.equal(u.title, weak); assert.match(u.copy, /with only about a \d+% chance/);
  const g = items.find(i => i.tag.startsWith("BIGGEST GAME")); assert.equal(g.tag, "BIGGEST GAME TOMORROW"); assert.match(g.copy, /title chance goes to \d+% if the/);
});

test("never more than five cards", () => {
  const many = Array.from({ length: 20 }, (_, i) => story("Player" + i + " Name" + i + " to miss six weeks", [TEAMS[i]], i));
  const games = Array.from({ length: 10 }, (_, i) => game("g" + i, TEAMS[i], TEAMS[29 - i], 100 + i, 99, NOW - (4 + i / 10) * 3600000));
  assert.ok(pick({ articles: many, recent: games }).length <= 5);
  assert.equal(cvDailyBrief.pick({ rows: [], now: NOW }).length, 0);
});
