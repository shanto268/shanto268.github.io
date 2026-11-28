// One qubit shared by every visitor. State lives in Supabase (public.qubit_state) and changes
// only through the apply_gate() RPC. Without Supabase it runs locally for this visitor.
(function () {
  var box = document.getElementById("shared-qubit");
  if (!box) return;
  var cv = box.querySelector(".sq-sphere");
  var ctx = cv.getContext("2d");
  var elCount = box.querySelector(".sq-count");
  var how = box.querySelector(".sq-how");
  var notes = box.querySelector(".sq-notes");
  var offlineNote = box.querySelector(".sq-offline");
  var buttons = box.querySelectorAll("[data-gate]");
  var root = document.documentElement;

  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var DUR = reduced ? 0 : 650, ARC = 14, TRAIL_MAX = ARC * 10, LOCAL_KEY = "sas-qubit-local";
  var r2 = Math.SQRT1_2;
  var AXES = {
    X: [[1, 0, 0], Math.PI], Y: [[0, 1, 0], Math.PI], Z: [[0, 0, 1], Math.PI],
    H: [[r2, 0, r2], Math.PI], S: [[0, 0, 1], Math.PI / 2], T: [[0, 0, 1], Math.PI / 4],
  };
  // 2x2 unitaries on (a, b) as [re, im] pairs, matching apply_gate() in SQL.
  var c = Math.SQRT1_2;
  var U = {
    X: [[[0, 0], [1, 0]], [[1, 0], [0, 0]]],
    Y: [[[0, 0], [0, -1]], [[0, 1], [0, 0]]],
    Z: [[[1, 0], [0, 0]], [[0, 0], [-1, 0]]],
    H: [[[c, 0], [c, 0]], [[c, 0], [-c, 0]]],
    S: [[[1, 0], [0, 0]], [[0, 0], [0, 1]]],
    T: [[[1, 0], [0, 0]], [[0, 0], [c, c]]],
  };

  var mode = "local"; // or "shared"
  var sb = null;
  var st = { a: [1, 0], b: [0, 0], rotations: 0, visitors: 0, seq: 0 };
  var shown = bloch(st);
  var anim = null, trail = [], note = null, view = { yaw: -0.5, pitch: 0.32 };
  var raf = 0, busy = false;

  // ---------- math ----------
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function rotate(v, k, t) {
    var co = Math.cos(t), si = Math.sin(t), kv = cross(k, v), kd = dot(k, v) * (1 - co);
    return [0, 1, 2].map(function (i) { return v[i] * co + kv[i] * si + k[i] * kd; });
  }
  function bloch(s) {
    var ar = s.a[0], ai = s.a[1], br = s.b[0], bi = s.b[1];
    return [2 * (ar * br + ai * bi), 2 * (ar * bi - ai * br), ar * ar + ai * ai - br * br - bi * bi];
  }
  function cmul(x, y) { return [x[0] * y[0] - x[1] * y[1], x[0] * y[1] + x[1] * y[0]]; }
  function cadd(x, y) { return [x[0] + y[0], x[1] + y[1]]; }
  function applyLocal(s, g) {
    if (g === "M") {
      var p1 = s.b[0] * s.b[0] + s.b[1] * s.b[1];
      var out = Math.random() < p1 ? 1 : 0;
      return { a: out ? [0, 0] : [1, 0], b: out ? [1, 0] : [0, 0], rotations: s.rotations, visitors: 1, seq: s.seq + 1, last_gate: "M", last_outcome: out };
    }
    var m = U[g];
    var a = cadd(cmul(m[0][0], s.a), cmul(m[0][1], s.b));
    var b = cadd(cmul(m[1][0], s.a), cmul(m[1][1], s.b));
    var n = Math.hypot(a[0], a[1], b[0], b[1]) || 1;
    return { a: [a[0] / n, a[1] / n], b: [b[0] / n, b[1] / n], rotations: s.rotations + 1, visitors: 1, seq: s.seq + 1, last_gate: g };
  }
  function fromRow(r) {
    return { a: [r.a_re, r.a_im], b: [r.b_re, r.b_im], rotations: r.rotations, visitors: r.visitors, seq: r.seq, last_gate: r.last_gate, last_outcome: r.last_outcome };
  }
  function arcPoints(from, axis, angle) {
    var pts = [];
    for (var i = 1; i <= ARC; i++) pts.push(rotate(from, axis, (angle * i) / ARC));
    return pts;
  }
  function shortest(from, to) {
    var ax = cross(from, to), n = Math.hypot(ax[0], ax[1], ax[2]);
    var ang = Math.acos(Math.max(-1, Math.min(1, dot(from, to))));
    if (n < 1e-6) return ang < 1e-3 ? null : { axis: [1, 0, 0], angle: ang };
    return { axis: ax.map(function (x) { return x / n; }), angle: ang };
  }

  // ---------- state changes ----------
  function moveTo(next, gate) {
    var from = anim ? current(performance.now()) : shown;
    var to = bloch(next);
    var path = null;
    if (gate && AXES[gate] && next.seq === st.seq + 1) {
      path = { axis: AXES[gate][0], angle: AXES[gate][1] };
      // Only trust the gate's own rotation if it lands where the server says.
      var land = rotate(from, path.axis, path.angle);
      if (Math.hypot(land[0] - to[0], land[1] - to[1], land[2] - to[2]) > 0.05) path = shortest(from, to);
    } else {
      path = shortest(from, to);
    }
    st = next;
    if (path) {
      trail = trail.concat(arcPoints(from, path.axis, path.angle)).slice(-TRAIL_MAX);
      anim = { from: from, axis: path.axis, angle: path.angle, to: to, t0: performance.now() };
    } else {
      anim = null;
      shown = to;
    }
    if (next.last_gate === "M" && next.last_outcome !== null && next.last_outcome !== undefined && gate === "M") {
      note = { text: "Measured " + next.last_outcome + ", so everyone now has |" + next.last_outcome + "⟩", until: performance.now() + 4500 };
      setTimeout(renderText, 4600);
    }
    renderText();
    kick();
  }

  function saveLocal() {
    try { localStorage.setItem(LOCAL_KEY, JSON.stringify(st)); } catch (e) {}
  }

  function apply(g) {
    if (busy) return;
    busy = true;
    setTimeout(function () { busy = false; }, 300);
    if (mode === "local") {
      moveTo(applyLocal(st, g), g);
      saveLocal();
      return;
    }
    sb.rpc("apply_gate", { gate: g, client_id: window.SASLive.clientId() }).then(function (res) {
      if (res.error || !res.data) { goLocal(); moveTo(applyLocal(st, g), g); saveLocal(); return; }
      var row = Array.isArray(res.data) ? res.data[0] : res.data;
      if (row && row.seq > st.seq) moveTo(fromRow(row), row.seq === st.seq + 1 ? row.last_gate : null);
    });
  }

  var wentLocal = false;
  function goLocal() {
    if (wentLocal) return;
    wentLocal = true;
    mode = "local";
    if (sb) { try { sb.removeAllChannels(); } catch (e) {} }
    sb = null;
    offlineNote.hidden = !window.SASLive || !window.SASLive.configured;
    try {
      var saved = JSON.parse(localStorage.getItem(LOCAL_KEY) || "null");
      if (saved && saved.a && saved.b) { saved.seq = st.seq; moveTo(saved, null); }
    } catch (e) {}
    renderText();
  }

  // ---------- text ----------
  function plural(n, one, many) { return n.toLocaleString() + " " + (n === 1 ? one : many); }
  function renderText() {
    var now = performance.now();
    if (note && now < note.until) { elCount.textContent = note.text; return; }
    note = null;
    var n = st.rotations || 0;
    if (mode === "local") {
      elCount.textContent = n ? "Rotated " + plural(n, "time", "times") + " by you" : "Apply a gate to rotate it";
    } else {
      elCount.textContent = n ? "Rotated " + plural(n, "time", "times") + " by " + plural(st.visitors || 1, "person", "people") : "No one has rotated it yet";
    }
  }

  // ---------- drawing ----------
  function css(name) { return getComputedStyle(root).getPropertyValue(name).trim(); }
  function rgb(col) {
    var m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(col);
    if (!m) return [128, 128, 128];
    var h = m[1].length === 3 ? m[1].split("").map(function (x) { return x + x; }).join("") : m[1];
    return [0, 2, 4].map(function (i) { return parseInt(h.slice(i, i + 2), 16); });
  }
  function current(now) {
    if (!anim) return shown;
    var p = DUR ? Math.min(1, (now - anim.t0) / DUR) : 1;
    var e = 1 - Math.pow(1 - p, 3);
    var v = rotate(anim.from, anim.axis, anim.angle * e);
    if (p >= 1) { shown = anim.to; anim = null; return shown; }
    return v;
  }
  function project(p, R, cx, cy) {
    var ca = Math.cos(view.yaw), sa = Math.sin(view.yaw);
    var x1 = p[0] * ca - p[1] * sa, y1 = p[0] * sa + p[1] * ca;
    var cb = Math.cos(view.pitch), sb2 = Math.sin(view.pitch);
    return [cx + R * y1, cy - R * (p[2] * cb - x1 * sb2), x1 * cb + p[2] * sb2];
  }
  function curve(points, R, cx, cy, front, back, lw) {
    var pr = points.map(function (p) { return project(p, R, cx, cy); });
    for (var pass = 0; pass < 2; pass++) {
      ctx.beginPath();
      var pen = false;
      for (var i = 0; i < pr.length; i++) {
        if ((pass === 1) === (pr[i][2] >= 0)) {
          if (!pen) { ctx.moveTo(pr[i][0], pr[i][1]); pen = true; } else ctx.lineTo(pr[i][0], pr[i][1]);
        } else pen = false;
      }
      ctx.setLineDash(pass === 0 ? [3 * lw, 4 * lw] : []);
      ctx.strokeStyle = pass === 0 ? back : front;
      ctx.lineWidth = lw;
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }
  function ring(f) { var a = []; for (var i = 0; i <= 120; i++) a.push(f((i / 120) * 2 * Math.PI)); return a; }

  function draw(now) {
    var rect = cv.getBoundingClientRect();
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = Math.max(1, Math.round(rect.width * dpr)), h = Math.max(1, Math.round(rect.height * dpr));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    var ink = css("--global-text-color"), soft = css("--global-text-color-light");
    var acc = css("--global-theme-color"), bg = css("--global-bg-color");
    var dark = root.getAttribute("data-theme") === "dark";
    var faint = dark ? "rgba(255,255,255,0.16)" : "rgba(0,0,0,0.13)";
    var A = rgb(acc).join(",");
    ctx.clearRect(0, 0, w, h);
    var cx = w / 2, cy = h / 2, R = w * 0.37, lw = dpr;

    ctx.beginPath(); ctx.arc(cx, cy, R, 0, 2 * Math.PI);
    ctx.strokeStyle = soft; ctx.lineWidth = lw; ctx.stroke();
    curve(ring(function (t) { return [Math.cos(t), Math.sin(t), 0]; }), R, cx, cy, soft, faint, lw);
    curve(ring(function (t) { return [Math.cos(t), 0, Math.sin(t)]; }), R, cx, cy, faint, faint, lw);
    curve(ring(function (t) { return [0, Math.cos(t), Math.sin(t)]; }), R, cx, cy, faint, faint, lw);
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]].forEach(function (ax) {
      var pts = [];
      for (var i = -20; i <= 20; i++) pts.push(ax.map(function (x) { return (x * i) / 20; }));
      curve(pts, R, cx, cy, soft, faint, lw);
    });

    ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = ink;
    function label(p, s, italic) {
      var q = project(p, R, cx, cy);
      ctx.font = (italic ? "italic " : "") + Math.round(13 * dpr) + 'px Roboto, "Helvetica Neue", Arial, sans-serif';
      ctx.globalAlpha = q[2] < -0.2 ? 0.5 : 1;
      ctx.fillText(s, q[0], q[1]);
      ctx.globalAlpha = 1;
    }
    label([0, 0, 1.22], "|0⟩"); label([0, 0, -1.22], "|1⟩");
    label([1.28, 0, 0], "x", true); label([0, 1.22, 0], "y", true);

    var v = current(now);
    var inflight = anim ? ARC : 0, partial = [];
    if (anim) {
      var p = DUR ? Math.min(1, (now - anim.t0) / DUR) : 1;
      partial = arcPoints(anim.from, anim.axis, anim.angle).slice(0, Math.floor((1 - Math.pow(1 - p, 3)) * ARC));
    }
    var tr = trail.slice(0, Math.max(0, trail.length - inflight)).concat(partial);
    for (var i = 0; i < tr.length; i++) {
      var q = project(tr[i], R, cx, cy);
      ctx.fillStyle = "rgba(" + A + "," + (0.12 + 0.55 * ((i + 1) / tr.length)) * (q[2] < 0 ? 0.45 : 1) + ")";
      ctx.beginPath(); ctx.arc(q[0], q[1], 1.6 * dpr, 0, 2 * Math.PI); ctx.fill();
    }

    var o = project([0, 0, 0], R, cx, cy), tip = project(v, R, cx, cy), foot = project([v[0], v[1], 0], R, cx, cy);
    ctx.setLineDash([2 * dpr, 3 * dpr]);
    ctx.strokeStyle = "rgba(" + A + ",0.45)"; ctx.lineWidth = lw;
    ctx.beginPath(); ctx.moveTo(tip[0], tip[1]); ctx.lineTo(foot[0], foot[1]); ctx.lineTo(o[0], o[1]); ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = acc; ctx.lineWidth = 2.4 * dpr; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(o[0], o[1]); ctx.lineTo(tip[0], tip[1]); ctx.stroke();
    ctx.beginPath(); ctx.arc(tip[0], tip[1], 4.5 * dpr, 0, 2 * Math.PI);
    if (tip[2] >= 0) { ctx.fillStyle = acc; ctx.fill(); }
    else { ctx.fillStyle = bg; ctx.fill(); ctx.lineWidth = 1.8 * dpr; ctx.stroke(); }
    return !!anim;
  }

  function loop(now) {
    raf = 0;
    if (draw(now)) raf = requestAnimationFrame(loop);
  }
  function kick() { if (!raf) raf = requestAnimationFrame(loop); }

  // ---------- events ----------
  Array.prototype.forEach.call(buttons, function (b) {
    b.addEventListener("click", function () { apply(b.getAttribute("data-gate")); });
  });
  how.addEventListener("click", function () {
    var open = how.getAttribute("aria-expanded") !== "true";
    how.setAttribute("aria-expanded", open ? "true" : "false");
    notes.hidden = !open;
  });
  var drag = null;
  cv.addEventListener("pointerdown", function (e) { drag = { x: e.clientX, y: e.clientY }; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener("pointermove", function (e) {
    if (!drag) return;
    view.yaw += (e.clientX - drag.x) * 0.01;
    view.pitch = Math.max(-1.3, Math.min(1.3, view.pitch + (e.clientY - drag.y) * 0.01));
    drag = { x: e.clientX, y: e.clientY };
    kick();
  });
  cv.addEventListener("pointerup", function () { drag = null; });
  cv.addEventListener("pointercancel", function () { drag = null; });
  cv.addEventListener("keydown", function (e) {
    var d = { ArrowLeft: [-0.15, 0], ArrowRight: [0.15, 0], ArrowUp: [0, -0.15], ArrowDown: [0, 0.15] }[e.key];
    if (!d) return;
    e.preventDefault();
    view.yaw += d[0];
    view.pitch = Math.max(-1.3, Math.min(1.3, view.pitch + d[1]));
    kick();
  });
  new MutationObserver(kick).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
  if (window.ResizeObserver) new ResizeObserver(kick).observe(cv);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(kick);

  // ---------- start ----------
  if (!window.SASLive || !window.SASLive.configured) {
    wentLocal = true;
    try {
      var saved = JSON.parse(localStorage.getItem(LOCAL_KEY) || "null");
      if (saved && saved.a && saved.b) { st = saved; shown = bloch(st); }
    } catch (e) {}
  }
  renderText();
  kick();

  if (!window.SASLive || !window.SASLive.configured) return;
  window.SASLive.client().then(function (client) {
    if (!client) { goLocal(); return; }
    client.from("qubit_state").select("*").eq("id", 1).maybeSingle().then(function (res) {
      if (res.error || !res.data) { sb = client; goLocal(); return; }
      sb = client;
      mode = "shared";
      offlineNote.hidden = true;
      var row = fromRow(res.data);
      st = { a: st.a, b: st.b, rotations: 0, visitors: 0, seq: row.seq - 1 };
      moveTo(row, null);
      var fails = 0;
      var ch = client.channel("qubit-state");
      ch
        .on("postgres_changes", { event: "UPDATE", schema: "public", table: "qubit_state", filter: "id=eq.1" }, function (msg) {
          var r = msg.new;
          if (r && r.seq > st.seq) moveTo(fromRow(r), r.seq === st.seq + 1 ? r.last_gate : null);
        })
        .subscribe(function (status) {
          if ((status === "CHANNEL_ERROR" || status === "TIMED_OUT") && ++fails >= 2) {
            try { client.removeChannel(ch); } catch (e) {}
          }
        });
    });
  });
})();
