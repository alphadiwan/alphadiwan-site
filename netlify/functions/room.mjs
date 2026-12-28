// Majlis Room: a party game for one shared screen and up to 10 phones.
// The host's screen is the only writer of the room's state; each player writes only their own keys.
// Screens poll this function about once a second, so no extra realtime service is needed.
// Previews write to their own store, so testing never touches live data.
import { getStore } from "@netlify/blobs";
import { createHash, randomInt } from "node:crypto";
import bank from "../../majlis-data/bank.mjs";
import mizan from "../../majlis-data/mizan.mjs";

const MAX_PLAYERS = 10, ROOM_TTL = 6 * 3600e3;
const TIMES = { write: 60e3, vote: 30e3, pick: 15e3, guess: 30e3 };
const PLAN = ["tale", "scale", "tale", "scale", "tale", "scale", "num"];
const COUNTRIES = ["BH", "SA", "AE", "KW", "QA", "OM"];

const hh = s => createHash("sha256").update(s + "|room").digest("hex").slice(0, 24);
const clean = (x, n) => String(x ?? "").replace(/[^a-z0-9]/gi, "").slice(0, n);
const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const pickN = (arr, n) => { const a = [...arr], out = []; while (a.length && out.length < n) out.push(a.splice(randomInt(a.length), 1)[0]); return out; };
const shuffle = a => pickN(a, a.length);

// Text players type is shown on a shared screen, so it is tidied and screened first.
const BAD = ["fuck", "fucking", "shit", "bitch", "cunt", "dick", "pussy", "asshole", "bastard", "slut", "whore", "nigger", "nigga", "fag", "faggot", "porn", "sex",
  "كس", "كسمك", "زب", "زبي", "طيز", "شرموط", "شرموطة", "شرموطه", "قحبة", "قحبه", "منيوك", "منيوكة", "عرص", "خول", "نيك", "ينيك", "متناك", "لوطي", "سكس"];
const norm = s => String(s).toLowerCase().normalize("NFKC").replace(/[\u064B-\u065F\u0670\u0640]/g, "").replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const BADN = new Set(BAD.map(norm));
const tidy = (s, n) => String(s ?? "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, n);
const rude = s => norm(s).split(" ").some(w => BADN.has(w)) || /https?:|www\.|\.com|@|\d{7,}/i.test(s);

// Round content, drawn from the checked question bank and the sourced figures.
const TALE = Object.entries(bank.questions).filter(([, q]) => q.d >= 2 && q.o.en[q.a].length <= 28 && !/NOT|Which of these|Which two/i.test(q.q.en) && !/^\d{4}$/.test(q.o.en[q.a])).map(([id]) => id);
const NUM_METRICS = mizan.metrics.filter(m => m.dir === "high" && m.items.length >= 8);
function buildRound(type, used) {
  if (type === "tale") {
    const id = pickN(TALE.filter(x => !used.has(x)), 1)[0]; used.add(id);
    return { type, qid: id };
  }
  if (type === "scale") {
    for (let k = 0; k < 200; k++) {
      const m = mizan.metrics[randomInt(mizan.metrics.length)], [a, b] = pickN(m.items, 2);
      const ok = m.dir === "low" ? a.value !== b.value : Math.max(a.value, b.value) / Math.min(a.value, b.value) >= 1.15;
      if (ok && !used.has(m.id + a.id + b.id)) { used.add(m.id + a.id + b.id); return { type, mid: m.id, a: a.id, b: b.id }; }
    }
  }
  const m = NUM_METRICS[randomInt(NUM_METRICS.length)], it = m.items[randomInt(m.items.length)];
  return { type: "num", mid: m.id, item: it.id };
}
const metric = id => mizan.metrics.find(m => m.id === id);
const item = (m, id) => m.items.find(i => i.id === id);

// What every screen may see. Owners of fake answers and the truth stay hidden until the reveal.
function publicRound(st) {
  const rd = st.rounds[st.r]; if (!rd) return null;
  const out = { type: rd.type, n: st.r + 1, of: st.rounds.length };
  if (rd.type === "tale") {
    const q = bank.questions[rd.qid];
    out.q = q.q;
    if (st.phase === "vote" || st.phase === "reveal") out.options = rd.options.filter(o => !o.hidden).map(o => ({ id: o.id, text: o.text }));
    if (st.phase === "reveal") { out.truth = rd.options.find(o => o.truth).id; out.fact = q.fact; out.by = rd.options.filter(o => !o.hidden).map(o => ({ id: o.id, owners: o.owners, votes: o.votes || [] })); }
  } else if (rd.type === "scale") {
    const m = metric(rd.mid), A = item(m, rd.a), B = item(m, rd.b);
    out.metric = { ask: m.ask, unit: m.unit, label: m.label, asof: m.asof, dir: m.dir };
    out.sides = [A, B].map(x => ({ country: x.country, name: x.name, hint: x.hint }));
    if (st.phase === "reveal") { out.vals = [A.value, B.value]; out.win = (m.dir === "low" ? A.value < B.value : A.value > B.value) ? 0 : 1; }
  } else {
    const m = metric(rd.mid), it = item(m, rd.item);
    out.metric = { label: m.label, unit: m.unit, asof: m.asof }; out.name = it.name; out.hint = it.hint; out.country = it.country;
    if (st.phase === "reveal") out.answer = it.value;
  }
  if (st.phase === "reveal") out.gains = rd.gains || {};
  return out;
}
function view(st, extra = {}) {
  const players = Object.entries(st.players).map(([id, p]) => ({ id, name: p.name, c: p.c, score: p.score }));
  return { code: st.code, lang: st.lang, phase: st.phase, ends: st.ends, now: Date.now(), players, round: publicRound(st), ...extra };
}

async function doneIds(store, code, st) {
  const kind = { write: "sub", vote: "vote", pick: "pick", guess: "guess" }[st.phase];
  if (!kind) return [];
  const { blobs } = await store.list({ prefix: `rm/${code}/${kind}/${st.r}/` });
  return blobs.map(b => b.key.split("/").pop());
}
const getAll = async (store, code, kind, r) => {
  const { blobs } = await store.list({ prefix: `rm/${code}/${kind}/${r}/` });
  const out = {};
  for (const { key } of blobs) out[key.split("/").pop()] = await store.get(key, { type: "json" });
  return out;
};

// Move the room to its next phase, scoring what was just played.
async function advance(store, st) {
  const rd = st.rounds[st.r], P = st.players, add = (pid, pts) => { if (P[pid]) { P[pid].score += pts; rd.gains[pid] = (rd.gains[pid] || 0) + pts; } };
  if (st.phase === "lobby" || st.phase === "reveal") {
    if (st.phase === "reveal") { if (st.r >= st.rounds.length - 1) { st.phase = "final"; st.ends = null; return; } st.r++; }
    else st.r = 0;
    const t = st.rounds[st.r].type; st.rounds[st.r].gains = {};
    st.phase = t === "tale" ? "write" : t === "scale" ? "pick" : "guess";
    st.ends = Date.now() + TIMES[st.phase];
    return;
  }
  if (st.phase === "write") {
    const q = bank.questions[rd.qid], L = st.lang, truth = q.o[L][q.a];
    const subs = await getAll(store, st.code, "sub", st.r), byText = new Map();
    byText.set(norm(truth), { text: truth, owners: [], truth: true });
    for (const [pid, s] of Object.entries(subs)) {
      if (!s || !P[pid]) continue;
      const k = norm(s.text); if (!k) continue;
      if (byText.has(k)) { if (!byText.get(k).truth) byText.get(k).owners.push(pid); } else byText.set(k, { text: s.text, owners: [pid] });
    }
    // Fill with the question's own wrong options so there are always at least four choices.
    for (const w of shuffle(q.o[L].filter((_, i) => i !== q.a))) { if (byText.size >= 4) break; const k = norm(w); if (!byText.has(k)) byText.set(k, { text: w, owners: [], decoy: true }); }
    rd.options = shuffle([...byText.values()]).map((o, i) => ({ id: "o" + i, ...o }));
    st.phase = "vote"; st.ends = Date.now() + TIMES.vote; return;
  }
  if (st.phase === "vote") {
    const votes = await getAll(store, st.code, "vote", st.r);
    for (const [pid, v] of Object.entries(votes)) {
      const o = rd.options.find(x => x.id === v?.choice && !x.hidden); if (!o || !P[pid] || o.owners.includes(pid)) continue;
      (o.votes = o.votes || []).push(pid);
      if (o.truth) add(pid, 1000); else for (const ow of o.owners) add(ow, 500);
    }
    st.phase = "reveal"; st.ends = null; return;
  }
  if (st.phase === "pick") {
    const m = metric(rd.mid), A = item(m, rd.a), B = item(m, rd.b), win = (m.dir === "low" ? A.value < B.value : A.value > B.value) ? 0 : 1;
    const picks = await getAll(store, st.code, "pick", st.r), start = st.ends - TIMES.pick;
    for (const [pid, p] of Object.entries(picks)) if (p && p.side === win) add(pid, 500 + Math.round(500 * Math.max(0, 1 - (p.t - start) / TIMES.pick)));
    st.phase = "reveal"; st.ends = null; return;
  }
  if (st.phase === "guess") {
    const m = metric(rd.mid), ans = item(m, rd.item).value;
    const g = await getAll(store, st.code, "guess", st.r);
    const ranked = Object.entries(g).filter(([pid, x]) => P[pid] && Number.isFinite(x?.v)).map(([pid, x]) => [pid, Math.abs(x.v - ans)]).sort((a, b) => a[1] - b[1]);
    for (const [pid, err] of ranked) add(pid, Math.max(0, Math.round(1000 * (1 - err / ans))));
    if (ranked.length) for (const [pid, err] of ranked.filter(x => x[1] === ranked[0][1])) add(pid, 1000); // closest wins a bonus
    rd.guesses = Object.fromEntries(ranked.map(([pid]) => [pid, g[pid].v]));
    st.phase = "reveal"; st.ends = null; return;
  }
}

export default async (req, context) => {
  const url = new URL(req.url);
  const live = ["alphadiwan.com", "www.alphadiwan.com"].includes(url.hostname);
  const store = getStore({ name: live ? "majlis" : "majlis-preview", consistency: "strong" });
  const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
  const a = req.method === "GET" ? "view" : String(body.a || "");
  const code = clean(url.searchParams.get("code") || body.code, 4);
  const skey = `rm/${code}/state`;

  if (a === "create") {
    const hk = clean(body.hk, 40); if (hk.length < 16) return json({ error: "host" }, 400);
    let c = "", st = null;
    for (let k = 0; k < 20; k++) { c = String(randomInt(1000, 10000)); st = await store.get(`rm/${c}/state`, { type: "json" }); if (!st || Date.now() - st.created > ROOM_TTL) break; }
    const used = new Set();
    const room = { code: c, hk: hh(hk), lang: body.lang === "en" ? "en" : "ar", created: Date.now(), phase: "lobby", r: -1, ends: null, players: {}, rounds: PLAN.map(t => buildRound(t, used)) };
    await store.setJSON(`rm/${c}/state`, room);
    return json(view(room, { host: true }));
  }

  const st = code.length === 4 ? await store.get(skey, { type: "json" }) : null;
  if (!st || Date.now() - st.created > ROOM_TTL) return json({ error: "noroom" }, 404);
  const isHost = hh(clean(url.searchParams.get("hk") || body.hk, 40)) === st.hk;
  const pid = clean(url.searchParams.get("pid") || body.pid, 40);

  if (a === "view") {
    if (isHost) {
      // The host's screen folds newly joined players into the room.
      const { blobs } = await store.list({ prefix: `rm/${code}/p/` });
      let changed = false;
      for (const { key } of blobs) {
        const id = key.split("/").pop();
        if (!st.players[id] && Object.keys(st.players).length < MAX_PLAYERS) { const p = await store.get(key, { type: "json" }); if (p) { st.players[id] = { name: p.name, c: p.c, score: 0 }; changed = true; } }
      }
      if (changed) await store.setJSON(skey, st);
      const done = await doneIds(store, code, st);
      const rd = st.rounds[st.r];
      return json(view(st, { host: true, done, guesses: st.phase === "reveal" && rd?.type === "num" ? rd.guesses : undefined }));
    }
    const done = pid ? (await doneIds(store, code, st)).includes(pid) : false;
    return json(view(st, { me: st.players[pid] ? pid : null, done }));
  }

  if (a === "join") {
    if (pid.length < 8) return json({ error: "device" }, 400);
    const name = tidy(body.name, 16), c = clean(body.c, 2).toUpperCase();
    if (!name || rude(name)) return json({ error: "name" }, 400);
    if (!COUNTRIES.includes(c)) return json({ error: "country" }, 400);
    if (!st.players[pid] && st.phase !== "lobby") return json({ error: "started" }, 409);
    if (!st.players[pid] && Object.keys(st.players).length >= MAX_PLAYERS) return json({ error: "full" }, 409);
    await store.setJSON(`rm/${code}/p/${pid}`, { name, c });
    return json({ ok: true });
  }

  if (["start", "next", "hide"].includes(a)) {
    if (!isHost) return json({ error: "host" }, 403);
    if (a === "start" && (st.phase !== "lobby" || Object.keys(st.players).length < 2)) return json({ error: "players" }, 409);
    if (a === "hide") {
      const rd = st.rounds[st.r], o = rd?.options?.find(x => x.id === body.opt);
      if (st.phase !== "vote" || !o || o.truth) return json({ error: "hide" }, 409);
      o.hidden = true;
    } else if (st.phase !== "final") await advance(store, st);
    await store.setJSON(skey, st);
    return json(view(st, { host: true, done: [] }));
  }

  if (["submit", "vote", "pick", "guess"].includes(a)) {
    if (!st.players[pid]) return json({ error: "player" }, 403);
    const want = { submit: "write", vote: "vote", pick: "pick", guess: "guess" }[a];
    if (st.phase !== want || Number(body.r) !== st.r) return json({ error: "phase" }, 409);
    const rd = st.rounds[st.r], k = (kind, v) => store.setJSON(`rm/${code}/${kind}/${st.r}/${pid}`, v);
    if (a === "submit") {
      const text = tidy(body.text, 40), q = bank.questions[rd.qid];
      if (!text) return json({ error: "empty" }, 400);
      if (rude(text)) return json({ error: "rude" }, 400);
      if (norm(text) === norm(q.o.ar[q.a]) || norm(text) === norm(q.o.en[q.a])) return json({ error: "truth" }, 400);
      await k("sub", { text });
    }
    if (a === "vote") { const o = rd.options.find(x => x.id === body.choice && !x.hidden); if (!o) return json({ error: "choice" }, 400); if (o.owners.includes(pid)) return json({ error: "own" }, 400); await k("vote", { choice: o.id }); }
    if (a === "pick") { if (![0, 1].includes(body.side)) return json({ error: "side" }, 400); await k("pick", { side: body.side, t: Date.now() }); }
    if (a === "guess") { const v = Number(body.v); if (!Number.isFinite(v) || v < 0) return json({ error: "number" }, 400); await k("guess", { v }); }
    return json({ ok: true });
  }
  return json({ error: "action" }, 400);
};

export const config = { path: "/api/room" };
