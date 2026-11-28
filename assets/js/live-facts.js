(() => {
  const root = document.getElementById("live-facts");
  if (!root) return;

  const t0 = performance.now();
  const seconds = () => (performance.now() - t0) / 1000;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const fmt = new Intl.NumberFormat("en-US");
  const fmtBig = new Intl.NumberFormat("en-US", { notation: "compact", compactDisplay: "long", maximumSignificantDigits: 3 });

  // Sea-level muon flux through a horizontal surface (PDG): ~1 per cm² per minute
  const MUON_FLUX = 1 / 60;
  const BODY_AREA = 1000;
  // Vertical minimum-ionizing muon through 0.5 mm Si: 1.664 MeV cm²/g × 2.329 g/cm³ × 0.05 cm
  const HIT_EV = 1.664 * 2.329 * 0.05 * 1e6;
  const PAIR_EV = 2 * 0.18e-3;
  const PAIRS_PER_HIT = HIT_EV / PAIR_EV;
  // QCap median time per layout, x86 cluster node, 2 threads (SQuADDS ML docs)
  const QCAP_S = 0.845;
  // Backward speed of a stop-and-go jam, roughly 20 km/h (Sugiyama et al. 2008)
  const JAM_MPS = 20 / 3.6;

  // Tiny MLP (tanh hidden, linear out) trained online with Adam on mean squared error
  class MLP {
    constructor(nin, nh, nout, lr) {
      Object.assign(this, { nin, nh, nout, lr, t: 0 });
      const size = nh * nin + nh + nout * nh + nout;
      this.p = new Float64Array(size);
      this.g = new Float64Array(size);
      this.m = new Float64Array(size);
      this.v = new Float64Array(size);
      this.h = new Float64Array(nh);
      this.y = new Float64Array(nout);
      const a = Math.sqrt(6 / (nin + nh));
      const b = Math.sqrt(6 / (nh + nout)) * 0.5;
      for (let i = 0; i < nh * nin; i++) this.p[i] = (Math.random() * 2 - 1) * a;
      const o = nh * nin + nh;
      for (let i = 0; i < nout * nh; i++) this.p[o + i] = (Math.random() * 2 - 1) * b;
    }
    forward(x) {
      const { nin, nh, nout, p, h, y } = this;
      const b1 = nh * nin, w2 = b1 + nh, b2 = w2 + nout * nh;
      for (let j = 0; j < nh; j++) {
        let s = p[b1 + j];
        for (let i = 0; i < nin; i++) s += p[j * nin + i] * x[i];
        h[j] = Math.tanh(s);
      }
      for (let k = 0; k < nout; k++) {
        let s = p[b2 + k];
        for (let j = 0; j < nh; j++) s += p[w2 + k * nh + j] * h[j];
        y[k] = s;
      }
      return y;
    }
    train(xs, ys) {
      const { nin, nh, nout, p, g, h, y } = this;
      const b1 = nh * nin, w2 = b1 + nh, b2 = w2 + nout * nh;
      const dy = new Float64Array(nout);
      g.fill(0);
      for (let n = 0; n < xs.length; n++) {
        const x = xs[n];
        this.forward(x);
        for (let k = 0; k < nout; k++) {
          dy[k] = 2 * (y[k] - ys[n][k]);
          g[b2 + k] += dy[k];
          for (let j = 0; j < nh; j++) g[w2 + k * nh + j] += dy[k] * h[j];
        }
        for (let j = 0; j < nh; j++) {
          let s = 0;
          for (let k = 0; k < nout; k++) s += dy[k] * p[w2 + k * nh + j];
          const dz = s * (1 - h[j] * h[j]);
          g[b1 + j] += dz;
          for (let i = 0; i < nin; i++) g[j * nin + i] += dz * x[i];
        }
      }
      this.t += 1;
      const c1 = 1 - Math.pow(0.9, this.t), c2 = 1 - Math.pow(0.999, this.t);
      for (let i = 0; i < p.length; i++) {
        const gi = g[i] / xs.length;
        this.m[i] = 0.9 * this.m[i] + 0.1 * gi;
        this.v[i] = 0.999 * this.v[i] + 0.001 * gi * gi;
        p[i] -= (this.lr * this.m[i]) / c1 / (Math.sqrt(this.v[i] / c2) + 1e-8);
      }
    }
  }

  // Learns cursor motion online: last 8 steps (33 ms apart) in, displacement 8 steps (~0.26 s) ahead out
  function cursorModel() {
    const DT = 33, HIST = 8, H = 8, SIN = 25, SOUT = 150, BUF = 1500;
    const net = new MLP(HIST * 2, 24, 2, 0.004);
    const state = { err: null, errLine: null, n: 0 };
    const pending = new Map();
    const buf = [];
    let ptr = null, lastMove = 0, samples = [], base = 0, timer = 0, count = 0;

    const clip = (v) => Math.max(-4, Math.min(4, v));
    function features(i) {
      const f = new Float64Array(HIST * 2);
      for (let k = 0; k < HIST; k++) {
        const a = samples[i - k], b = samples[i - k - 1];
        f[2 * k] = clip((a.x - b.x) / SIN);
        f[2 * k + 1] = clip((a.y - b.y) / SIN);
      }
      return f;
    }

    function addSample(pt) {
      samples.push({ x: pt.x, y: pt.y });
      if (samples.length > 400) {
        samples.shift();
        base++;
      }
      const i = samples.length - 1, gi = base + i;
      if (i >= HIST + H) {
        const j = i - H;
        const tx = (samples[i].x - samples[j].x) / SOUT, ty = (samples[i].y - samples[j].y) / SOUT;
        if (Math.hypot(tx, ty) * SOUT > 2 || Math.random() < 0.08) {
          buf.push([features(j), [tx, ty]]);
          if (buf.length > BUF) buf.shift();
        }
      }
      // Score the guess made 8 steps ago against where the cursor really is now
      const due = pending.get(gi);
      if (due) {
        pending.delete(gi);
        const back = samples[i - H];
        if (back && Math.hypot(pt.x - back.x, pt.y - back.y) > 6) {
          const e1 = Math.hypot(due.px - pt.x, due.py - pt.y);
          const e2 = Math.hypot(due.lx - pt.x, due.ly - pt.y);
          state.err = state.err === null ? e1 : state.err + 0.03 * (e1 - state.err);
          state.errLine = state.errLine === null ? e2 : state.errLine + 0.03 * (e2 - state.errLine);
          state.n++;
        }
      }
      if (i >= HIST + 1) {
        const y = net.forward(features(i));
        const s = samples[i], s2 = samples[i - 2];
        pending.set(gi + H, {
          px: s.x + y[0] * SOUT,
          py: s.y + y[1] * SOUT,
          lx: s.x + ((s.x - s2.x) / 2) * H,
          ly: s.y + ((s.y - s2.y) / 2) * H,
        });
        if (pending.size > 60) pending.delete(pending.keys().next().value);
      }
    }

    function train() {
      if (buf.length < 48) return;
      for (let r = 0; r < 4; r++) {
        const xs = [], ys = [];
        for (let b = 0; b < 16; b++) {
          const recent = Math.random() < 0.5;
          const idx = recent ? buf.length - 1 - Math.floor(Math.random() * Math.min(200, buf.length)) : Math.floor(Math.random() * buf.length);
          xs.push(buf[idx][0]);
          ys.push(buf[idx][1]);
        }
        net.train(xs, ys);
      }
    }

    function sample() {
      if (document.hidden || !ptr || performance.now() - lastMove > 400) {
        clearInterval(timer);
        timer = 0;
        samples = [];
        base = 0;
        pending.clear();
        return;
      }
      addSample(ptr);
      if (++count % 2 === 0) train();
    }

    window.addEventListener(
      "pointermove",
      (e) => {
        if (e.pointerType === "touch") return;
        ptr = { x: e.clientX, y: e.clientY };
        lastMove = performance.now();
        if (!timer) timer = setInterval(sample, DT);
      },
      { passive: true }
    );
    return state;
  }

  const finePointer = window.matchMedia("(any-pointer: fine)").matches;
  const cursor = finePointer ? cursorModel() : null;

  const link = (href, text) => `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;
  const num = (v) => `<span class="live-facts-num">${v}</span>`;

  async function getJSON(url, cacheMinutes = 0) {
    const key = "live-facts:" + url;
    if (cacheMinutes) {
      try {
        const hit = JSON.parse(sessionStorage.getItem(key));
        if (hit && Date.now() - hit.t < cacheMinutes * 60000) return hit.d;
      } catch (e) {}
    }
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 8000);
    try {
      const res = await fetch(url, { signal: ctl.signal });
      if (!res.ok) throw new Error(res.status);
      const data = await res.json();
      if (cacheMinutes) {
        try {
          sessionStorage.setItem(key, JSON.stringify({ t: Date.now(), d: data }));
        } catch (e) {}
      }
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  const facts = [
    {
      id: "muons-you",
      tick: () => fmt.format(Math.floor(MUON_FLUX * BODY_AREA * seconds())),
      text: (v) => `About ${num(v)} cosmic-ray muons have passed through you since you opened this page.`,
      notes: () => `
        <p>Near sea level, about 1&nbsp;muon crosses each cm² of flat ground per minute. I take you as 1,000&nbsp;cm² seen from above, so about 17&nbsp;muons a second. The real rate climbs with altitude and drifts a few percent with air pressure and the Sun. No public neutron monitor feed allows browser requests, so this uses the textbook flux, not a live one.</p>
        <p class="live-facts-eq">N = 1 cm⁻² min⁻¹ × 1,000&nbsp;cm² × time on this page</p>
        <p>I built muon telescopes as an undergrad. The same radiation breaks Cooper pairs in qubits.</p>
        <p class="live-facts-src">Source: ${link("https://pdg.lbl.gov/2022/reviews/rpp2022-rev-cosmic-rays.pdf", "PDG review of cosmic rays")}</p>`,
    },
    {
      id: "muons-chip",
      tick: () => fmtBig.format(MUON_FLUX * seconds() * PAIRS_PER_HIT),
      text: (v) => `Since you opened this page, muons have deposited enough energy, on average, in a 1&nbsp;cm² qubit chip to break ${num(v)} Cooper pairs.`,
      notes: () => `
        <p>About 1&nbsp;muon crosses a 1&nbsp;cm² chip per minute. Going straight through 0.5&nbsp;mm of silicon, it leaves about 0.19&nbsp;MeV. Breaking a Cooper pair in aluminum takes 2Δ&nbsp;≈&nbsp;0.36&nbsp;meV, so each hit carries enough energy for about 540&nbsp;million pairs. Only part of that energy reaches the aluminum as phonons strong enough to break pairs, so this is an upper bound. It is also an average, since real hits arrive at random.</p>
        <p class="live-facts-eq">pairs = (time / 1 min) × (1.664 MeV cm²/g × 2.329 g/cm³ × 0.05 cm) / 0.36&nbsp;meV</p>
        <p>The quasiparticles from these hits cause correlated errors across a chip. They are what my PhD is about.</p>
        <p class="live-facts-src">Source: ${link("https://pdg.lbl.gov/2024/AtomicNuclearProperties/HTML/silicon_Si.html", "PDG silicon properties")}</p>`,
    },
    {
      id: "kp",
      sample: { kp: 4.33, level: 4 },
      load: async () => {
        const rows = await getJSON("https://services.swpc.noaa.gov/json/planetary_k_index_1m.json");
        const last = rows[rows.length - 1];
        const kp = Number(last.estimated_kp);
        const time = new Date(last.time_tag + "Z");
        if (!Number.isFinite(kp) || !(Date.now() - time < 6 * 3600000)) throw new Error("stale");
        return { kp, level: Number(last.kp_index), time };
      },
      text: ({ kp, level }) => {
        const v = num(`Kp ${Number(kp.toFixed(1))}`);
        if (level >= 5) return `A G${Math.min(level - 4, 5)} geomagnetic storm is underway right now (${v}).`;
        if (level === 4) return `Earth's magnetic field is unsettled right now (${v}).`;
        return `Earth's magnetic field is quiet right now (${v}).`;
      },
      notes: ({ time }) => `
        <p>Kp runs from 0 to 9 and tracks how hard the solar wind is shaking Earth's magnetic field. This is NOAA's one-minute estimate, last updated ${time.toISOString().slice(11, 16)} UTC.</p>
        <p class="live-facts-eq">quiet below 4, unsettled at 4, storm from 5 (G1) to 9 (G5)</p>
        <p>The same solar activity that drives storms also changes how many cosmic rays reach the ground, and with them the muons in the facts here.</p>
        <p class="live-facts-src">Source: ${link("https://www.swpc.noaa.gov/products/planetary-k-index", "NOAA Space Weather Prediction Center")}</p>`,
    },
    {
      id: "downloads",
      sample: { total: 999999 },
      load: async () => {
        const q = "?author=SQuADDS&expand[]=downloadsAllTime";
        const [datasets, models] = await Promise.all([
          getJSON("https://huggingface.co/api/datasets" + q, 10),
          getJSON("https://huggingface.co/api/models" + q, 10),
        ]);
        const total = [...datasets, ...models].reduce((s, r) => s + (Number(r.downloadsAllTime) || 0), 0);
        if (!total) throw new Error("bad");
        return { total };
      },
      text: ({ total }) => `SQuADDS data and models, QCap included, have been downloaded ${num(fmt.format(total))} times on Hugging Face <span aria-hidden="true">🤗</span>`,
      notes: () => `
        <p>Sum of all-time downloads over every dataset and model in the SQuADDS org, from the public Hugging Face API. Hugging Face counts file requests, so this counts pulls, not people.</p>
        <p>QCap is our physics-corrected graph neural network for capacitance. With the data out in the open, anyone can retrain it or build their own.</p>
        <p class="live-facts-src">Source: ${link("https://huggingface.co/SQuADDS", "SQuADDS on Hugging Face")}</p>`,
    },
    {
      id: "qcap",
      tick: () => fmt.format(Math.floor(seconds() / QCAP_S)),
      text: (v) => `Since you opened this page, QCap could have predicted the capacitance matrices of ${num(v)} chip layouts.`,
      notes: () => `
        <p>QCap takes a median of 0.845&nbsp;s per layout on an x86 cluster node with 2&nbsp;threads. This counts one model on that machine, running layouts back to back. The same matrix from Ansys Q3D takes minutes to hours.</p>
        <p class="live-facts-eq">N = time on this page / 0.845&nbsp;s</p>
        <p>I built QCap so you can get a layout's full capacitance matrix in seconds, straight from its GDS file, instead of waiting on a simulation.</p>
        <p class="live-facts-src">Source: ${link("https://lfl-lab.github.io/SQuADDS/source/ml_models.html", "SQuADDS ML models docs")}</p>`,
    },
    {
      id: "cursor",
      skip: !cursor,
      build: (f) => {
        f.el.classList.add("has-alt");
        f.el.innerHTML = `<span class="live-facts-alt is-on">A tiny neural network is learning how you move your mouse. Give it a few seconds of moving around.</span><span class="live-facts-alt">A tiny neural network has been learning how you move your mouse. It now guesses where you'll point next, off by about ${num("00&nbsp;px")} on average.</span>`;
        f.note.innerHTML = `
        <p>Every 33&nbsp;ms it reads your last 8 cursor steps (16 numbers) and guesses where the cursor will be about a quarter second later. The network is 16&nbsp;→&nbsp;24&nbsp;→&nbsp;2 with tanh, written by hand and trained in your browser with Adam on small batches of your recent moves.</p>
        <p class="live-facts-eq">error = rolling mean of |guess − where you went|, while you move</p>
        <p class="live-facts-line">Once it has enough data, it gets compared here with a straight-line guess from your current speed.</p>
        <p>I build neural networks for physics, like QCap. This one is a toy, but it is judged the same way, against what really happened.</p>
        <p class="live-facts-src">Nothing leaves your browser. Code: ${link("/assets/js/live-facts.js", "live-facts.js")}</p>`;
      },
      refresh: (f) => {
        const on = cursor.n >= 150;
        const [learning, done] = f.el.querySelectorAll(".live-facts-alt");
        learning.classList.toggle("is-on", !on);
        done.classList.toggle("is-on", on);
        if (!on) return;
        done.querySelector(".live-facts-num").innerHTML = `${Math.round(cursor.err)}&nbsp;px`;
        f.note.querySelector(".live-facts-line").textContent = `A straight-line guess from your current speed is off by about ${Math.round(cursor.errLine)} px right now.`;
      },
    },
    {
      id: "jam",
      tick: () => {
        const m = JAM_MPS * seconds();
        return m < 1000 ? `${fmt.format(Math.floor(m))}&nbsp;m` : `${(m / 1000).toFixed(2)}&nbsp;km`;
      },
      html: true,
      text: (v) => `Since you opened this page, a phantom traffic jam would have drifted ${num(v)} backward along a highway.`,
      notes: () => `
        <p>A phantom jam shows up with no crash or bottleneck, just drivers braking a little harder than the car ahead. The cars keep moving forward, but the jam itself moves backward, at roughly 20&nbsp;km/h on real highways. Sugiyama and colleagues made one appear on a circular test track and saw it move at that same speed.</p>
        <p class="live-facts-eq">d = 20 km/h × time on this page</p>
        <p>As an undergrad I calibrated driver models against real traffic data at Vanderbilt and simulated self-driving cars in traffic at Texas Tech.</p>
        <p class="live-facts-src">Source: ${link("https://doi.org/10.1088/1367-2630/10/3/033001", "Sugiyama et al., New J. Phys. (2008)")}</p>`,
    },
  ];

  const stage = root.querySelector(".live-facts-stage");
  const notesBox = root.querySelector(".live-facts-notes");
  const howBtn = root.querySelector(".live-facts-how");
  const countEl = root.querySelector(".live-facts-count");
  const navEl = root.querySelector(".live-facts-nav");
  const srEl = root.querySelector(".live-facts-sr");
  let current = facts[0].id;

  for (const f of facts.filter((f) => f.skip)) facts.splice(facts.indexOf(f), 1);

  for (const f of facts) {
    f.el = document.createElement("p");
    f.el.className = "live-facts-text";
    f.note = document.createElement("div");
    f.note.className = "live-facts-note";
    stage.appendChild(f.el);
    notesBox.appendChild(f.note);
    if (f.build) {
      f.ready = true;
      f.build(f);
    } else if (f.tick) {
      f.ready = true;
      f.el.innerHTML = f.text(f.tick());
      f.note.innerHTML = f.notes();
    } else {
      // Placeholder reserves height until the data arrives
      f.el.innerHTML = f.text(f.sample);
    }
  }

  const ready = () => facts.filter((f) => f.ready);

  function refresh(f) {
    if (f.refresh) f.refresh(f);
    else if (f.tick) f.el.querySelector(".live-facts-num")[f.html ? "innerHTML" : "textContent"] = f.tick();
  }

  function render(announce) {
    const list = ready();
    const i = list.findIndex((f) => f.id === current);
    for (const f of facts) {
      const on = f.id === current;
      f.el.classList.toggle("is-active", on);
      f.note.classList.toggle("is-active", on);
    }
    countEl.textContent = `${i + 1} / ${list.length}`;
    navEl.hidden = list.length < 2;
    const active = facts.find((f) => f.id === current);
    refresh(active);
    if (announce) {
      const copy = active.el.cloneNode(true);
      copy.querySelectorAll("[aria-hidden], .live-facts-alt:not(.is-on)").forEach((n) => n.remove());
      srEl.textContent = copy.textContent.trim();
    }
  }

  function step(dir) {
    const list = ready();
    const i = list.findIndex((f) => f.id === current);
    current = list[(i + dir + list.length) % list.length].id;
    render(true);
  }

  root.querySelectorAll(".live-facts-btn").forEach((b) => b.addEventListener("click", () => step(Number(b.dataset.step))));
  root.addEventListener("keydown", (e) => {
    if (e.target.closest("a")) return;
    if (e.key === "ArrowRight") step(1);
    else if (e.key === "ArrowLeft") step(-1);
  });
  howBtn.addEventListener("click", () => {
    const open = howBtn.getAttribute("aria-expanded") !== "true";
    howBtn.setAttribute("aria-expanded", String(open));
    notesBox.hidden = !open;
  });

  for (const f of facts) {
    if (!f.load) continue;
    f.load()
      .then((data) => {
        f.el.innerHTML = f.text(data);
        f.note.innerHTML = f.notes(data);
        f.ready = true;
        render(false);
      })
      .catch(() => {
        f.el.remove();
        f.note.remove();
      });
  }

  let timer;
  function startTicking() {
    clearInterval(timer);
    timer = setInterval(() => {
      if (document.hidden) return;
      // Refresh every fact, so a hidden one never changes the box height when it comes into view
      facts.forEach((f) => f.ready && refresh(f));
    }, reduceMotion.matches ? 1000 : 250);
  }
  if (reduceMotion.addEventListener) reduceMotion.addEventListener("change", startTicking);

  root.hidden = false;
  render(false);
  startTicking();
})();
