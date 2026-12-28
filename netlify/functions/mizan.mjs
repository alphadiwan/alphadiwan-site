// Majlis Mizan: a daily higher-or-lower run of GCC figures, the same for everyone, one life.
// Values never reach the browser before the player picks. Each finished run is one key, and the league counts them.
// Previews write to their own store, so testing never touches live data.
import { getStore } from "@netlify/blobs";
import { createHash } from "node:crypto";
import data from "../../majlis-data/mizan.mjs";

const EPOCH = Date.UTC(2026, 11, 28); // keep in step with majlis.mjs: run #1 is the same day as Daily 5 #1
const OFFSET = 3 * 3600e3;
const ROUNDS = 20;
const COUNTRIES = ["BH", "SA", "AE", "KW", "QA", "OM"];
const NET_CAP = 25;
const LEAGUE_TTL = 60e3;

const h = s => createHash("sha256").update(s + "|mizan").digest("hex").slice(0, 20);
const clean = (x, n) => String(x ?? "").replace(/[^a-z0-9]/gi, "").slice(0, n);
const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const dayNo = (t = Date.now()) => Math.floor((t + OFFSET - EPOCH) / 864e5);
const nextAt = d => EPOCH + (d + 1) * 864e5 - OFFSET;

// Seeded random numbers, so every player gets the same run on the same day.
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const clear = (m, a, b) => m.dir === "low" ? a.value !== b.value : Math.max(a.value, b.value) / Math.min(a.value, b.value) >= 1.08;

const cache = new Map();
function runFor(d) {
  if (cache.has(d)) return cache.get(d);
  const r = rng(d * 7919 + 17), used = new Set(), out = [];
  const pool = data.metrics.flatMap(m => m.items.map(() => m)); // bigger measures come up more often
  let guard = 0, lastMetric = null;
  while (out.length < ROUNDS && guard++ < 5000) {
    const m = pool[Math.floor(r() * pool.length)];
    if (m.id === lastMetric && data.metrics.length > 1) continue;
    const a = m.items[Math.floor(r() * m.items.length)], b = m.items[Math.floor(r() * m.items.length)];
    const key = [m.id, a.id, b.id].sort().join("|");
    if (a === b || used.has(key) || !clear(m, a, b)) continue;
    used.add(key); lastMetric = m.id; out.push({ m, a, b });
  }
  cache.set(d, out);
  return out;
}
// The first card shows its figure; the player swipes the second card up (its figure is bigger) or down (smaller).
const side = it => ({ country: it.country, name: it.name, hint: it.hint });
const pub = p => ({ metric: { id: p.m.id, unit: p.m.unit, label: p.m.label, asof: p.m.asof, years: p.m.dir === "low" }, sides: [side(p.a), side(p.b)], known: p.a.value });
const winner = p => (p.b.value > p.a.value ? 1 : 0); // 1 = up, 0 = down
const reveal = p => ({ vals: [p.a.value, p.b.value], win: winner(p) });

async function league(store, d) {
  const cacheKey = `m/agg/${d}`;
  const cached = await store.get(cacheKey, { type: "json" });
  if (cached && Date.now() - cached.at < LEAGUE_TTL) return cached;
  const tally = async days => {
    const t = Object.fromEntries(COUNTRIES.map(c => [c, { c, players: 0, pts: 0 }]));
    for (const day of days) {
      if (day < 0) continue;
      const { blobs } = await store.list({ prefix: `m/r/${day}/` });
      for (const { key } of blobs) {
        const [, , , c, s] = key.split("/");
        if (t[c]) { t[c].players++; t[c].pts += Number(s) || 0; }
      }
    }
    return COUNTRIES.map(c => ({ ...t[c], avg: t[c].players ? +(t[c].pts / t[c].players).toFixed(2) : 0 }))
      .sort((a, b) => b.avg - a.avg || b.players - a.players);
  };
  const out = { at: Date.now(), max: ROUNDS, today: await tally([d]), week: await tally([0, 1, 2, 3, 4, 5, 6].map(k => d - k)) };
  await store.setJSON(cacheKey, out);
  return out;
}

export default async (req, context) => {
  const url = new URL(req.url);
  const live = ["alphadiwan.com", "www.alphadiwan.com"].includes(url.hostname);
  const store = getStore({ name: live ? "majlis" : "majlis-preview", consistency: "strong" });
  const d = dayNo(), run = runFor(d);

  if (req.method === "GET" && url.searchParams.has("league")) return json({ n: d + 1, ...(await league(store, d)) });

  if (req.method === "GET") {
    const dev = clean(url.searchParams.get("d"), 40);
    const me = dev.length >= 8 ? await store.get(`m/p/${d}/${h(dev)}`, { type: "json" }) : null;
    const k = me ? me.a.length : 0;
    const seen = run.slice(0, k).map(p => ({ ...pub(p), ...reveal(p) }));
    return json({ day: d, n: d + 1, next: nextAt(d), rounds: ROUNDS, me, seen, cur: me?.done ? null : pub(run[k]) });
  }

  if (req.method !== "POST") return json({ error: "method" }, 405);
  const body = await req.json().catch(() => ({}));
  const dev = clean(body.d, 40), c = clean(body.c, 2).toUpperCase();
  const i = Number(body.i), ch = Number(body.ch);
  if (dev.length < 8) return json({ error: "device" }, 400);
  if (Number(body.day) !== d) return json({ stale: true, day: d }, 409);
  if (!COUNTRIES.includes(c)) return json({ error: "country" }, 400);
  if (![-1, 0, 1].includes(ch)) return json({ error: "choice" }, 400); // -1 = time ran out

  const pkey = `m/p/${d}/${h(dev)}`;
  let me = await store.get(pkey, { type: "json" });
  if (!me) {
    const ip = context.ip || req.headers.get("x-nf-client-connection-ip") || "0";
    const netPrefix = `m/ip/${d}/${h(ip)}/`;
    const { blobs } = await store.list({ prefix: netPrefix });
    if (blobs.length >= NET_CAP) return json({ capped: true }, 429);
    await store.set(netPrefix + h(dev), "1");
    me = { c, a: [], done: false, score: 0 };
  }
  if (me.done || i !== me.a.length || i >= ROUNDS) return json({ error: "order", me }, 409);

  const p = run[i], rv = reveal(p), right = ch === rv.win;
  me.a.push(ch);
  if (right) me.score++;
  me.done = !right || me.a.length === ROUNDS;
  await store.setJSON(pkey, me);
  if (me.done) await store.set(`m/r/${d}/${me.c}/${me.score}/${h(dev)}`, "1", { onlyIfNew: true });
  return json({ right, ...rv, done: me.done, score: me.score, next: me.done ? null : pub(run[i + 1]) });
};

export const config = { path: "/api/mizan" };
