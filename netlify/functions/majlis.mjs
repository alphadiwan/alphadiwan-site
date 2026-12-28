// Majlis Daily 5: five GCC questions a day, the same for everyone, plus a country league.
// Answers never reach the browser before the player answers: each answer is checked here, one at a time, in order.
// Results are stored one key per player (no shared counters), and the league is counted by listing those keys.
// Previews write to their own store, so testing never touches live data.
import { getStore } from "@netlify/blobs";
import { createHash } from "node:crypto";
import bank from "../../majlis-data/bank.mjs";

// Game #1 is the first Gulf day (UTC+3) of this date. Set to the launch day when the game goes live.
const EPOCH = Date.UTC(2026, 11, 28);
const OFFSET = 3 * 3600e3;
const COUNTRIES = ["BH", "SA", "AE", "KW", "QA", "OM"];
const NET_CAP = 25; // players per network per day
const LEAGUE_TTL = 60e3;

const h = s => createHash("sha256").update(s + "|majlis").digest("hex").slice(0, 20);
const clean = (x, n) => String(x ?? "").replace(/[^a-z0-9]/gi, "").slice(0, n);
const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store" } });

const dayNo = (t = Date.now()) => Math.floor((t + OFFSET - EPOCH) / 864e5);
const nextAt = d => EPOCH + (d + 1) * 864e5 - OFFSET;
const idsFor = d => bank.days[((d % bank.days.length) + bank.days.length) % bank.days.length];
const pub = id => { const q = bank.questions[id]; return { id, cat: q.cat, d: q.d, q: q.q, o: q.o }; };

async function league(store, d) {
  const cacheKey = `agg/${d}`;
  const cached = await store.get(cacheKey, { type: "json" });
  if (cached && Date.now() - cached.at < LEAGUE_TTL) return cached;
  const tally = async days => {
    const t = Object.fromEntries(COUNTRIES.map(c => [c, { c, players: 0, pts: 0 }]));
    for (const day of days) {
      if (day < 0) continue;
      const { blobs } = await store.list({ prefix: `r/${day}/` });
      for (const { key } of blobs) {
        const [, , c, s] = key.split("/");
        if (t[c]) { t[c].players++; t[c].pts += Number(s) || 0; }
      }
    }
    return COUNTRIES.map(c => ({ ...t[c], avg: t[c].players ? +(t[c].pts / t[c].players).toFixed(2) : 0 }))
      .sort((a, b) => b.avg - a.avg || b.players - a.players);
  };
  const out = { at: Date.now(), today: await tally([d]), week: await tally([0, 1, 2, 3, 4, 5, 6].map(k => d - k)) };
  await store.setJSON(cacheKey, out);
  return out;
}

export default async (req, context) => {
  const live = (context.deploy?.context || process.env.CONTEXT) === "production";
  const store = getStore({ name: live ? "majlis" : "majlis-preview", consistency: "strong" });
  const url = new URL(req.url);
  const d = dayNo();

  if (req.method === "GET" && url.searchParams.has("league")) return json({ n: d + 1, ...(await league(store, d)) });

  if (req.method === "GET") {
    const dev = clean(url.searchParams.get("d"), 40);
    const me = dev.length >= 8 ? await store.get(`p/${d}/${h(dev)}`, { type: "json" }) : null;
    const ids = idsFor(d);
    // Give back the answers this player has already been shown, so a reload can redraw them.
    const seen = me ? me.a.map((_, i) => ({ a: bank.questions[ids[i]].a, fact: bank.questions[ids[i]].fact })) : [];
    return json({ day: d, n: d + 1, next: nextAt(d), qs: ids.map(pub), me, seen });
  }

  if (req.method !== "POST") return json({ error: "method" }, 405);
  const body = await req.json().catch(() => ({}));
  const dev = clean(body.d, 40), c = clean(body.c, 2).toUpperCase();
  const i = Number(body.i), ch = Number(body.ch);
  if (dev.length < 8) return json({ error: "device" }, 400);
  if (Number(body.day) !== d) return json({ stale: true, day: d }, 409);
  if (!COUNTRIES.includes(c)) return json({ error: "country" }, 400);
  if (!(ch >= -1 && ch <= 3)) return json({ error: "choice" }, 400); // -1 = time ran out

  const pkey = `p/${d}/${h(dev)}`;
  let me = await store.get(pkey, { type: "json" });
  if (!me) {
    const ip = context.ip || req.headers.get("x-nf-client-connection-ip") || "0";
    const netPrefix = `ip/${d}/${h(ip)}/`;
    const { blobs } = await store.list({ prefix: netPrefix });
    if (blobs.length >= NET_CAP) return json({ capped: true }, 429);
    await store.set(netPrefix + h(dev), "1");
    me = { c, a: [], r: [] };
  }
  if (i !== me.a.length || i > 4) return json({ error: "order", me }, 409);

  const ids = idsFor(d), q = bank.questions[ids[i]];
  const right = ch === q.a ? 1 : 0;
  me.a.push(ch); me.r.push(right);
  const done = me.a.length === 5;
  if (done) me.score = me.r.reduce((s, x) => s + x, 0);
  await store.setJSON(pkey, me);
  if (done) await store.set(`r/${d}/${me.c}/${me.score}/${h(dev)}`, "1", { onlyIfNew: true });
  return json({ right: !!right, a: q.a, fact: q.fact, done, score: me.score ?? null, c: me.c });
};

export const config = { path: "/api/majlis" };
