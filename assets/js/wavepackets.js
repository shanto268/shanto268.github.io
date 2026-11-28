// Every visitor's cursor is a faint Gaussian wavepacket behind the page.
// Packets that overlap interfere. Positions go over Supabase Realtime broadcast (no database writes).
(function () {
  var cv = document.getElementById("wavepackets");
  if (!cv) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { cv.remove(); return; }
  var gl = cv.getContext("webgl", { premultipliedAlpha: true, antialias: false, alpha: true });
  if (!gl) { cv.remove(); return; }

  var MAX = 8, STALE = 3000, SEND_MS = 100, FRAME_MS = 1000 / 30;
  var FS = [
    "precision mediump float;",
    "uniform vec4 uP[" + MAX + "];",
    "uniform int uN;",
    "uniform float uT, uK, uAlpha;",
    "uniform vec3 uC;",
    "void main(){",
    "  vec2 psi = vec2(0.0);",
    "  for (int i = 0; i < " + MAX + "; i++) {",
    "    if (i >= uN) break;",
    "    vec2 d = gl_FragCoord.xy - uP[i].xy;",
    "    float r2 = dot(d, d);",
    "    float s = uP[i].w;",
    "    float env = uP[i].z * exp(-r2 / (2.0 * s * s));",
    "    float ph = uK * sqrt(r2) - uT;",
    "    psi += env * vec2(cos(ph), sin(ph));",
    "  }",
    "  float a = uAlpha * min(dot(psi, psi), 2.2);",
    "  gl_FragColor = vec4(uC * a, a);",
    "}",
  ].join("\n");
  var VS = "attribute vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }";

  function shader(type, src) { var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; }
  var prog = gl.createProgram();
  gl.attachShader(prog, shader(gl.VERTEX_SHADER, VS));
  gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { cv.remove(); return; }
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  var ap = gl.getAttribLocation(prog, "p");
  gl.enableVertexAttribArray(ap);
  gl.vertexAttribPointer(ap, 2, gl.FLOAT, false, 0, 0);
  var loc = {};
  ["uP", "uN", "uT", "uK", "uAlpha", "uC"].forEach(function (n) { loc[n] = gl.getUniformLocation(prog, n); });
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  var root = document.documentElement;
  var color = [0.6, 0, 0], alpha = 0.08;
  function readTheme() {
    var c = getComputedStyle(root).getPropertyValue("--global-theme-color").trim();
    var m = /^#?([0-9a-f]{6})$/i.exec(c);
    if (m) color = [0, 2, 4].map(function (i) { return parseInt(m[1].slice(i, i + 2), 16) / 255; });
    alpha = root.getAttribute("data-theme") === "dark" ? 0.1 : 0.075;
  }
  readTheme();
  new MutationObserver(readTheme).observe(root, { attributes: true, attributeFilter: ["data-theme"] });

  var me = { x: 0, y: 0, amp: 0, on: false };
  var peers = new Map();
  var wander = { amp: 0, f: [0.031, 0.023, 0.047, 0.019], ph: [0, 0, 0, 0].map(function () { return Math.random() * 6.28; }) };
  var t0 = performance.now(), raf = 0, last = 0, running = false;

  function wanderPos(t) {
    var w = wander;
    return [
      0.5 + 0.32 * Math.sin(w.f[0] * t + w.ph[0]) + 0.1 * Math.sin(w.f[2] * t * 2.3 + w.ph[2]),
      0.5 + 0.32 * Math.sin(w.f[1] * t + w.ph[1]) + 0.1 * Math.sin(w.f[3] * t * 2.1 + w.ph[3]),
    ];
  }

  function size() {
    var dpr = Math.min(window.devicePixelRatio || 1, 1);
    var w = Math.round(innerWidth * dpr), h = Math.round(innerHeight * dpr);
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    return dpr;
  }

  var buf = new Float32Array(MAX * 4);
  function frame(now) {
    raf = 0;
    if (!running) return;
    raf = requestAnimationFrame(frame);
    if (now - last < FRAME_MS) return;
    last = now;

    var dpr = size();
    var vw = innerWidth, vh = innerHeight, t = (now - t0) / 1000;
    var sigma = (vw < 600 ? 52 : 70) * dpr;
    var n = 0;
    function push(x, y, a) {
      if (a < 0.01 || n >= MAX) return;
      buf[n * 4] = x * dpr; buf[n * 4 + 1] = (vh - y) * dpr; buf[n * 4 + 2] = a; buf[n * 4 + 3] = sigma;
      n++;
    }

    if (me.on && now - lastSend > 1500) {
      lastSend = now;
      send({ id: myId, x: Math.round((me.x / vw) * 1000) / 1000, y: Math.round((me.y / vh) * 1000) / 1000 });
    }
    me.amp += ((me.on ? 1 : 0) - me.amp) * 0.15;
    push(me.x, me.y, me.amp);
    peers.forEach(function (p, id) {
      if (now - p.seen > STALE) { peers.delete(id); return; }
      p.amp += ((p.on ? 0.9 : 0) - p.amp) * 0.15;
      push(p.x * vw, p.y * vh, p.amp);
    });
    wander.amp += ((peers.size ? 0 : 0.75) - wander.amp) * 0.03;
    var wp = wanderPos(t * 6);
    push(wp[0] * vw, wp[1] * vh, wander.amp);

    gl.viewport(0, 0, cv.width, cv.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform4fv(loc.uP, buf);
    gl.uniform1i(loc.uN, n);
    gl.uniform1f(loc.uT, t * 2.4);
    gl.uniform1f(loc.uK, (2 * Math.PI) / (22 * dpr));
    gl.uniform1f(loc.uAlpha, alpha);
    gl.uniform3fv(loc.uC, color);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  function start() { if (!running) { running = true; last = 0; raf = requestAnimationFrame(frame); } }
  function stop() { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; }

  // Realtime
  var channel = null, live = false, lastSend = 0, myId = null;
  function send(payload) {
    if (!live || !channel) return;
    channel.send({ type: "broadcast", event: "pos", payload: payload });
  }

  window.addEventListener("pointermove", function (e) {
    if (e.pointerType === "touch") return;
    me.x = e.clientX; me.y = e.clientY; me.on = true;
    var now = performance.now();
    if (now - lastSend >= SEND_MS) {
      lastSend = now;
      send({ id: myId, x: Math.round((e.clientX / innerWidth) * 1000) / 1000, y: Math.round((e.clientY / innerHeight) * 1000) / 1000 });
    }
  }, { passive: true });
  root.addEventListener("pointerleave", function () { me.on = false; send({ id: myId, off: true }); });

  function onPos(msg) {
    var p = msg && msg.payload;
    if (!p || typeof p.id !== "string" || p.id.length > 64 || p.id === myId) return;
    var cur = peers.get(p.id);
    if (p.off) { if (cur) cur.on = false; return; }
    if (typeof p.x !== "number" || typeof p.y !== "number" || !(p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1)) return;
    if (!cur) {
      if (peers.size >= MAX - 2) return;
      cur = { amp: 0 };
      peers.set(p.id, cur);
    }
    cur.x = p.x; cur.y = p.y; cur.on = true; cur.seen = performance.now();
  }

  if (window.SASLive) {
    myId = window.SASLive.clientId();
    window.SASLive.client().then(function (sb) {
      if (!sb) return;
      var fails = 0;
      channel = sb.channel("wavepackets", { config: { broadcast: { self: false, ack: false }, presence: { key: myId } } });
      channel.on("broadcast", { event: "pos" }, onPos);
      channel.on("presence", { event: "leave" }, function (e) { peers.delete(e.key); });
      channel.subscribe(function (status) {
        if (status === "SUBSCRIBED") {
          live = true;
          channel.track({ at: Date.now() });
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          live = false;
          if (++fails >= 2) { sb.removeChannel(channel); channel = null; }
        } else if (status === "CLOSED") {
          live = false;
        }
      });
    });
  }

  document.addEventListener("visibilitychange", function () {
    if (document.hidden) { stop(); me.on = false; send({ id: myId, off: true }); }
    else start();
  });
  if (!document.hidden) start();
})();
