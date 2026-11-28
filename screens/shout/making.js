// Shout, part 2: reading a kit's folder, the list status, and 03 Making.
//
// Adds to window.Shout (kit.js uses these):
//   Shout.readKit(id)      Promise {status, kit, damaged, failedRead}. Reads kits/<id>/status.json and
//                          kits/<id>/kit.json (paths relative to the plugin's folder). Both are untrusted:
//                          only known keys and bounded strings are kept. status / kit are null when the file
//                          is missing; damaged = kit.json is there but unusable; failedRead = a read was refused.
//   Shout.onKitFiles(fn)   fn(id) when files under kits/<id>/ change (files.changed, or the 20 s fallback).
//   Shout.refreshKit(id)   re-read one kit, store its latest state in "kits" and redraw what's open.
//   Shout.removeKit(id)    drop the kit from the list and its edits from storage (the files stay).
//   Shout.PIECE_KEYS       the text piece keys, in the order shown.
(function () {
  "use strict";
  var S = window.Shout, A = window.araniko;
  if (!S || !A) return;

  var STEPS = ["reading", "writing", "screenshots", "checking"];
  var STEP_TEXT = {
    reading: ["Reading what changed", "Read what changed"],
    writing: ["Writing the posts and store text", "Wrote the posts and store text"],
    screenshots: ["Taking screenshots with made-up data", "Took the screenshots"],
    checking: ["Checking it over", "Checked it over"],
  };
  var PIECE_KEYS = ["x", "linkedin", "instagram", "app-store", "google-play", "landing"];
  S.PIECE_KEYS = PIECE_KEYS;
  var NOT_STARTED_MS = 10 * 60000;
  var POLL_MS = 20000;
  var FILE_MAX = 400000;

  function $(s) { return document.querySelector(s); }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function str(v, max) { return typeof v === "string" ? v.slice(0, max) : ""; }
  function isObj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }

  // ---------- Reading, as untrusted JSON ----------
  function readFile(path) {
    if (!A.files || typeof A.files.read !== "function") return Promise.resolve({ text: null });
    return Promise.resolve().then(function () { return A.files.read(path); }).then(function (t) {
      return { text: typeof t === "string" ? t : null };
    }, function (e) {
      console.warn("[Shout] couldn't read " + path + ":", (e && e.message) || e);
      return { refused: true, text: null };
    });
  }
  function parse(t) {
    if (typeof t !== "string" || !t.trim() || t.length > FILE_MAX) return undefined;
    try { var j = JSON.parse(t); return isObj(j) ? j : undefined; } catch (e) { return undefined; }
  }
  function cleanStatus(j) {
    if (!j) return null;
    var st = ["working", "ready", "failed"].indexOf(j.state) >= 0 ? j.state : "working";
    var o = { state: st, step: STEPS.indexOf(j.step) >= 0 ? j.step : "", steps: [], error: str(j.error, 1000), skipped: [] };
    if (Array.isArray(j.steps)) j.steps.slice(0, 40).forEach(function (s) {
      if (isObj(s) && STEPS.indexOf(s.step) >= 0) o.steps.push({ step: s.step, at: str(s.at, 40), note: str(s.note, 600) });
    });
    if (Array.isArray(j.skipped)) j.skipped.slice(0, 10).forEach(function (s) {
      if (isObj(s) && typeof s.piece === "string") o.skipped.push({ piece: str(s.piece, 40), why: str(s.why, 1000) });
    });
    return o;
  }
  function num(v, max) { return typeof v === "number" && isFinite(v) && v >= 0 && v <= max ? Math.round(v) : 0; }
  function cleanKit(j) {
    if (!j || !Array.isArray(j.pieces)) return null;
    var o = { version: num(j.version, 1000), id: str(j.id, 200), feature: { title: "", source: "" }, voice: str(j.voice, 40),
      audience: str(j.audience, 300), made_at: str(j.made_at, 40), pieces: [], shots: [] };
    if (isObj(j.feature)) { o.feature.title = str(j.feature.title, 300); o.feature.source = str(j.feature.source, 100); }
    var seen = {};
    j.pieces.slice(0, 20).forEach(function (p) {
      if (!isObj(p) || PIECE_KEYS.indexOf(p.key) < 0 || seen[p.key] || !Array.isArray(p.versions)) return;
      var vs = p.versions.slice(0, 20).filter(function (v) { return typeof v === "string"; }).map(function (v) { return v.slice(0, 20000); });
      if (!vs.length) return;
      seen[p.key] = true;
      o.pieces.push({ key: p.key, versions: vs, tip: str(p.tip, 500) });
    });
    o.pieces.sort(function (a, b) { return PIECE_KEYS.indexOf(a.key) - PIECE_KEYS.indexOf(b.key); });
    if (Array.isArray(j.shots)) j.shots.slice(0, 12).forEach(function (s) {
      if (!isObj(s) || typeof s.file !== "string" || !/^shots\/[A-Za-z0-9._-]{1,120}\.(png|jpe?g)$/i.test(s.file) || /\.\./.test(s.file)) return;
      o.shots.push({ file: s.file, caption: str(s.caption, 300), width: num(s.width, 20000), height: num(s.height, 20000), where: str(s.where, 120) });
    });
    return o;
  }
  S.readKit = function (id) {
    var base = "kits/" + id + "/";
    return Promise.all([readFile(base + "status.json"), readFile(base + "kit.json")]).then(function (r) {
      var sj = parse(r[0].text), kj = parse(r[1].text);
      var kit = cleanKit(kj);
      return {
        status: r[0].text == null ? null : cleanStatus(sj || null),
        statusUnreadable: r[0].text != null && !sj,
        kit: kit,
        damaged: r[1].text != null && !kit,
        failedRead: !!(r[0].refused || r[1].refused),
      };
    });
  };

  // ---------- Kit state ----------
  var latest = {}; // id -> the last readKit result
  function find(id) { return S.kits().filter(function (k) { return k.id === id; })[0] || null; }
  function sentAt(k) { return Date.parse(k.resent || k.made) || 0; }
  // A status from before Try again (the old "failed") counts as not started yet.
  function effective(k, r) {
    var st = r && r.status;
    if (st && st.state === "failed" && k.resent) {
      var last = 0;
      st.steps.forEach(function (s) { last = Math.max(last, Date.parse(s.at) || 0); });
      if (last <= Date.parse(k.resent)) return null;
    }
    return st;
  }
  function listState(k, r) {
    var st = effective(k, r);
    if (r.kit && (!st || st.state === "ready")) return "ready";
    if (!st) return k.state === "ready" ? "ready" : k.state === "failed" && !k.resent ? "failed" : k.state === "waiting" ? "waiting" : "sent";
    if (st.state === "ready") return "ready";
    if (st.state === "failed") return "failed";
    return "sent";
  }
  function store(id, state) {
    var list = S.kits(), changed = false;
    list.forEach(function (k) { if (k.id === id && k.state !== state) { k.state = state; changed = true; } });
    if (changed) S.saveKits(list).catch(function () {});
    return changed;
  }

  var kitFileFns = [];
  S.onKitFiles = function (fn) {
    kitFileFns.push(fn);
    return function () { var i = kitFileFns.indexOf(fn); if (i >= 0) kitFileFns.splice(i, 1); };
  };

  var openId = null, openView = null;
  S.refreshKit = function (id) {
    return S.readKit(id).then(function (r) {
      var k = find(id);
      if (!k) return r;
      if (r.failedRead) return latest[id] || r; // keep what was shown
      if (r.statusUnreadable && latest[id]) r.status = latest[id].status; // mid-write; keep the last good one
      latest[id] = r;
      var before = k.state, now = listState(k, r);
      store(id, now);
      if (id === openId) {
        var wantKit = now === "ready";
        if (wantKit !== (openView === "kit")) S.openKit(id); // fires "open" again
        else if (openView === "making") renderMaking(find(id), r);
      }
      if (before !== now) S.renderKits();
      return r;
    });
  };

  // ---------- Watching ----------
  function onChanged(data) {
    var files = data && Array.isArray(data.files) ? data.files : [];
    var ids = {};
    files.forEach(function (f) {
      var m = /(?:^|\/)kits\/([^/]+)\//.exec(String(f));
      if (m) ids[m[1]] = true;
    });
    if (!files.length && openId) ids[openId] = true;
    Object.keys(ids).forEach(function (id) {
      if (!find(id)) return;
      S.refreshKit(id);
      kitFileFns.slice().forEach(function (fn) { try { fn(id); } catch (e) { console.warn("[Shout]", e); } });
    });
  }
  if (typeof A.on === "function") {
    try { A.on("files.changed", onChanged); } catch (e) { console.warn("[Shout] no files.changed:", e); }
  }
  var pollTimer = 0;
  function poll() {
    clearInterval(pollTimer); pollTimer = 0;
    var k = openId && find(openId);
    if (!k || k.state === "ready") return;
    pollTimer = setInterval(function () {
      var kk = openId && find(openId);
      if (!kk || kk.state === "ready") { clearInterval(pollTimer); pollTimer = 0; return; }
      if (openView === "making") renderMaking(kk, latest[kk.id]); // "hasn't started" after 10 min
      onChanged({ files: ["kits/" + kk.id + "/status.json"] });
    }, POLL_MS);
  }

  // ---------- 03 Making ----------
  var orbRaf = 0;
  function stopOrb() { cancelAnimationFrame(orbRaf); orbRaf = 0; }
  function orbEl() {
    var E = window.ThinkingOrbsEngine, size = 20;
    var canvas = el("canvas", "orb");
    var ctx = E && canvas.getContext ? canvas.getContext("2d") : null;
    if (!ctx) return el("span", "sd now-dot");
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    canvas.setAttribute("aria-hidden", "true");
    var p = E.resolvePreset("composing", size);
    var frameFn = E.MODE_FRAMES[p.mode];
    function draw(t) {
      var dark = document.documentElement.getAttribute("data-theme") !== "light";
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);
      E.paintFrame(ctx, frameFn(size, t, p.opts), dark);
    }
    stopOrb();
    var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) { draw(0.6); return canvas; }
    (function loop() {
      draw(performance.now() / 1000 * p.speed);
      orbRaf = requestAnimationFrame(loop);
    })();
    return canvas;
  }

  function clock(ms) {
    if (!ms) return "";
    var d = new Date(ms), h = d.getHours(), m = d.getMinutes();
    return (h % 12 || 12) + ":" + (m < 10 ? "0" : "") + m + " " + (h < 12 ? "am" : "pm");
  }
  function stepRow(cls, title, when, note, orb) {
    var li = el("li", "step " + cls);
    li.appendChild(orb ? orbEl() : el("span", "sd"));
    var d = el("div", "sm");
    var sl = el("div", "sl");
    sl.appendChild(el("b", null, title));
    if (when) sl.appendChild(el("span", null, when));
    d.appendChild(sl);
    if (note) d.appendChild(el("div", "sb", note));
    li.appendChild(d);
    return li;
  }
  function folderLine(id) {
    var p = el("p", "where");
    p.appendChild(document.createTextNode("Saving to "));
    p.appendChild(el("span", "mono", ".araniko/plugins/shout/kits/" + id + "/"));
    return p;
  }

  function renderMaking(k, r) {
    var body = $("#makingBody");
    if (!k || !body) return;
    stopOrb();
    body.textContent = "";
    var st = effective(k, r);
    var sub = $("#makingSub");

    if (k.state === "failed" && st && st.state === "failed") {
      sub.textContent = "";
      sub.hidden = true;
      var msg = el("div", "msg big");
      msg.insertAdjacentHTML("afterbegin", S.icon("alert"));
      var t = el("div");
      t.appendChild(el("b", null, "Nayo stopped. "));
      t.appendChild(document.createTextNode(st.error || "It didn't say why."));
      msg.appendChild(t);
      body.appendChild(msg);
      var acts = el("div", "acts");
      var again = el("button", "btn ghost sm", null);
      again.type = "button";
      again.innerHTML = S.icon("refresh");
      again.appendChild(document.createTextNode("Try again"));
      var rm = el("button", "btn ghost sm", "Remove");
      rm.type = "button";
      acts.appendChild(again); acts.appendChild(rm);
      body.appendChild(acts);
      var note = el("p", "note-line");
      note.setAttribute("role", "status");
      body.appendChild(note);
      again.addEventListener("click", function () { tryAgain(k, again, note); });
      rm.addEventListener("click", function () { S.removeKit(k.id); });
      body.appendChild(folderLine(k.id));
      return;
    }
    sub.hidden = false;

    var steps = st ? st.steps : [];
    var notes = {}, times = {};
    steps.forEach(function (s) { if (s.note) notes[s.step] = s.note; if (s.at) times[s.step] = Date.parse(s.at) || 0; });
    var order = STEPS.filter(function (s) {
      return s !== "screenshots" || !Array.isArray(k.pieces) || k.pieces.indexOf("shots") >= 0 || notes.screenshots || times.screenshots;
    });
    var cur = st ? (st.state === "ready" ? order.length : Math.max(0, order.indexOf(st.step))) : -1;
    if (st && st.state !== "ready" && !st.step) {
      var done = 0;
      order.forEach(function (s, i) { if (times[s] || notes[s]) done = i; });
      cur = done;
    }

    if (!st) {
      var late = Date.now() - sentAt(k) > NOT_STARTED_MS;
      sub.textContent = k.state === "waiting" && !late ? "Saved for " + S.project.name + ". Nayo makes it when it starts."
        : late ? "Nayo hasn't started this kit yet." : "Waiting for Nayo to start.";
    } else {
      sub.textContent = "Nayo is making your launch kit. You can leave this tab; it shows up here when it's ready.";
    }

    var ol = el("ol", "steps");
    ol.appendChild(stepRow("past", "Sent to Nayo", clock(sentAt(k)),
      k.state === "waiting" && !st ? "Waiting in " + S.project.name + "'s Inbox." : ""));
    order.forEach(function (s, i) {
      if (i < cur) ol.appendChild(stepRow("past", STEP_TEXT[s][1], clock(times[s]), notes[s]));
      else if (i === cur) ol.appendChild(stepRow("now", STEP_TEXT[s][0], clock(times[s]), notes[s], true));
      else ol.appendChild(stepRow("wait", STEP_TEXT[s][0], "", ""));
    });
    body.appendChild(ol);
    body.appendChild(folderLine(k.id));
  }

  function tryAgain(k, btn, note) {
    if (btn.disabled) return;
    btn.disabled = true;
    note.textContent = "";
    var brief = k.brief || ["Make a launch kit with the `make-launch-kit` skill.", "",
      "Kit id: " + k.id, "Folder: .araniko/plugins/shout/kits/" + k.id + "/", "",
      "Feature: " + k.title, "", "The last try stopped. Start again from the beginning.",
      "", "Write only into the kit's folder. Never post anything."].join("\n");
    S.send(k.ask || "Launch kit: " + k.title, brief).then(function (r) {
      var list = S.kits();
      list.forEach(function (x) { if (x.id === k.id) { x.state = r.waiting ? "waiting" : "sent"; x.resent = new Date().toISOString(); } });
      S.saveKits(list).catch(function () {});
      if (r.waiting) S.setStatus("Saved for " + S.project.name + ". Nayo makes it when it starts.", { icon: "clock", ms: 6000 });
      S.openKit(k.id);
    }, function (e) {
      var se = S.sendError(e);
      note.textContent = se.text;
      if (se.mins) setTimeout(function () { btn.disabled = false; }, se.mins * 60000);
      else btn.disabled = false;
    });
  }

  // ---------- Remove ----------
  function storageKeys() {
    var st = A.storage;
    if (!st || typeof st.list !== "function") return Promise.resolve([]);
    return Promise.resolve(st.list()).then(function (r) {
      var v = r && typeof r === "object" && !Array.isArray(r) ? (r.keys || r.value || []) : r;
      return Array.isArray(v) ? v.filter(function (x) { return typeof x === "string"; }) : [];
    }, function () { return []; });
  }
  S.storageKeys = storageKeys;
  S.removeKit = function (id) {
    var list = S.kits().filter(function (k) { return k.id !== id; });
    delete latest[id];
    S.saveKits(list).catch(function () {});
    storageKeys().then(function (keys) {
      keys.forEach(function (key) {
        if (key.indexOf("edit:" + id + ":") === 0) Promise.resolve(A.storage.delete(key)).catch(function () {});
      });
    });
    S.openKit(null);
  };

  // ---------- Wiring ----------
  S.on("open", function (k) {
    openId = k.id;
    openView = k.state === "ready" ? "kit" : "making";
    stopOrb();
    if (openView === "making") {
      renderMaking(find(k.id) || k, latest[k.id]);
      S.refreshKit(k.id);
    }
    poll();
  });
  S.on("view", function (v) {
    if (v !== "making" && v !== "kit") { openId = null; openView = null; stopOrb(); poll(); }
  });

  // The list's status, from each kit's own files: read the unfinished ones once on load.
  Promise.resolve(S.ready).then(function () {
    S.kits().forEach(function (k) { if (k.state !== "ready") S.refreshKit(k.id); });
  });
})();
