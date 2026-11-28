// Shout, part 3: a ready kit's Screenshots panel (05), the ••• menu in #kitTools, and the skipped state.
//
// Defines Shout.renderShots(panel, kit, status), which kit.js calls for the Screenshots piece.
// Pictures come from araniko.files.image (paths relative to the plugin's folder: kits/<id>/shots/…),
// one at a time, shown as data: URLs. The decoded URLs live only in `cache` while the panel is open;
// they are dropped when another piece, kit or view is opened, and never go to storage.
// Without araniko.files.image (Araniko before 2.21) the panel lists the files and the folder path.
(function () {
  "use strict";
  var S = window.Shout, A = window.araniko;
  if (!S || !A) return;

  var COPIED_MS = 2000;
  var files = A.files || {};
  function can(name) { return typeof files[name] === "function"; }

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
  function errText(e, fallback) {
    var m = (e && e.message) || (typeof e === "string" ? e : "");
    return m && m.length < 200 ? m : fallback;
  }
  function kitPath(id, file) { return "kits/" + id + "/" + file; }
  function fileName(f) { return String(f).split("/").pop(); }

  // ---------- Pictures, while the panel is open ----------
  // cache: {id, urls: {file: dataURL | null (missing) | false (couldn't load)}, gen}
  var cache = { id: null, urls: {}, gen: 0 };
  var picked = {}; // kit id -> file
  var pane = null; // the panel on screen, or null

  function drop() {
    cache = { id: null, urls: {}, gen: cache.gen + 1 };
    pane = null;
    closeBig();
  }
  function toDataUrl(r) {
    if (!r || typeof r !== "object" || typeof r.data !== "string") return null;
    var t = String(r.type || "").toLowerCase().replace(/^image\//, "");
    if (t === "jpg") t = "jpeg";
    if (t !== "png" && t !== "jpeg") return false;
    var d = r.data.replace(/\s+/g, "");
    if (!d || !/^[A-Za-z0-9+/]+={0,2}$/.test(d)) return false;
    return "data:image/" + t + ";base64," + d;
  }
  // Load the kit's pictures one after another; each one fills its frame as it arrives.
  function loadPictures(id, shots) {
    var gen = cache.gen;
    var todo = shots.filter(function (s) { return !Object.prototype.hasOwnProperty.call(cache.urls, s.file); });
    return todo.reduce(function (p, s) {
      return p.then(function () {
        if (gen !== cache.gen || cache.id !== id) return;
        return Promise.resolve().then(function () { return files.image(kitPath(id, s.file)); }).then(function (r) {
          return r == null ? null : toDataUrl(r);
        }, function () { return false; }).then(function (url) {
          if (gen !== cache.gen || cache.id !== id) return;
          cache.urls[s.file] = url;
          fillFrame(s.file);
          if (picked[id] === s.file) updateActs();
        });
      });
    }, Promise.resolve());
  }
  function frameContent(frame, file) {
    frame.textContent = "";
    var has = Object.prototype.hasOwnProperty.call(cache.urls, file);
    var url = has ? cache.urls[file] : undefined;
    if (url) {
      var img = el("img");
      img.alt = "";
      img.decoding = "async";
      img.src = url;
      frame.appendChild(img);
    } else if (url === null) {
      frame.appendChild(el("span", "gone", "This picture isn't there any more"));
    } else if (url === false) {
      frame.appendChild(el("span", "gone", "This picture couldn't be shown."));
    } else {
      frame.appendChild(el("span", "wait", ""));
    }
  }
  function fillFrame(file) {
    if (!pane) return;
    var b = pane.querySelector('.shot[data-file="' + cssEsc(file) + '"] .frame');
    if (b) frameContent(b, file);
    if (big && big.file === file) renderBig();
  }
  function cssEsc(s) { return window.CSS && CSS.escape ? CSS.escape(s) : String(s).replace(/["\\]/g, "\\$&"); }

  // ---------- The large view (click a picked picture again) ----------
  var big = null; // {file, node}
  function closeBig() {
    if (!big) return;
    big.node.remove();
    document.removeEventListener("keydown", bigKey, true);
    var back = pane && pane.querySelector('.shot[data-file="' + cssEsc(big.file) + '"]');
    big = null;
    if (back) back.focus();
  }
  function bigKey(e) { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeBig(); } }
  function openBig(s) {
    closeBig();
    var n = el("div", "shotbig");
    n.setAttribute("role", "dialog");
    n.setAttribute("aria-modal", "true");
    n.setAttribute("aria-label", s.caption || fileName(s.file));
    n.tabIndex = -1;
    n.addEventListener("click", function () { closeBig(); });
    big = { file: s.file, shot: s, node: n };
    document.body.appendChild(n);
    renderBig();
    document.addEventListener("keydown", bigKey, true);
    n.focus();
  }
  function renderBig() {
    var n = big.node, s = big.shot, url = cache.urls[s.file];
    n.textContent = "";
    var box = el("div", "bigbox");
    if (url) { var img = el("img"); img.alt = s.caption || ""; img.src = url; box.appendChild(img); }
    else box.appendChild(el("span", "gone", url === null ? "This picture isn't there any more" : "Loading…"));
    n.appendChild(box);
    var cap = el("div", "bigcap");
    cap.appendChild(el("span", "t", s.caption || fileName(s.file)));
    var meta = [s.where, s.width && s.height ? s.width + " × " + s.height : ""].filter(Boolean).join(" · ");
    if (meta) cap.appendChild(el("span", "m", meta));
    n.appendChild(cap);
  }

  // ---------- Sending ----------
  function shotsBrief(id) {
    return ["Make new screenshots for launch kit " + id + ".", "",
      "Use the `make-launch-kit` skill. Kit folder: .araniko/plugins/shout/kits/" + id + "/",
      "Replace shots/ and the shots in kit.json; change nothing else.", "",
      "Use demo data only. Write only into the kit's folder. Never post anything."].join("\n");
  }
  function demoBrief(id) {
    return ["Add a small, safe demo data set to this project, so the `make-launch-kit` skill can take screenshots without real data.", "",
      "Made-up names, amounts and content only; never real people's data.",
      "Say how to load it in .araniko/plugins/shout/project.json under \"demo_data\" (and in project.md).", "",
      "Then make new screenshots for launch kit " + id + " with the `make-launch-kit` skill: replace shots/ and the shots in kits/" + id + "/kit.json; change nothing else.",
      "", "Never post anything."].join("\n");
  }
  // Sends a brief from a button; the result goes in the floating line, errors also in `note` if given.
  function sendFrom(button, title, brief, note) {
    if (button && button.disabled) return;
    if (button) button.disabled = true;
    if (note) note.textContent = "";
    S.send(title, brief).then(function (r) {
      S.setStatus(r.waiting ? "Saved for " + S.project.name + ". Nayo makes it when it starts."
        : "Sent to Nayo. The new screenshots show here when they're ready.", { icon: r.waiting ? "clock" : "sent", ms: 6000 });
      if (button) button.disabled = false;
    }, function (e) {
      var se = S.sendError(e);
      if (note) note.textContent = se.text;
      else S.setStatus(se.text, { icon: "alert", ms: 6000 });
      if (!button) return;
      if (se.mins) setTimeout(function () { button.disabled = false; }, se.mins * 60000);
      else button.disabled = false;
    });
  }
  S.makeShotsAgain = function (id, button, note) {
    sendFrom(button, "New screenshots for launch kit " + id, shotsBrief(id), note);
  };

  // ---------- The panel ----------
  var acts = null; // {copy, finder, note, id, shots}
  function pickedShot() {
    if (!acts) return null;
    var f = picked[acts.id];
    return acts.shots.filter(function (s) { return s.file === f; })[0] || null;
  }
  function updateActs() {
    if (!acts || !acts.copy) return;
    var s = pickedShot();
    var ok = s && cache.urls[s.file];
    if (!acts.copy.copying) acts.copy.disabled = !ok;
  }

  function header(text) {
    var h = el("div", "ph2");
    h.appendChild(el("h3", null, "Screenshots"));
    if (text) h.appendChild(el("span", "c", text));
    return h;
  }
  function whereLine(shots) {
    var w = shots.map(function (s) { return s.where; });
    var same = w[0] && w.every(function (x) { return x === w[0]; }) ? w[0] : "";
    var n = shots.length;
    return n + (n === 1 ? " screenshot" : "") + " from " + S.project.name + (same ? " on " + same : "");
  }

  function demoReason(why) { return /demo[ _-]?data|real[- ](looking )?(data|names|people)/i.test(why || ""); }
  function readDemoData() {
    if (!can("read")) return Promise.resolve(undefined);
    return Promise.resolve().then(function () { return files.read("project.json"); }).then(function (t) {
      if (typeof t !== "string" || t.length > 100000) return undefined;
      try { var j = JSON.parse(t); return j && typeof j === "object" && "demo_data" in j ? j.demo_data : undefined; }
      catch (e) { return undefined; }
    }, function () { return undefined; });
  }

  function renderSkipped(p, id, skip) {
    p.appendChild(header(""));
    var why = String(skip.why || "").trim() || "Nayo skipped the screenshots.";
    var m = el("div", "msg big");
    m.insertAdjacentHTML("afterbegin", S.icon("info"));
    var t = el("div");
    var cut = why.search(/[.!?](\s|$)/);
    if (cut > 0 && cut < why.length - 1) {
      t.appendChild(el("b", null, why.slice(0, cut + 1)));
      t.appendChild(document.createTextNode(" " + why.slice(cut + 1).trim()));
    } else t.appendChild(document.createTextNode(why));
    m.appendChild(t);
    p.appendChild(m);
    var a = el("div", "acts");
    var note = el("p", "note-line");
    note.setAttribute("role", "status");
    p.appendChild(a);
    p.appendChild(note);
    function addAgain() {
      var again = btn("btn ghost sm", "refresh", "Make screenshots again");
      again.addEventListener("click", function () { S.makeShotsAgain(id, again, note); });
      a.appendChild(again);
    }
    function addDemo() {
      var demo = btn("btn ghost sm", null, "Ask Nayo to add demo data");
      demo.id = "askDemo";
      demo.addEventListener("click", function () {
        sendFrom(demo, "Add demo data for Shout's screenshots", demoBrief(id), note);
      });
      a.appendChild(demo);
    }
    if (demoReason(why)) { addDemo(); return; }
    var myPane = p;
    readDemoData().then(function (d) {
      if (pane !== myPane) return;
      if (d === null) addDemo(); else addAgain();
    });
  }

  function renderNames(p, id, shots) {
    p.appendChild(header(shots.length ? whereLine(shots) : ""));
    var list = el("ul", "shotnames");
    shots.forEach(function (s) {
      var li = el("li");
      li.appendChild(el("span", "mono", fileName(s.file)));
      if (s.caption) li.appendChild(document.createTextNode(" · " + s.caption));
      list.appendChild(li);
    });
    p.appendChild(list);
    var where = el("p", "shotdir");
    where.appendChild(document.createTextNode("In "));
    where.appendChild(el("span", "mono", ".araniko/plugins/shout/kits/" + id + "/shots/"));
    p.appendChild(where);
    var a = el("div", "acts");
    var note = el("p", "note-line");
    note.setAttribute("role", "status");
    if (can("reveal")) {
      var f = btn("btn ghost sm", "folder", "Show in Finder");
      f.addEventListener("click", function () { reveal(kitPath(id, shots[0].file), note); });
      a.appendChild(f);
    }
    a.appendChild(el("span", "sp"));
    var again = btn("btn ghost sm", "refresh", "Make screenshots again");
    again.addEventListener("click", function () { S.makeShotsAgain(id, again, note); });
    a.appendChild(again);
    p.appendChild(a);
    p.appendChild(note);
  }

  function reveal(path, note) {
    if (note) note.textContent = "";
    Promise.resolve().then(function () { return files.reveal(path); }).catch(function (e) {
      var m = errText(e, "That couldn't be shown in Finder.");
      if (note) note.textContent = m; else S.setStatus(m, { icon: "alert", ms: 5000 });
    });
  }

  function renderPictures(p, id, shots) {
    if (!picked[id] || !shots.some(function (s) { return s.file === picked[id]; })) picked[id] = shots[0].file;
    p.appendChild(header(whereLine(shots)));
    var row = el("div", "shots" + (shots.length > 4 ? " five" : ""));
    row.setAttribute("role", "listbox");
    row.setAttribute("aria-label", "Screenshots");
    shots.forEach(function (s) {
      var b = el("button", "shot" + (picked[id] === s.file ? " on" : ""));
      b.type = "button";
      b.setAttribute("role", "option");
      b.setAttribute("aria-selected", picked[id] === s.file ? "true" : "false");
      b.setAttribute("data-file", s.file);
      b.title = "Click again to see it large";
      var fr = el("div", "frame");
      frameContent(fr, s.file);
      b.appendChild(fr);
      b.appendChild(el("span", "cap", s.caption || fileName(s.file)));
      if (s.width && s.height) b.appendChild(el("span", "dim", s.width + " × " + s.height));
      row.appendChild(b);
    });
    row.addEventListener("click", function (e) {
      var b = e.target.closest(".shot");
      if (!b) return;
      var f = b.getAttribute("data-file");
      if (picked[id] === f) { openBig(shots.filter(function (s) { return s.file === f; })[0]); return; }
      picked[id] = f;
      row.querySelectorAll(".shot").forEach(function (x) {
        var on = x === b;
        x.classList.toggle("on", on);
        x.setAttribute("aria-selected", on ? "true" : "false");
      });
      if (acts.note) acts.note.textContent = "";
      updateActs();
    });
    p.appendChild(row);

    var a = el("div", "acts shotacts");
    var copy = btn("btn fill", "copy", "Copy picture");
    copy.id = "copyPicture";
    var note = el("p", "note-line");
    note.setAttribute("role", "status");
    copy.addEventListener("click", function () {
      var s = pickedShot();
      if (!s || copy.disabled) return;
      copy.disabled = true;
      copy.copying = true;
      note.textContent = "";
      var label = copy.querySelector("span");
      Promise.resolve().then(function () { return files.copyImage(kitPath(id, s.file)); }).then(function () {
        label.textContent = "Copied";
        copy.querySelector("svg").outerHTML = S.icon("tick");
        setTimeout(function () {
          if (!copy.isConnected) return;
          label.textContent = "Copy picture";
          copy.querySelector("svg").outerHTML = S.icon("copy");
          copy.copying = false;
          updateActs();
        }, COPIED_MS);
      }, function (e) {
        note.textContent = errText(e, "That picture didn't copy. Try again.");
        setTimeout(function () { copy.copying = false; if (copy.isConnected) updateActs(); }, COPIED_MS);
      });
    });
    a.appendChild(copy);
    var finder = null;
    if (can("reveal")) {
      finder = btn("btn ghost sm", "folder", "Show in Finder");
      finder.id = "showShot";
      finder.addEventListener("click", function () {
        var s = pickedShot();
        if (s) reveal(kitPath(id, s.file), note);
      });
      a.appendChild(finder);
    }
    a.appendChild(el("span", "sp"));
    var again = btn("btn ghost sm", "refresh", "Make screenshots again");
    again.id = "shotsAgain";
    again.addEventListener("click", function () { S.makeShotsAgain(id, again, note); });
    a.appendChild(again);
    p.appendChild(a);
    p.appendChild(note);

    acts = { copy: copy, finder: finder, note: note, id: id, shots: shots };
    updateActs();
    loadPictures(id, shots);
  }

  S.renderShots = function (panel, kit, status) {
    var id = S.kitView && S.kitView.id;
    if (!id || !kit) return;
    if (cache.id !== id) { drop(); cache.id = id; }
    // Re-rendered with the same kit (files changed): drop pictures whose file is no longer listed,
    // and re-read all of them if kit.json changed, since Nayo may have replaced shots/.
    var sig = JSON.stringify(kit.shots);
    if (cache.sig !== sig) { cache.urls = {}; cache.gen++; cache.sig = sig; }
    pane = panel;
    acts = null;
    closeBig();
    var shots = kit.shots || [];
    var skip = status && status.skipped.filter(function (s) { return s.piece === "shots"; })[0];
    if (!shots.length && skip) { renderSkipped(panel, id, skip); return; }
    if (!shots.length) {
      panel.appendChild(header(""));
      panel.appendChild(el("p", "sub", "No screenshots in this kit yet."));
      var a = el("div", "acts"), note = el("p", "note-line");
      var again = btn("btn ghost sm", "refresh", "Make screenshots again");
      again.addEventListener("click", function () { S.makeShotsAgain(id, again, note); });
      a.appendChild(again);
      panel.appendChild(a);
      panel.appendChild(note);
      return;
    }
    if (!can("image")) { renderNames(panel, id, shots); return; }
    renderPictures(panel, id, shots);
  };

  // Drop the pictures once the panel closes: another piece, another kit, or another view.
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("#kitBody .pieces button");
    if (b && b.getAttribute("data-piece") !== "shots") drop();
  }, true);
  S.on("view", function (v) { if (v !== "kit") { drop(); closeMenu(false); } });

  // ---------- The ••• menu ----------
  var menu = null, menuBtn = null, menuId = null;
  function closeMenu(focusBack) {
    if (!menu) return;
    menu.remove();
    menu = null;
    document.removeEventListener("keydown", menuKey, true);
    document.removeEventListener("mousedown", menuOutside, true);
    if (menuBtn) {
      menuBtn.setAttribute("aria-expanded", "false");
      if (focusBack) menuBtn.focus();
    }
  }
  function menuKey(e) {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeMenu(true); return; }
    if (e.key === "Tab") { closeMenu(false); return; }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      var items = Array.prototype.slice.call(menu.querySelectorAll("button"));
      var i = items.indexOf(document.activeElement);
      i = e.key === "ArrowDown" ? (i + 1) % items.length : (i - 1 + items.length) % items.length;
      items[i].focus();
    }
  }
  function menuOutside(e) {
    if (menu && !menu.contains(e.target) && !menuBtn.contains(e.target)) closeMenu(false);
  }
  function item(iconKey, label, fn, cls) {
    var b = btn("mi" + (cls ? " " + cls : ""), iconKey, label);
    b.setAttribute("role", "menuitem");
    b.tabIndex = -1;
    b.addEventListener("click", function () { var id = menuId; closeMenu(true); fn(id); });
    return b;
  }
  function openMenu() {
    if (menu) { closeMenu(true); return; }
    menu = el("div", "kmenu");
    menu.id = "kitMenu";
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", "Kit");
    if (can("reveal")) menu.appendChild(item("folder", "Show the kit's folder in Finder", function (id) {
      reveal(kitPath(id, "kit.md"), null);
    }));
    menu.appendChild(item("refresh", "Make screenshots again", function (id) { S.makeShotsAgain(id, null, null); }));
    menu.appendChild(el("div", "mdiv"));
    menu.appendChild(item(null, "Delete this kit", function (id) {
      drop();
      S.removeKit(id);
      S.setStatus("Deleted from the list. Its files are still in the project.", { icon: "info", ms: 5000 });
    }, "danger"));
    document.getElementById("kitTools").appendChild(menu);
    menuBtn.setAttribute("aria-expanded", "true");
    document.addEventListener("keydown", menuKey, true);
    document.addEventListener("mousedown", menuOutside, true);
    menu.querySelector("button").focus();
  }
  function renderTools(k) {
    var tools = document.getElementById("kitTools");
    if (!tools) return;
    closeMenu(false);
    tools.textContent = "";
    menuId = k.id;
    menuBtn = el("button", "btn ghost sm icon");
    menuBtn.type = "button";
    menuBtn.id = "kitMore";
    menuBtn.innerHTML = S.icon("more");
    menuBtn.setAttribute("aria-label", "More for this kit");
    menuBtn.setAttribute("aria-haspopup", "menu");
    menuBtn.setAttribute("aria-expanded", "false");
    menuBtn.addEventListener("click", openMenu);
    tools.appendChild(menuBtn);
  }

  S.on("open", function (k) {
    drop();
    if (k && k.state === "ready") renderTools(k);
    else closeMenu(false);
  });
})();
