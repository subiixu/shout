// Shout, part 1: the layout and kit list, 01 Pick, 02 Choose, sending the brief, and the draft.
//
// Internal API for making.js and kit.js (window.Shout), ready before they load:
//   Shout.state            the draft: {v: 1, view: "pick"|"choose", pick: null | {type: "inbox", id, kind,
//                          title, ref, url, text, updated_at} | {type: "describe"}, describe, ticks: {key: bool}
//                          | null (null = from the settings), voice, audience, note}. Read it afresh each time.
//   Shout.kits()           a copy of storage "kits": [{id, title, made (ISO), state}], newest first.
//                          state: "sent" (Nayo is making it), "waiting" (Nayo wasn't running), and for
//                          part 2: "ready", "failed". Extra fields are kept as they are.
//   Shout.saveKits(list)   replace the kits (sorted newest first), write storage "kits", redraw the list.
//                          Returns the storage Promise.
//   Shout.openKit(id)      select that kit in the list and show it: "making" view for sent/waiting kits,
//                          "kit" view otherwise. Fires "open" with the kit, so making.js / kit.js fill
//                          #makingBody / #kitBody. Shout.openKit(null) goes back to New launch kit.
//   Shout.kitStatus        function (kit) -> {text, teal}: the plain-text status under a kit in the list.
//                          Part 2 may replace it (from status.json), then call Shout.renderKits().
//   Shout.renderKits()     redraw the kit list.
//   Shout.setStatus(text, o)  the floating line. o: {icon: key in icons.js, ms: hide after (0 = stays),
//                          action: {label, fn}}. setStatus("") hides it.
//   Shout.icon(key)        an <svg> string from icons.js.
//   Shout.project          {name, json}: the project's name from araniko.context(), and project.json
//                          (checked: {kind, stores: [...]}, or null when missing or unreadable).
//   Shout.on(event, fn)    "open" (kit), "view" (view name); returns an unsubscribe.
//   Shout.ready            a Promise that resolves once kits, the draft, settings and the Inbox are read.
//   Shout.send(title, brief)  araniko.sendBrief({title, brief}); resolves {waiting: bool}, rejects with the error.
//   Shout.sendError(e)     {text, mins}: the plain line for a failed send ("10 sent to Ghar this hour. Try again
//                          in 14 min.", the error's own short message, or a generic line); mins > 0 for the limit.
// A kit sent from 02 also keeps {pieces: [keys], ask: sendBrief title, brief} so Try again resends it.
// Failed kits open in the "making" view (making.js shows Nayo's error there).
// With no window.araniko the screen only says "Open Shout in Araniko to use it." and Shout is not
// defined, so making.js and kit.js must check for it.
(function () {
  "use strict";
  var A = window.araniko;
  var ICONS = window.SHOUT_ICONS || {};
  function $(s) { return document.querySelector(s); }
  function icon(key) {
    var p = ICONS[key];
    return p ? '<svg class="i" viewBox="0 0 24 24" fill="none" aria-hidden="true">' + p + "</svg>" : "";
  }
  function paintIcons(root) {
    (root || document).querySelectorAll("[data-icon]").forEach(function (el) {
      if (el.querySelector("svg")) return;
      el.insertAdjacentHTML("afterbegin", icon(el.getAttribute("data-icon")));
    });
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  paintIcons();

  // ---------- Opened outside Araniko ----------
  if (!A) {
    $("#outside").hidden = false;
    return;
  }
  $("#app").hidden = false;

  var DAY = 86400000;
  var WINDOW_DAYS = 30;
  var MAX_ROWS = 20;
  var MIN_WORDS = 3;
  var TYPE_AFTER = 300;
  var TEXT_MAX = 4000; // an Inbox item's text, as it goes in the brief

  // Pieces in the order of 02; keys match the settings and the kit format.
  var PIECES = [
    { key: "x", setting: "x", title: "Post for X", sub: "A short post", limit: "280 characters" },
    { key: "linkedin", setting: "linkedin", title: "Post for LinkedIn", sub: "A few short paragraphs", limit: "3,000" },
    { key: "instagram", setting: "instagram", title: "Instagram caption", sub: "Goes under the first screenshot", limit: "2,200" },
    { key: "app-store", setting: "stores", store: true, title: "App Store “What’s new”", sub: "{p} is an iPhone app", limit: "4,000" },
    { key: "google-play", setting: "stores", store: true, title: "Google Play “What’s new”", sub: "{p} is an Android app", limit: "500" },
    { key: "landing", setting: "landing", title: "Landing page section", sub: "A heading, two lines and a button label", limit: "" },
    { key: "shots", setting: "screenshots", title: "Screenshots", sub: "Taken from {p} running on this Mac, with made-up data", limit: "3 to 5" },
  ];
  var PIECE_ICON = { x: "x", linkedin: "linkedin", instagram: "instagram", "app-store": "appStore",
    "google-play": "playStore", landing: "landing", shots: "image" };
  var BRIEF_NAME = { x: "X post (up to 280 characters)", linkedin: "LinkedIn post (up to 3,000)",
    instagram: "Instagram caption (up to 2,200)", "app-store": "App Store “What’s new” (up to 4,000)",
    "google-play": "Google Play “What’s new” (up to 500)", landing: "Landing page section (a heading, two lines and a button label)",
    shots: "Screenshots (3 to 5, demo data only)" };
  var VOICES = ["Plain", "Playful", "Professional"];

  var store = A.storage && typeof A.storage.get === "function" ? A.storage : null;
  var api = window.Shout = {};
  var settings = {};
  var finished = []; // the Inbox rows for 01
  var kits = [];
  var openId = null; // the kit shown on the right, or null for New launch kit
  var view = "pick";
  var blockedUntil = 0, blockTimer = 0;
  var sending = false;

  api.icon = icon;
  api.project = { name: "this project", json: null };
  function projectName() { return api.project.name || "this project"; }

  function fresh() {
    return { v: 1, view: "pick", pick: null, describe: "", ticks: null, voice: null, audience: null, note: "" };
  }
  api.state = fresh();

  // ---------- Events ----------
  var listeners = { open: [], view: [] };
  function emit(name, arg) {
    (listeners[name] || []).slice().forEach(function (fn) {
      try { fn(arg); } catch (e) { console.warn("[Shout]", e); }
    });
  }
  api.on = function (name, fn) {
    var list = listeners[name] || (listeners[name] = []);
    list.push(fn);
    return function () { var i = list.indexOf(fn); if (i >= 0) list.splice(i, 1); };
  };

  // ---------- Floating line ----------
  var lineEl = $("#line"), lineTimer = 0;
  function setStatus(text, o) {
    o = o || {};
    clearTimeout(lineTimer); lineTimer = 0;
    if (!text) { lineEl.hidden = true; lineEl.textContent = ""; return; }
    lineEl.innerHTML = o.icon ? icon(o.icon) : "";
    var t = document.createElement("span");
    t.textContent = text;
    lineEl.appendChild(t);
    if (o.action) {
      var b = document.createElement("button");
      b.type = "button"; b.className = "link"; b.textContent = o.action.label;
      b.addEventListener("click", function (e) { e.preventDefault(); o.action.fn(); });
      lineEl.appendChild(b);
    }
    lineEl.hidden = false;
    if (o.ms) lineTimer = setTimeout(function () { setStatus(""); }, o.ms);
  }
  api.setStatus = setStatus;

  // ---------- Storage ----------
  // get() answers {value}; older bridges answered the value itself, so take either.
  function unwrap(r) { return r && typeof r === "object" && "value" in r ? r.value : r; }
  function warn(what) { return function (e) { console.warn("[Shout] " + what + ":", (e && e.message) || e); }; }
  function get(key) {
    if (!store) return Promise.resolve(null);
    return Promise.resolve(store.get(key)).then(unwrap, function (e) { warn("couldn't read " + key)(e); return null; });
  }

  // The draft ("draft"): saved on every change, typing 300 ms after the last key, and at once when the
  // page is left. Every write is fired in the same call, so a write on pagehide still reaches the app.
  var loaded = !store, typeTimer = 0, lastJson = null;
  function isEmpty(s) { return !s.pick && !String(s.describe || "").trim(); }
  function save() {
    clearTimeout(typeTimer); typeTimer = 0;
    if (!store || !loaded) return;
    var s = api.state;
    if (isEmpty(s)) {
      if (lastJson === "") return;
      lastJson = "";
      Promise.resolve(store.delete("draft")).catch(warn("draft not cleared"));
      return;
    }
    var json = JSON.stringify(s);
    if (json === lastJson) return;
    lastJson = json;
    Promise.resolve(store.set("draft", JSON.parse(json))).catch(function (e) {
      if (lastJson === json) lastJson = null;
      warn("draft not saved")(e);
    });
  }
  function saveSoon() {
    clearTimeout(typeTimer);
    typeTimer = setTimeout(save, TYPE_AFTER);
  }
  function flush() { save(); } // unchanged drafts aren't rewritten
  window.addEventListener("pagehide", flush);
  window.addEventListener("beforeunload", flush);
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") flush();
  });

  function cleanDraft(d) {
    var s = fresh();
    if (!d || typeof d !== "object" || d.v !== 1) return s;
    if (d.view === "choose") s.view = "choose";
    var p = d.pick;
    if (p && p.type === "describe") s.pick = { type: "describe" };
    else if (p && p.type === "inbox" && typeof p.id === "string") {
      s.pick = { type: "inbox", id: p.id, kind: str(p.kind, 40), title: str(p.title, 300), ref: str(p.ref, 200),
        url: str(p.url, 2000), text: str(p.text, TEXT_MAX), updated_at: typeof p.updated_at === "number" ? p.updated_at : 0 };
    }
    s.describe = str(d.describe, 4000);
    if (d.ticks && typeof d.ticks === "object") {
      s.ticks = {};
      PIECES.forEach(function (pc) { if (typeof d.ticks[pc.key] === "boolean") s.ticks[pc.key] = d.ticks[pc.key]; });
    }
    if (VOICES.indexOf(d.voice) >= 0) s.voice = d.voice;
    if (typeof d.audience === "string") s.audience = str(d.audience, 200);
    s.note = str(d.note, 1000);
    if (!s.pick) s.view = "pick";
    return s;
  }
  function str(v, max) { return typeof v === "string" ? v.slice(0, max) : ""; }

  // ---------- Kits ----------
  function cleanKits(v) {
    if (!Array.isArray(v)) return [];
    return v.filter(function (k) { return k && typeof k === "object" && typeof k.id === "string" && k.id; })
      .map(function (k) {
        var o = {};
        Object.keys(k).forEach(function (f) { o[f] = k[f]; });
        o.title = typeof k.title === "string" ? k.title : k.id;
        o.made = typeof k.made === "string" ? k.made : "";
        o.state = typeof k.state === "string" ? k.state : "sent";
        return o;
      });
  }
  function sortKits(list) {
    return list.slice().sort(function (a, b) { return (Date.parse(b.made) || 0) - (Date.parse(a.made) || 0); });
  }
  api.kits = function () { return JSON.parse(JSON.stringify(kits)); };
  api.saveKits = function (list) {
    kits = sortKits(cleanKits(list));
    renderKits();
    if (!store) return Promise.resolve();
    return Promise.resolve(store.set("kits", JSON.parse(JSON.stringify(kits)))).catch(function (e) {
      warn("kits not saved")(e);
      throw e;
    });
  };

  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function shortDate(ms) { var d = new Date(ms); return d.getDate() + " " + MONTHS[d.getMonth()]; }
  api.kitStatus = function (k) {
    if (k.state === "ready") return { text: "Ready" + (Date.parse(k.made) ? " · " + shortDate(Date.parse(k.made)) : "") };
    if (k.state === "failed") return { text: "Didn't finish" };
    if (k.state === "waiting") return { text: "Waiting for Nayo" };
    return { text: "Nayo is making it", teal: true };
  };
  function renderKits() {
    var listEl = $("#kitList");
    listEl.textContent = "";
    $("#kitsHead").hidden = !kits.length;
    kits.forEach(function (k) {
      var st = api.kitStatus(k) || { text: "" };
      var b = document.createElement("button");
      b.type = "button";
      b.className = "kit" + (k.id === openId ? " on" : "");
      b.setAttribute("data-kit", k.id);
      if (k.id === openId) b.setAttribute("aria-current", "page");
      b.innerHTML = '<span class="t"></span><span class="s' + (st.teal ? " teal" : "") + '"></span>';
      b.firstChild.textContent = k.title;
      b.lastChild.textContent = st.text;
      listEl.appendChild(b);
    });
    $("#newKit").classList.toggle("on", openId === null);
  }
  api.renderKits = renderKits;
  $("#kitList").addEventListener("click", function (e) {
    var b = e.target.closest("[data-kit]");
    if (b) api.openKit(b.getAttribute("data-kit"));
  });
  $("#newKit").addEventListener("click", function () { api.openKit(null); });

  function show(v) {
    view = v;
    document.querySelectorAll("[data-view]").forEach(function (el) { el.hidden = el.getAttribute("data-view") !== v; });
    $("#body").scrollTop = 0;
    emit("view", v);
  }
  api.openKit = function (id) {
    var k = id == null ? null : kits.filter(function (x) { return x.id === id; })[0];
    if (!k) {
      openId = null;
      renderKits();
      show(api.state.view === "choose" && api.state.pick ? "choose" : "pick");
      if (view === "choose") renderChoose(); else renderPick();
      return;
    }
    openId = k.id;
    renderKits();
    if (k.state === "sent" || k.state === "waiting" || k.state === "failed") {
      $("#makingTitle").textContent = k.title;
      $("#makingSub").textContent = k.state === "waiting"
        ? "Saved for " + projectName() + ". Nayo makes it when it starts."
        : "Nayo is making the launch kit. It shows here when it's ready.";
      show("making");
    } else {
      $("#kitTitle").textContent = k.title;
      show("kit");
    }
    emit("open", JSON.parse(JSON.stringify(k)));
  };

  // ---------- 01 Pick ----------
  // This project's finished Inbox items: merged pull requests, and items Nayo finished (an Inbox row
  // goes from "open" to "merged" for a pull request, or "closed" / "done" for the rest). Captures
  // (briefs) aren't given to screens, so they never show here.
  var DONE_STATES = ["closed", "done", "completed", "resolved", "finished"];
  function isFinished(it) {
    if (!it || typeof it !== "object" || typeof it.id !== "string") return false;
    var st = typeof it.state === "string" ? it.state.toLowerCase() : "";
    if (st === "merged") return true;
    return it.kind !== "pr" && DONE_STATES.indexOf(st) >= 0;
  }
  function pickRows(list, now) {
    var since = now - WINDOW_DAYS * DAY;
    return (Array.isArray(list) ? list : [])
      .filter(function (it) { return isFinished(it) && typeof it.updated_at === "number" && it.updated_at >= since && String(it.title || "").trim(); })
      .sort(function (a, b) { return b.updated_at - a.updated_at; })
      .slice(0, MAX_ROWS)
      .map(function (it) {
        return { type: "inbox", id: it.id, kind: str(it.kind, 40), title: str(it.title, 300).trim(),
          ref: typeof it.ref === "string" ? it.ref.slice(0, 200) : "", url: typeof it.url === "string" ? it.url.slice(0, 2000) : "",
          text: str(it.text, TEXT_MAX), updated_at: it.updated_at, state: String(it.state).toLowerCase() };
      });
  }
  function ago(ms) {
    var d0 = new Date(); d0.setHours(0, 0, 0, 0);
    var d1 = new Date(ms); d1.setHours(0, 0, 0, 0);
    var days = Math.round((d0 - d1) / DAY);
    if (days <= 0) return "today";
    if (days === 1) return "yesterday";
    if (days < 7) return days + " days ago";
    return shortDate(ms);
  }
  function refNumber(r) { var m = /#(\d+)/.exec(r.ref || "") || /\/(\d+)\/?$/.exec(r.url || ""); return m ? "#" + m[1] : ""; }
  function rowLine(r) {
    var n = refNumber(r);
    if (r.kind === "pr") return "Pull request" + (n ? " " + n : "") + " · merged " + ago(r.updated_at);
    var kind = r.kind === "issue" ? "Issue" + (n ? " " + n : "") : "Brief";
    return kind + " · Nayo finished it " + ago(r.updated_at);
  }
  function radioRow(id, on, iconKey, title, line) {
    return '<button type="button" class="row' + (on ? " on" : "") + '" role="radio" aria-checked="' + on + '" data-pick="' + esc(id) + '">' +
      '<span class="ck">' + icon(on ? "radioOn" : "radio") + '</span><span class="ri">' + icon(iconKey) + "</span>" +
      '<span class="m"><span class="t">' + esc(title) + '</span><span class="s">' + esc(line) + "</span></span><span></span></button>";
  }
  function pickedId() { var p = api.state.pick; return !p ? null : p.type === "describe" ? "describe" : p.id; }

  function renderPick() {
    var s = api.state, rows = finished.slice(), sel = pickedId();
    // A saved pick that has since left the 30 days stays on the list, first.
    if (s.pick && s.pick.type === "inbox" && !rows.some(function (r) { return r.id === s.pick.id; })) rows.unshift(s.pick);
    var none = !rows.length;
    var describing = none || (s.pick && s.pick.type === "describe");
    $("#pickList").hidden = describing;
    $("#describeBox").hidden = !describing;
    $("#backToList").hidden = none;
    $("#nothingMerged").hidden = !none;
    $("#nothingText").textContent = "Nothing in " + projectName() + "'s Inbox was merged in the last " + WINDOW_DAYS + " days. Describe what you shipped instead.";
    $("#pickSub").hidden = none;
    if (!describing) {
      $("#pickRows").innerHTML = rows.map(function (r) {
        return radioRow(r.id, r.id === sel, r.kind === "pr" ? "merge" : "note", r.title, rowLine(r));
      }).join("") + radioRow("describe", sel === "describe", "edit", "Describe it yourself", "For something that isn't in the Inbox");
    }
    var d = $("#describe");
    if (d.value !== s.describe) d.value = s.describe;
    renderNext();
  }
  function renderNext() {
    var s = api.state;
    var describing = !$("#describeBox").hidden;
    var ok = s.pick && s.pick.type === "inbox" ? true : describing && words(s.describe) >= MIN_WORDS;
    $("#next").disabled = !ok;
  }
  function words(t) { var m = String(t || "").trim().match(/\S+/g); return m ? m.length : 0; }

  $("#pickRows").addEventListener("click", function (e) {
    var b = e.target.closest("[data-pick]");
    if (!b) return;
    var id = b.getAttribute("data-pick");
    if (id === "describe") api.state.pick = { type: "describe" };
    else {
      var r = finished.filter(function (x) { return x.id === id; })[0] || (api.state.pick && api.state.pick.id === id ? api.state.pick : null);
      if (!r) return;
      api.state.pick = { type: "inbox", id: r.id, kind: r.kind, title: r.title, ref: r.ref, url: r.url, text: r.text, updated_at: r.updated_at };
    }
    save();
    renderPick();
    if (id === "describe") $("#describe").focus();
    else { var on = $('#pickRows [data-pick="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]'); if (on) on.focus(); }
  });
  // Arrow keys move the pick, as in a radio group.
  $("#pickRows").addEventListener("keydown", function (e) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    var all = Array.prototype.slice.call(document.querySelectorAll("#pickRows [data-pick]"));
    var i = all.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    var n = all[(i + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length];
    if (n.getAttribute("data-pick") === "describe") { n.focus(); return; }
    n.click();
  });
  $("#describe").addEventListener("input", function () {
    api.state.describe = this.value;
    renderNext();
    saveSoon();
  });
  $("#backToList").addEventListener("click", function () {
    api.state.pick = null;
    save();
    renderPick();
  });
  $("#next").addEventListener("click", function () {
    if (this.disabled) return;
    if (!api.state.pick) api.state.pick = { type: "describe" };
    api.state.view = "choose";
    save();
    show("choose");
    renderChoose();
  });

  // ---------- 02 Choose ----------
  function featureTitle(s) {
    if (s.pick && s.pick.type === "inbox") return s.pick.title;
    var first = String(s.describe || "").trim().split("\n")[0].trim();
    return first.length > 80 ? first.slice(0, 77).trim() + "…" : first || "Your feature";
  }
  function stores() {
    var j = api.project.json;
    return j && Array.isArray(j.stores) ? j.stores : [];
  }
  function visiblePieces() {
    var on = stores();
    return PIECES.filter(function (pc) { return !pc.store || on.indexOf(pc.key) >= 0; });
  }
  function fromSettings(pc) {
    var v = settings[pc.setting];
    if (pc.setting === "stores") return v !== "Never";
    if (pc.setting === "landing") return v === "Include";
    return v !== "Skip";
  }
  function ticked(pc) {
    var t = api.state.ticks;
    return t && typeof t[pc.key] === "boolean" ? t[pc.key] : fromSettings(pc);
  }
  function tickedKeys() { return visiblePieces().filter(ticked).map(function (pc) { return pc.key; }); }
  function voice() { return api.state.voice || (VOICES.indexOf(settings.voice) >= 0 ? settings.voice : "Plain"); }
  function audience() { return api.state.audience != null ? api.state.audience : (typeof settings.audience === "string" ? settings.audience : ""); }

  function renderChoose() {
    var s = api.state, p = projectName();
    $("#featureTitle").textContent = featureTitle(s);
    $("#pieceRows").innerHTML = visiblePieces().map(function (pc) {
      var on = ticked(pc);
      return '<button type="button" class="row" role="checkbox" aria-checked="' + on + '" data-piece="' + pc.key + '">' +
        '<span class="ck">' + icon(on ? "check" : "box") + '</span><span class="ri">' + icon(PIECE_ICON[pc.key]) + "</span>" +
        '<span class="m"><span class="t">' + esc(pc.title) + '</span><span class="s">' + esc(pc.sub.replace("{p}", p)) + "</span></span>" +
        '<span class="x">' + esc(pc.limit) + "</span></button>";
    }).join("");
    $("#voice").value = voice();
    if ($("#audience").value !== audience()) $("#audience").value = audience();
    if ($("#note").value !== s.note) $("#note").value = s.note;
    renderMake();
  }
  function renderMake() {
    var blocked = Date.now() < blockedUntil;
    $("#make").disabled = sending || blocked || !tickedKeys().length;
  }
  function setNote(text, warnTone) {
    var n = $("#sendNote");
    n.textContent = text || "Saved in this project. Nothing is posted anywhere.";
    n.style.color = warnTone ? "var(--sh-secondary)" : "";
  }

  $("#pieceRows").addEventListener("click", function (e) {
    var b = e.target.closest("[data-piece]");
    if (!b) return;
    var key = b.getAttribute("data-piece");
    var pc = PIECES.filter(function (x) { return x.key === key; })[0];
    var s = api.state;
    if (!s.ticks) s.ticks = {};
    s.ticks[key] = !ticked(pc);
    save();
    renderChoose();
    var again = $('#pieceRows [data-piece="' + key + '"]');
    if (again) again.focus();
  });
  $("#voice").addEventListener("change", function () { api.state.voice = this.value; save(); });
  $("#audience").addEventListener("input", function () { api.state.audience = this.value; saveSoon(); });
  $("#note").addEventListener("input", function () { api.state.note = this.value; saveSoon(); });
  $("#backToPick").addEventListener("click", function () {
    api.state.view = "pick";
    save();
    show("pick");
    renderPick();
  });

  // ---------- Sending ----------
  function slug(t) {
    var s = String(t || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    if (s.length > 40) s = s.slice(0, 40).replace(/-[^-]*$/, "") || s.slice(0, 40);
    return s.replace(/-+$/, "") || "launch-kit";
  }
  function today() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function kitId(title) {
    var base = today() + "-" + slug(title), id = base, n = 2;
    var taken = {};
    kits.forEach(function (k) { taken[k.id] = true; });
    while (taken[id]) id = base + "-" + n++;
    return id;
  }
  function briefText(id, s, keys) {
    var lines = ["Make a launch kit with the `make-launch-kit` skill.", "",
      "Kit id: " + id, "Folder: .araniko/plugins/shout/kits/" + id + "/", ""];
    if (s.pick && s.pick.type === "inbox") {
      var p = s.pick;
      lines.push("Feature: " + p.title);
      lines.push("From the Inbox: " + (p.kind === "pr" ? "pull request" : p.kind || "item") + (p.ref ? " " + p.ref : ""));
      if (p.url) lines.push("Link: " + p.url);
      if (String(p.text || "").trim()) lines.push("", "What it says:", String(p.text).trim());
    } else {
      lines.push("Feature, in the user's words:", String(s.describe || "").trim());
    }
    lines.push("", "Make these pieces:");
    keys.forEach(function (k) { lines.push("- " + BRIEF_NAME[k]); });
    if (keys.indexOf("shots") < 0) lines.push("No screenshots.");
    lines.push("", "Voice: " + voice());
    var aud = audience().trim();
    lines.push("Who it's for: " + (aud || "not given; work it out from project.md"));
    if (String(s.note || "").trim()) lines.push("Note from the user: " + String(s.note).trim());
    lines.push("", "Write only into the kit's folder. Never post anything.");
    return lines.join("\n");
  }
  function hourly(msg) {
    var m = /(\d+)\s*min/i.exec(msg);
    return { mins: m ? +m[1] : 0, text: "10 sent to " + projectName() + " this hour. Try again " + (m ? "in " + m[1] + " min" : "later") + "." };
  }
  api.send = function (title, brief) {
    if (typeof A.sendBrief !== "function") return Promise.reject(new Error("Open Shout in Araniko to send it."));
    return Promise.resolve().then(function () { return A.sendBrief({ title: title, brief: brief }); })
      .then(function (r) { return { waiting: !!(r && r.waiting) }; });
  };
  api.sendError = function (e) {
    var msg = (e && e.message) || String(e || "");
    if (/this hour/i.test(msg)) { var h = hourly(msg); return { text: h.text, mins: h.mins || 60 }; }
    return { text: msg && msg.length < 200 ? msg : "That didn't send. Try again.", mins: 0 };
  };

  $("#make").addEventListener("click", function () {
    if (this.disabled || sending) return;
    if (typeof A.sendBrief !== "function") { setNote("Open Shout in Araniko to send it.", true); return; }
    var s = api.state, keys = tickedKeys();
    if (!keys.length) return;
    var title = featureTitle(s);
    var id = kitId(title);
    var brief = briefText(id, s, keys);
    sending = true;
    $("#makeLabel").textContent = "Sending…";
    setNote("");
    renderMake();
    Promise.resolve().then(function () {
      return api.send("Launch kit: " + title, brief);
    }).then(function (r) {
      var waiting = r.waiting;
      var kit = { id: id, title: title, made: new Date().toISOString(), state: waiting ? "waiting" : "sent",
        pieces: keys.slice(), ask: "Launch kit: " + title, brief: brief };
      sending = false;
      $("#makeLabel").textContent = "Make the launch kit";
      api.saveKits([kit].concat(kits)).catch(function () {});
      api.state = fresh();
      lastJson = null;
      save();
      if (waiting) setStatus("Saved for " + projectName() + ". Nayo makes it when it starts.", { icon: "clock", ms: 6000 });
      api.openKit(id);
    }, function (e) {
      sending = false;
      $("#makeLabel").textContent = "Make the launch kit";
      var msg = (e && e.message) || String(e || "");
      if (/this hour/i.test(msg)) {
        var h = hourly(msg);
        setNote(h.text, true);
        blockedUntil = Date.now() + (h.mins ? h.mins * 60000 : 60 * 60000);
        clearTimeout(blockTimer);
        blockTimer = setTimeout(function () { blockedUntil = 0; setNote(""); renderMake(); }, blockedUntil - Date.now());
      } else {
        setNote(msg && msg.length < 200 ? msg : "That didn't send. Try again.", true);
      }
      renderMake(); // the pick, ticks and note stay as they are
    });
  });

  // ---------- Loading ----------
  function readProject() {
    if (!A.files || typeof A.files.read !== "function") return Promise.resolve(null);
    return Promise.resolve(A.files.read("project.json")).then(function (t) {
      if (typeof t !== "string" || !t.trim() || t.length > 100000) return null;
      var j;
      try { j = JSON.parse(t); } catch (e) { return null; }
      if (!j || typeof j !== "object" || Array.isArray(j)) return null;
      var st = Array.isArray(j.stores) ? j.stores.filter(function (x) { return x === "app-store" || x === "google-play"; }) : [];
      return { kind: typeof j.kind === "string" ? j.kind.slice(0, 20) : "other", stores: st };
    }, function () { return null; });
  }
  var ctx = typeof A.context === "function" ? Promise.resolve(A.context()).catch(function () { return null; }) : Promise.resolve(null);
  var sets = typeof A.settings === "function" ? Promise.resolve(A.settings()).catch(function () { return {}; }) : Promise.resolve({});
  var inbox = A.inbox && typeof A.inbox.list === "function" ? Promise.resolve(A.inbox.list()).catch(function () { return []; }) : Promise.resolve([]);

  renderKits();
  api.ready = Promise.all([ctx, sets, inbox, readProject(), get("kits"), get("draft")]).then(function (r) {
    var c = r[0];
    if (c && c.project && typeof c.project.name === "string" && c.project.name) api.project.name = c.project.name;
    document.body.setAttribute("data-place", (c && c.place) || "project-tab");
    settings = r[1] && typeof r[1] === "object" ? r[1] : {};
    var list = r[2] && Array.isArray(r[2].items) ? r[2].items : r[2];
    finished = pickRows(list, Date.now());
    api.project.json = r[3];
    kits = sortKits(cleanKits(r[4]));
    api.state = cleanDraft(r[5]);
    lastJson = r[5] ? JSON.stringify(api.state) : "";
    loaded = true;
    api.openKit(null);
    if (view === "pick" && !finished.length) $("#describe").focus();
  });
})();
