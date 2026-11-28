// Shout, part 2: 04, a ready kit's text pieces. Check, edit and copy them; edits live in storage only
// (edit:<kit-id>:<piece>:<version>, version counted from 1). Nayo's files are never changed.
//
// Part 3 hook: Shout.renderShots(panel, kit, status) fills the Screenshots piece when it's defined;
// until then a placeholder shows. Shout.kitView = {id, kit, status} is the kit on screen.
(function () {
  "use strict";
  var S = window.Shout, A = window.araniko;
  if (!S || !A) return;

  var TITLE = { x: "X post", linkedin: "LinkedIn post", instagram: "Instagram caption", "app-store": "App Store",
    "google-play": "Google Play", landing: "Landing page" };
  var ICON = { x: "x", linkedin: "linkedin", instagram: "instagram", "app-store": "appStore", "google-play": "playStore", landing: "landing" };
  var LIMIT = { x: 280, linkedin: 3000, instagram: 2200, "app-store": 4000, "google-play": 500 };
  var WHO = { x: "X", linkedin: "LinkedIn", instagram: "Instagram", "app-store": "The App Store", "google-play": "Google Play" };
  var SAVE_AFTER = 300, COPIED_MS = 2000;
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  var store = A.storage && typeof A.storage.get === "function" ? A.storage : null;
  function $(s) { return document.querySelector(s); }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function btn(cls, iconKey, label) {
    var b = el("button", cls);
    b.type = "button";
    if (iconKey) b.innerHTML = S.icon(iconKey);
    b.appendChild(el("span", null, label));
    return b;
  }
  function fmt(n) { return Number(n).toLocaleString("en-US"); }
  function unwrap(r) { return r && typeof r === "object" && "value" in r ? r.value : r; }

  // ---------- Counting, as people see it ----------
  var seg = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;
  function count(t) {
    t = String(t || "");
    if (!seg) return Array.from(t).length;
    var n = 0, it = seg.segment(t)[Symbol.iterator]();
    while (!it.next().done) n++;
    return n;
  }
  S.countGraphemes = count;

  // ---------- State ----------
  var cur = null; // {id, kit, status, gone, damaged}
  var open = {};  // id -> {piece, version: {key: index}}
  var edits = {}; // storage key -> text (only the edited ones)
  var loadedEdits = {}; // id -> true once its edits are read
  var saveTimers = {};

  function ekey(id, piece, vi) { return "edit:" + id + ":" + piece + ":" + (vi + 1); }
  function pieceOf(key) { return cur && cur.kit ? cur.kit.pieces.filter(function (p) { return p.key === key; })[0] : null; }
  function versionIndex(p) {
    var o = open[cur.id] || (open[cur.id] = { piece: null, version: {} });
    var vi = o.version[p.key];
    return typeof vi === "number" && vi < p.versions.length ? vi : p.versions.length - 1;
  }
  function shown(p, vi) {
    var k = ekey(cur.id, p.key, vi);
    return Object.prototype.hasOwnProperty.call(edits, k) ? edits[k] : p.versions[vi];
  }
  function isEdited(p, vi) {
    var k = ekey(cur.id, p.key, vi);
    return Object.prototype.hasOwnProperty.call(edits, k) && edits[k] !== p.versions[vi];
  }

  // ---------- Edits in storage ----------
  function writeEdit(k) {
    clearTimeout(saveTimers[k]); delete saveTimers[k];
    if (!store) return;
    var has = Object.prototype.hasOwnProperty.call(edits, k);
    Promise.resolve(has ? store.set(k, edits[k]) : store.delete(k)).catch(function (e) {
      console.warn("[Shout] edit not saved:", (e && e.message) || e);
    });
  }
  function saveSoon(k) {
    clearTimeout(saveTimers[k]);
    saveTimers[k] = setTimeout(function () { writeEdit(k); }, SAVE_AFTER);
  }
  function flush() { Object.keys(saveTimers).forEach(writeEdit); }
  window.addEventListener("pagehide", flush);
  window.addEventListener("beforeunload", flush);
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") flush(); });

  function loadEdits(id) {
    if (loadedEdits[id] || !store) return Promise.resolve();
    var prefix = "edit:" + id + ":";
    return S.storageKeys().then(function (keys) {
      keys = keys.filter(function (k) { return k.indexOf(prefix) === 0; });
      return Promise.all(keys.map(function (k) {
        return Promise.resolve(store.get(k)).then(function (v) {
          v = unwrap(v);
          if (typeof v === "string" && !saveTimers[k]) edits[k] = v.slice(0, 20000);
        }, function () {});
      }));
    }).then(function () { loadedEdits[id] = true; });
  }
  function kitEdits(id) {
    var prefix = "edit:" + id + ":";
    return Object.keys(edits).filter(function (k) { return k.indexOf(prefix) === 0; }).sort();
  }

  // ---------- Copying ----------
  var noteEl = null;
  function setNote(t) { if (noteEl) noteEl.textContent = t || ""; }
  function copyText(text, box) {
    if (typeof A.copy !== "function") {
      if (box) { box.focus(); box.select(); }
      S.setStatus("Press ⌘C to copy", { icon: "copy", ms: 4000 });
      return Promise.resolve(false);
    }
    setNote("");
    return Promise.resolve().then(function () { return A.copy(text); }).then(function () {
      S.setStatus("Copied", { icon: "tick", ms: COPIED_MS });
      return true;
    }, function (e) {
      var m = (e && e.message) || "";
      setNote(m && m.length < 200 ? m : "That didn't copy. Try again.");
      return false;
    });
  }
  function everything() {
    if (!cur || !cur.kit) return "";
    return cur.kit.pieces.map(function (p) {
      return TITLE[p.key] + "\n\n" + String(shown(p, versionIndex(p))).trim();
    }).join("\n\n\n") + "\n";
  }
  // Copy my edits, when the kit's folder is gone: what's in storage, a heading per piece and version.
  function editsText(id) {
    return kitEdits(id).map(function (k) {
      var parts = k.split(":"), piece = parts[parts.length - 2], v = parts[parts.length - 1];
      return (TITLE[piece] || piece) + (v !== "1" ? " (version " + v + ")" : "") + "\n\n" + String(edits[k]).trim();
    }).join("\n\n\n") + "\n";
  }

  // ---------- Rendering ----------
  function madeLine(k, kit) {
    var ms = Date.parse(kit.made_at) || Date.parse(k.made) || 0;
    var bits = [];
    if (ms) {
      var d = new Date(ms), now = new Date();
      var day = d.toDateString() === now.toDateString() ? "today" : d.getDate() + " " + MONTHS[d.getMonth()];
      var h = d.getHours(), m = d.getMinutes();
      bits.push("Made " + day + " at " + (h % 12 || 12) + ":" + (m < 10 ? "0" : "") + m + " " + (h < 12 ? "am" : "pm"));
    }
    if (kit.voice) bits.push(kit.voice + " voice");
    if (kit.audience) bits.push("for " + kit.audience.charAt(0).toLowerCase() + kit.audience.slice(1));
    return bits.join(" · ");
  }
  function showShots(k) {
    if (!cur.kit) return false;
    if (cur.kit.shots.length) return true;
    if (cur.status && cur.status.skipped.some(function (s) { return s.piece === "shots"; })) return true;
    return Array.isArray(k.pieces) && k.pieces.indexOf("shots") >= 0;
  }

  function message(iconKey, text, strong) {
    var m = el("div", "msg big");
    m.insertAdjacentHTML("afterbegin", S.icon(iconKey));
    var t = el("div");
    if (strong) t.appendChild(el("b", null, strong + " "));
    t.appendChild(document.createTextNode(text));
    m.appendChild(t);
    return m;
  }

  function render(keepFocus) {
    var body = $("#kitBody");
    var k = cur && S.kits().filter(function (x) { return x.id === cur.id; })[0];
    if (!k) return;
    $("#kitTitle").textContent = (cur.kit && cur.kit.feature.title) || k.title;
    $("#kitSub").textContent = cur.kit ? madeLine(k, cur.kit) : "";
    noteEl = null;

    var focus = null;
    if (keepFocus) {
      var a = document.activeElement;
      if (a && a.id === "pieceText") focus = { s: a.selectionStart, e: a.selectionEnd, top: a.scrollTop };
    }
    body.textContent = "";

    if (cur.gone) {
      var g = el("div", "state");
      g.appendChild(message("alert", "This kit's folder isn't in the project any more." +
        (kitEdits(k.id).length ? " Your edits are still here." : "")));
      var ga = el("div", "acts");
      if (kitEdits(k.id).length) {
        var ce = btn("btn ghost sm", "copy", "Copy my edits");
        ce.addEventListener("click", function () { copyText(editsText(k.id), null); });
        ga.appendChild(ce);
      }
      var rm = btn("btn ghost sm", null, "Remove");
      rm.addEventListener("click", function () { S.removeKit(k.id); });
      ga.appendChild(rm);
      g.appendChild(ga);
      noteEl = el("p", "note-line"); noteEl.setAttribute("role", "status");
      g.appendChild(noteEl);
      body.appendChild(g);
      return;
    }
    if (cur.damaged || !cur.kit) {
      var dmg = el("div", "state");
      dmg.appendChild(message("alert", cur.damaged || cur.status ? "This kit's file is damaged." : "Reading the kit…"));
      if (cur.damaged || cur.status) {
        var da = el("div", "acts");
        var again = btn("btn ghost sm", "refresh", "Try again");
        again.addEventListener("click", function () { load(k.id, true); });
        da.appendChild(again);
        dmg.appendChild(da);
      }
      body.appendChild(dmg);
      return;
    }

    var o = open[k.id] || (open[k.id] = { piece: null, version: {} });
    var keys = cur.kit.pieces.map(function (p) { return p.key; });
    var withShots = showShots(k);
    if (o.piece !== "shots" && o.piece !== "all" && keys.indexOf(o.piece) < 0) o.piece = keys[0] || (withShots ? "shots" : null);
    if (o.piece === "shots" && !withShots) o.piece = keys[0] || null;

    var grid = el("div", "kitgrid");
    var list = el("div", "pieces");
    list.setAttribute("role", "tablist");
    list.setAttribute("aria-label", "Pieces");
    cur.kit.pieces.forEach(function (p) {
      var n = count(shown(p, versionIndex(p))), lim = LIMIT[p.key];
      var b = el("button", "pc" + (o.piece === p.key ? " on" : ""));
      b.type = "button";
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", o.piece === p.key ? "true" : "false");
      b.setAttribute("data-piece", p.key);
      b.innerHTML = S.icon(ICON[p.key]);
      b.appendChild(el("span", "pt", TITLE[p.key]));
      b.appendChild(el("span", "n" + (lim && n > lim ? " red" : ""), fmt(n)));
      list.appendChild(b);
    });
    if (withShots) {
      var sb = el("button", "pc" + (o.piece === "shots" ? " on" : ""));
      sb.type = "button";
      sb.setAttribute("role", "tab");
      sb.setAttribute("data-piece", "shots");
      sb.innerHTML = S.icon("image");
      sb.appendChild(el("span", "pt", "Screenshots"));
      sb.appendChild(el("span", "n", cur.kit.shots.length ? String(cur.kit.shots.length) : "–"));
      list.appendChild(sb);
    }
    if (keys.length) {
      list.appendChild(el("div", "pdiv"));
      var all = el("button", "pc");
      all.type = "button";
      all.id = "copyAll";
      all.innerHTML = S.icon("copy");
      all.appendChild(el("span", "pt", "Copy everything"));
      list.appendChild(all);
    }
    list.addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b) return;
      if (b.id === "copyAll") { copyAll(); return; }
      o.piece = b.getAttribute("data-piece");
      render(false);
    });
    grid.appendChild(list);

    var pane = el("div", "pane");
    grid.appendChild(pane);
    body.appendChild(grid);

    if (o.piece === "shots") { renderShots(pane); return; }
    if (o.piece === "all") { renderAll(pane); return; }
    var p = pieceOf(o.piece);
    if (!p) { pane.appendChild(el("p", "sub", "There's no text in this kit yet.")); return; }
    renderPiece(pane, p, focus);
  }

  function renderShots(pane) {
    if (typeof S.renderShots === "function") { S.renderShots(pane, cur.kit, cur.status); return; }
    var h = el("div", "ph2");
    h.appendChild(el("h3", null, "Screenshots"));
    pane.appendChild(h);
    var skip = cur.status && cur.status.skipped.filter(function (s) { return s.piece === "shots"; })[0];
    if (skip) pane.appendChild(message("info", skip.why || "Nayo skipped the screenshots.", null));
    else {
      var names = el("ul", "shotnames");
      cur.kit.shots.forEach(function (s) { names.appendChild(el("li", null, (s.caption ? s.caption + " · " : "") + s.file)); });
      pane.appendChild(cur.kit.shots.length ? names : el("p", "sub", "No screenshots in this kit yet."));
    }
  }

  // Shown only when araniko.copy is missing: everything in one box, selected, to copy with ⌘C.
  function renderAll(pane) {
    var h = el("div", "ph2");
    h.appendChild(el("h3", null, "Everything"));
    pane.appendChild(h);
    var box = el("textarea", "ta piece");
    box.readOnly = true;
    box.value = everything();
    box.setAttribute("aria-label", "Every piece");
    pane.appendChild(box);
    setTimeout(function () { box.focus(); box.select(); }, 0);
  }
  function copyAll() {
    if (typeof A.copy !== "function") {
      open[cur.id].piece = "all";
      render(false);
      S.setStatus("Press ⌘C to copy", { icon: "copy", ms: 4000 });
      return;
    }
    copyText(everything(), null);
  }

  function renderPiece(pane, p, focus) {
    var id = cur.id, vi = versionIndex(p), k = ekey(id, p.key, vi), lim = LIMIT[p.key];
    var head = el("div", "ph2");
    head.appendChild(el("h3", null, TITLE[p.key]));
    var c = el("span", "c");
    head.appendChild(c);
    head.appendChild(el("span", "sp"));
    var edited = el("span", "saved");
    edited.innerHTML = S.icon("edit");
    edited.appendChild(el("span", null, "Edited"));
    head.appendChild(edited);
    pane.appendChild(head);

    var box = el("textarea", "ta piece");
    box.id = "pieceText";
    box.spellcheck = true;
    box.maxLength = 20000;
    box.setAttribute("aria-label", TITLE[p.key]);
    box.value = shown(p, vi);
    pane.appendChild(box);
    var over = el("p", "over");
    over.setAttribute("aria-live", "polite");
    pane.appendChild(over);

    var acts = el("div", "acts");
    var copy = btn("btn fill", "copy", "Copy");
    var undo = btn("btn ghost sm", null, "Undo my edits");
    var more = btn("btn ghost sm", "refresh", "Write another version");
    acts.appendChild(copy); acts.appendChild(undo); acts.appendChild(el("span", "sp")); acts.appendChild(more);
    pane.appendChild(acts);
    noteEl = el("p", "note-line");
    noteEl.setAttribute("role", "status");
    pane.appendChild(noteEl);

    var foot = el("p", "tip");
    if (p.versions.length > 1) {
      var vl = el("span", "vers");
      vl.appendChild(document.createTextNode("Version " + (vi + 1) + " of " + p.versions.length + " · see version "));
      var first = true;
      p.versions.forEach(function (_, i) {
        if (i === vi) return;
        if (!first) vl.appendChild(document.createTextNode(", "));
        first = false;
        var l = el("button", "link", String(i + 1));
        l.type = "button";
        l.setAttribute("aria-label", "See version " + (i + 1));
        l.addEventListener("click", function () { open[id].version[p.key] = i; render(false); });
        vl.appendChild(l);
      });
      foot.appendChild(vl);
    }
    if (p.tip) foot.appendChild(el("span", "tipt", p.tip));
    if (foot.childNodes.length) pane.appendChild(foot);

    function refresh() {
      var n = count(box.value), red = !!lim && n > lim;
      c.textContent = lim ? fmt(n) + " of " + fmt(lim) + " characters" : fmt(n) + " characters";
      c.classList.toggle("red", red);
      over.hidden = !red;
      over.textContent = red ? fmt(n - lim) + " over. " + WHO[p.key] + " cuts it off after " + fmt(lim) + "." : "";
      var ed = isEdited(p, vi);
      edited.hidden = !ed;
      undo.hidden = !ed;
      var nEl = document.querySelector('.pieces [data-piece="' + p.key + '"] .n');
      if (nEl) { nEl.textContent = fmt(n); nEl.classList.toggle("red", red); }
    }
    refresh();

    box.addEventListener("input", function () {
      if (box.value === p.versions[vi]) delete edits[k];
      else edits[k] = box.value;
      saveSoon(k);
      refresh();
    });
    undo.addEventListener("click", function () {
      delete edits[k];
      writeEdit(k);
      box.value = p.versions[vi];
      refresh();
      box.focus();
    });
    copy.addEventListener("click", function () { copyText(box.value, box); });
    more.addEventListener("click", function () {
      if (more.disabled) return;
      more.disabled = true;
      setNote("");
      S.send("Launch kit: another " + TITLE[p.key], "Another version of the " + p.key + " in launch kit " + id).then(function (r) {
        more.disabled = false;
        S.setStatus(r.waiting ? "Saved for " + S.project.name + ". Nayo makes it when it starts."
          : "Asked Nayo for another version. It shows here when it's ready.", { icon: r.waiting ? "clock" : "sent", ms: 5000 });
      }, function (e) {
        var se = S.sendError(e);
        setNote(se.text);
        if (se.mins) setTimeout(function () { more.disabled = false; }, se.mins * 60000);
        else more.disabled = false;
      });
    });

    if (focus) {
      box.focus();
      try { box.setSelectionRange(Math.min(focus.s, box.value.length), Math.min(focus.e, box.value.length)); } catch (e) { /* ignore */ }
      box.scrollTop = focus.top;
    }
  }

  // ---------- Loading ----------
  var lastJson = {};
  function load(id, force) {
    return Promise.all([S.readKit(id), loadEdits(id)]).then(function (r) {
      if (!cur || cur.id !== id) return;
      var res = r[0];
      if (res.failedRead && cur.kit) return; // keep what's shown
      var json = JSON.stringify([res.kit, res.status, res.damaged]);
      if (!force && json === lastJson[id] && cur.loaded) return;
      lastJson[id] = json;
      cur.kit = res.kit;
      cur.status = res.status;
      cur.damaged = res.damaged;
      cur.gone = !res.kit && !res.status && !res.damaged && !res.failedRead;
      cur.loaded = true;
      S.kitView = { id: id, kit: cur.kit, status: cur.status };
      render(true);
    });
  }

  S.on("open", function (k) {
    if (k.state !== "ready") { cur = null; return; }
    cur = { id: k.id, kit: null, status: null, damaged: false, gone: false, loaded: false };
    $("#kitSub").textContent = "";
    $("#kitBody").textContent = "";
    load(k.id, true);
  });
  S.on("view", function (v) { if (v !== "kit") { flush(); cur = null; } });
  S.onKitFiles(function (id) { if (cur && cur.id === id) load(id, false); });
})();
