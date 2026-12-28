// Shared bits for the Majlis Games pages: storage, language, countries, sound, buzz and the league table.
(() => {
  const C = {
    BH: { f: "🇧🇭", ar: "البحرين", en: "Bahrain" }, SA: { f: "🇸🇦", ar: "السعودية", en: "Saudi Arabia" }, AE: { f: "🇦🇪", ar: "الإمارات", en: "UAE" },
    KW: { f: "🇰🇼", ar: "الكويت", en: "Kuwait" }, QA: { f: "🇶🇦", ar: "قطر", en: "Qatar" }, OM: { f: "🇴🇲", ar: "عُمان", en: "Oman" }
  };
  const KEY = "ad_majlis_v1";
  const S = Object.assign({ dev: null, c: null, lang: "ar", hist: {}, mz: {}, sound: true }, JSON.parse(localStorage.getItem(KEY) || "{}"));
  S.hist = S.hist || {}; S.mz = S.mz || {}; S.d5 = S.d5 || {};
  if (!S.dev) S.dev = [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, "0")).join("");
  const save = () => localStorage.setItem(KEY, JSON.stringify(S)); save();
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const fmt = (v, dp = 1) => Number(v).toLocaleString("en-US", { maximumFractionDigits: dp });

  async function api(url, method = "GET", body) {
    const r = await fetch(url, method === "GET" ? { cache: "no-store" } : { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.status, ...j };
  }
  function toast(m) { let el = $("toast"); if (!el) { el = document.createElement("div"); el.id = "toast"; el.className = "toast"; document.body.appendChild(el); } el.textContent = m; el.classList.add("show"); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove("show"), 2000); }

  // A light buzz and a short tone on each reveal. Both can be switched off.
  let ac = null;
  function sound(kind) {
    if (!S.sound) return;
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      const notes = { good: [660, 880], ok: [520, 620], bad: [300, 220], combo: [660, 880, 1100], tick: [880] }[kind] || [600];
      notes.forEach((f, i) => { const o = ac.createOscillator(), g = ac.createGain(); o.type = "sine"; o.frequency.value = f; g.gain.setValueAtTime(0.0001, ac.currentTime + i * 0.09); g.gain.exponentialRampToValueAtTime(0.12, ac.currentTime + i * 0.09 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + i * 0.09 + 0.16); o.connect(g).connect(ac.destination); o.start(ac.currentTime + i * 0.09); o.stop(ac.currentTime + i * 0.09 + 0.18); });
    } catch { }
  }
  function buzz(kind) { if (!S.sound || !navigator.vibrate) return; navigator.vibrate(kind === "bad" ? [25, 40, 25] : kind === "combo" ? [20, 30, 20, 30, 40] : 30); }
  const feel = kind => { sound(kind); buzz(kind); };

  // Count a number up on screen.
  function countUp(el, to, dp = 1, ms = 700) {
    const t0 = performance.now(), from = 0;
    const step = now => { const k = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - k, 3); el.textContent = fmt(from + (to - from) * e, k < 1 ? 0 : dp); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }

  function flags(el, lang, onPick) {
    el.innerHTML = Object.entries(C).map(([k, v]) => `<button type="button" data-c="${k}" class="${S.c === k ? "on" : ""}"><span class="f">${v.f}</span><small>${v[lang]}</small></button>`).join("");
    el.onclick = e => { const b = e.target.closest("button"); if (!b) return; S.c = b.dataset.c; save(); onPick && onPick(); };
  }
  function players(n, lang) {
    if (lang === "en") return n === 1 ? "1 player" : `${n} players`;
    return n === 1 ? "لاعب واحد" : n === 2 ? "لاعبَين" : n <= 10 ? `${n} لاعبين` : `${n} لاعب`;
  }
  function league(el, data, period, lang, max, empty) {
    const rows = data[period];
    if (!rows.some(r => r.players)) { el.innerHTML = `<p class="err" style="margin:6px 0">${empty}</p>`; return; }
    el.innerHTML = rows.map((r, k) => `<div class="lg-row${r.c === S.c ? " mine" : ""}"><span class="n">${r.players ? k + 1 : "–"}</span><span class="f">${C[r.c].f}</span><div><div class="nm">${C[r.c][lang]}</div><div class="bar"><i style="width:${Math.min(100, r.avg / max * 100)}%"></i></div></div><div class="v"><b>${r.players ? fmt(r.avg) : "–"}</b><small>${players(r.players, lang)}</small></div></div>`).join("");
  }
  function setLang(lang) { document.documentElement.lang = lang; document.documentElement.dir = lang === "ar" ? "rtl" : "ltr"; }
  function applyT(T) { document.querySelectorAll("[data-t]").forEach(el => { const v = T[el.dataset.t]; if (typeof v === "string") el.textContent = v; }); }
  function soundBtn(btn) { const draw = () => { btn.textContent = S.sound ? "🔊" : "🔇"; }; draw(); btn.onclick = () => { S.sound = !S.sound; save(); draw(); if (S.sound) feel("tick"); }; }

  window.MJ = { C, S, save, $, esc, fmt, api, toast, feel, countUp, flags, league, setLang, applyT, soundBtn, players };
})();
