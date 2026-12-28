// Majlis Daily 5: five hands-on GCC rounds a day, the same for everyone, plus a country league.
// Round types: a quick question, a number slider, a timeline, a map tap and a ranking.
// Answers never reach the browser before the player commits; each round is scored here, in order.
// Results are stored one key per player (no shared counters), and the league is counted by listing those keys.
// Previews write to their own store, so testing never touches live data.
import { getStore } from "@netlify/blobs";
import { createHash } from "node:crypto";
import bank from "../../majlis-data/bank.mjs";
import mizan from "../../majlis-data/mizan.mjs";
import places from "../../majlis-data/places.mjs";

// Game #1 is the first Gulf day (UTC+3) of this date. Set to the launch day when the game goes live.
const EPOCH = Date.UTC(2026, 11, 28);
const OFFSET = 3 * 3600e3;
const COUNTRIES = ["BH", "SA", "AE", "KW", "QA", "OM"];
const NET_CAP = 25, LEAGUE_TTL = 60e3, MAX = 500;
const YEAR_MIN = 1900, YEAR_MAX = 2025;

const h = s => createHash("sha256").update(s + "|majlis").digest("hex").slice(0, 20);
const clean = (x, n) => String(x ?? "").replace(/[^a-z0-9]/gi, "").slice(0, n);
const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const dayNo = (t = Date.now()) => Math.floor((t + OFFSET - EPOCH) / 864e5);
const nextAt = d => EPOCH + (d + 1) * 864e5 - OFFSET;
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const perm = (n, seed) => { const r = rng(seed), a = [...Array(n).keys()]; for (let i = n - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const at = (arr, p, d) => arr[p[((d % arr.length) + arr.length) % arr.length]];

// Pools for each round type, from the checked question bank, the sourced figures and the sourced map places.
const NUM = mizan.metrics.filter(m => m.dir === "high").flatMap(m => m.items.map(it => ({ m, it })));
const YEARS = mizan.metrics.filter(m => m.dir === "low").flatMap(m => m.items.filter(it => it.value >= YEAR_MIN && it.value <= YEAR_MAX).map(it => ({ m, it })));
const RANKABLE = mizan.metrics.filter(m => m.dir === "high" && m.items.length >= 6);
const P_NUM = perm(NUM.length, 101), P_YEAR = perm(YEARS.length, 202), P_MAP = perm(places.length, 303);

function roundsFor(d) {
  const r = rng(d * 7919 + 5), mcId = bank.days[((d % bank.days.length) + bank.days.length) % bank.days.length][((d % 5) + 5) % 5];
  const num = at(NUM, P_NUM, d), yr = at(YEARS, P_YEAR, d), pl = at(places, P_MAP, d);
  const vals = num.m.items.map(x => x.value), lo = Math.min(...vals), hi = Math.max(...vals);
  const log = hi / Math.max(lo, 1e-9) > 40;
  let rank = null;
  for (let k = 0; k < 400 && !rank; k++) {
    const m = RANKABLE[Math.floor(r() * RANKABLE.length)], pick = [];
    const shuffled = m.items.map(it => [r(), it]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
    for (const it of shuffled) if (pick.every(p => Math.max(p.value, it.value) / Math.min(p.value, it.value) >= 1.15)) { pick.push(it); if (pick.length === 4) break; }
    if (pick.length === 4) rank = { m, items: pick };
  }
  const rounds = [
    { t: "mc", id: mcId },
    { t: "num", m: num.m, it: num.it, range: { min: log ? +(lo / 2).toPrecision(2) : 0, max: +(hi * 1.25).toPrecision(2), log } },
    { t: "year", m: yr.m, it: yr.it },
    { t: "map", pl },
    { t: "rank", m: rank.m, items: rank.items },
  ];
  return perm(5, d * 31 + 7).map(i => rounds[i]);
}
const cache = new Map();
const daily = d => { if (!cache.has(d)) cache.set(d, roundsFor(d)); return cache.get(d); };

const side = it => ({ id: it.id, country: it.country, name: it.name, hint: it.hint });
function pub(rd) {
  if (rd.t === "mc") { const q = bank.questions[rd.id]; return { t: "mc", cat: q.cat, q: q.q, o: q.o }; }
  if (rd.t === "num") return { t: "num", item: side(rd.it), label: rd.m.label, unit: rd.m.unit, asof: rd.m.asof, range: rd.range };
  if (rd.t === "year") return { t: "year", item: side(rd.it), label: rd.m.label, range: { min: YEAR_MIN, max: YEAR_MAX } };
  if (rd.t === "map") return { t: "map", place: { country: rd.pl.country, name: rd.pl.name, clue: rd.pl.clue } };
  if (rd.t === "rank") return { t: "rank", label: rd.m.label, unit: rd.m.unit, asof: rd.m.asof, items: [...rd.items].sort((a, b) => a.id.localeCompare(b.id)).map(side) };
}
const km = (a, b, c, d) => { const toR = x => x * Math.PI / 180, dLa = toR(c - a), dLo = toR(d - b); const s = Math.sin(dLa / 2) ** 2 + Math.cos(toR(a)) * Math.cos(toR(c)) * Math.sin(dLo / 2) ** 2; return 2 * 6371 * Math.asin(Math.sqrt(s)); };

// Score one answer out of 100 and say what the truth was.
function score(rd, ans) {
  if (rd.t === "mc") { const q = bank.questions[rd.id], ch = Number(ans?.ch); return { pts: ch === q.a ? 100 : 0, reveal: { a: q.a, ch, fact: q.fact } }; }
  if (rd.t === "num") {
    const v = Number(ans?.v), a = rd.it.value, ok = Number.isFinite(v) && v > 0;
    return { pts: ok ? Math.max(0, Math.round(100 * (1 - Math.abs(Math.log(v / a)) / Math.log(2)))) : 0, reveal: { answer: a, v: ok ? v : null } };
  }
  if (rd.t === "year") {
    const y = Math.round(Number(ans?.y)), a = rd.it.value, ok = Number.isFinite(y);
    return { pts: ok ? Math.max(0, 100 - 5 * Math.abs(y - a)) : 0, reveal: { answer: a, y: ok ? y : null } };
  }
  if (rd.t === "map") {
    const la = Number(ans?.lat), lo = Number(ans?.lon), ok = Number.isFinite(la) && Number.isFinite(lo) && Math.abs(la) <= 90 && Math.abs(lo) <= 180;
    const dist = ok ? km(la, lo, rd.pl.lat, rd.pl.lon) : null;
    const pts = ok ? (dist <= 30 ? 100 : Math.max(0, Math.round(100 * (1 - (dist - 30) / 570)))) : 0;
    return { pts, reveal: { lat: rd.pl.lat, lon: rd.pl.lon, km: dist == null ? null : Math.round(dist), guess: ok ? { lat: la, lon: lo } : null } };
  }
  if (rd.t === "rank") {
    const truth = [...rd.items].sort((a, b) => b.value - a.value).map(x => x.id);
    const order = Array.isArray(ans?.order) ? ans.order.map(String).slice(0, 4) : [];
    return { pts: truth.reduce((s, id, i) => s + (order[i] === id ? 25 : 0), 0), reveal: { order: truth, values: Object.fromEntries(rd.items.map(x => [x.id, x.value])), mine: order } };
  }
}

async function league(store, d) {
  const cacheKey = `agg2/${d}`;
  const cached = await store.get(cacheKey, { type: "json" });
  if (cached && Date.now() - cached.at < LEAGUE_TTL) return cached;
  const tally = async days => {
    const t = Object.fromEntries(COUNTRIES.map(c => [c, { c, players: 0, pts: 0 }]));
    for (const day of days) {
      if (day < 0) continue;
      const { blobs } = await store.list({ prefix: `r2/${day}/` });
      for (const { key } of blobs) { const [, , c, s] = key.split("/"); if (t[c]) { t[c].players++; t[c].pts += Number(s) || 0; } }
    }
    return COUNTRIES.map(c => ({ ...t[c], avg: t[c].players ? Math.round(t[c].pts / t[c].players) : 0 })).sort((a, b) => b.avg - a.avg || b.players - a.players);
  };
  const out = { at: Date.now(), max: MAX, today: await tally([d]), week: await tally([0, 1, 2, 3, 4, 5, 6].map(k => d - k)) };
  await store.setJSON(cacheKey, out);
  return out;
}

export default async (req, context) => {
  const url = new URL(req.url);
  const live = ["alphadiwan.com", "www.alphadiwan.com"].includes(url.hostname);
  const store = getStore({ name: live ? "majlis" : "majlis-preview", consistency: "strong" });
  const d = dayNo(), rounds = daily(d);

  if (req.method === "GET" && url.searchParams.has("league")) return json({ n: d + 1, ...(await league(store, d)) });

  if (req.method === "GET") {
    const dev = clean(url.searchParams.get("d"), 40);
    const me = dev.length >= 8 ? await store.get(`p2/${d}/${h(dev)}`, { type: "json" }) : null;
    return json({ day: d, n: d + 1, next: nextAt(d), max: MAX, rounds: rounds.map(pub), me });
  }

  if (req.method !== "POST") return json({ error: "method" }, 405);
  const body = await req.json().catch(() => ({}));
  const dev = clean(body.d, 40), c = clean(body.c, 2).toUpperCase(), i = Number(body.i);
  if (dev.length < 8) return json({ error: "device" }, 400);
  if (Number(body.day) !== d) return json({ stale: true, day: d }, 409);
  if (!COUNTRIES.includes(c)) return json({ error: "country" }, 400);

  const pkey = `p2/${d}/${h(dev)}`;
  let me = await store.get(pkey, { type: "json" });
  if (!me) {
    const ip = context.ip || req.headers.get("x-nf-client-connection-ip") || "0";
    const netPrefix = `ip2/${d}/${h(ip)}/`;
    const { blobs } = await store.list({ prefix: netPrefix });
    if (blobs.length >= NET_CAP) return json({ capped: true }, 429);
    await store.set(netPrefix + h(dev), "1");
    me = { c, pts: [], rev: [] };
  }
  if (i !== me.pts.length || i > 4) return json({ error: "order", me }, 409);

  const res = score(rounds[i], body.ans || {});
  me.pts.push(res.pts); me.rev.push(res.reveal);
  const done = me.pts.length === 5;
  if (done) me.score = me.pts.reduce((s, x) => s + x, 0);
  await store.setJSON(pkey, me);
  if (done) await store.set(`r2/${d}/${me.c}/${me.score}/${h(dev)}`, "1", { onlyIfNew: true });
  return json({ pts: res.pts, reveal: res.reveal, done, score: me.score ?? null, c: me.c });
};

export const config = { path: "/api/majlis" };
