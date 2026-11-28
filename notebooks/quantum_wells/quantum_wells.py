# /// script
# requires-python = ">=3.11"
# dependencies = ["marimo", "numpy"]
#
# [tool.marimo.display]
# theme = "system"
# ///

import marimo

__generated_with = "0.17.6"
app = marimo.App(width="compact", app_title="Quantum wells and resonant tunneling", css_file="custom.css")


@app.cell(hide_code=True)
def _():
    import marimo as mo
    import numpy as np

    C = 568.6  # hbar^2 / (2 m*) for GaAs (m* = 0.067 m_e), in meV nm^2
    HBAR = 0.6582  # meV ps
    return C, HBAR, mo, np


@app.cell(hide_code=True)
def _(np):
    def _ticks(lo, hi, n=5):
        span = hi - lo
        raw = span / n
        mag = 10 ** np.floor(np.log10(raw))
        step = min((s for s in (1, 2, 2.5, 5, 10) if s * mag >= raw), default=10) * mag
        start = np.ceil(lo / step) * step
        return [round(v, 10) for v in np.arange(start, hi + step * 1e-9, step)]

    def plot(series, xr, yr, xlabel, ylabel, label, vlines=(), hlines=(), w=680, h=330):
        L, R, T, B = 62, 16, 14, 46
        X = lambda v: L + (v - xr[0]) / (xr[1] - xr[0]) * (w - L - R)
        Y = lambda v: h - B - (v - yr[0]) / (yr[1] - yr[0]) * (h - T - B)
        out = [f'<svg class="qw-plot" viewBox="0 0 {w} {h}" role="img" aria-label="{label}">']
        out.append(f'<line class="ax" x1="{L}" y1="{h-B}" x2="{w-R}" y2="{h-B}"/><line class="ax" x1="{L}" y1="{T}" x2="{L}" y2="{h-B}"/>')
        for t in _ticks(*xr):
            out.append(f'<line class="ax" x1="{X(t):.1f}" y1="{h-B}" x2="{X(t):.1f}" y2="{h-B+5}"/><text x="{X(t):.1f}" y="{h-B+19}" text-anchor="middle">{t:g}</text>')
        for t in _ticks(*yr):
            out.append(f'<line class="ax" x1="{L-5}" y1="{Y(t):.1f}" x2="{L}" y2="{Y(t):.1f}"/><text x="{L-9}" y="{Y(t)+4:.1f}" text-anchor="end">{t:g}</text>')
        out.append(f'<text x="{(L+w-R)/2:.0f}" y="{h-6}" text-anchor="middle">{xlabel}</text>')
        out.append(f'<text transform="translate(14 {(T+h-B)/2:.0f}) rotate(-90)" text-anchor="middle">{ylabel}</text>')
        for v in vlines:
            out.append(f'<line class="guide" x1="{X(v):.1f}" y1="{T}" x2="{X(v):.1f}" y2="{h-B}"/>')
        for v in hlines:
            out.append(f'<line class="guide" x1="{L}" y1="{Y(v):.1f}" x2="{w-R}" y2="{Y(v):.1f}"/>')
        for s in series:
            x, y = np.asarray(s["x"]), np.clip(np.asarray(s["y"]), yr[0], yr[1])
            pts = " ".join(f"{X(a):.1f},{Y(b):.1f}" for a, b in zip(x, y))
            if s.get("fill") is not None:
                base = s["fill"]
                poly = f"{X(x[0]):.1f},{Y(base):.1f} {pts} {X(x[-1]):.1f},{Y(base):.1f}"
                out.append(f'<polygon class="fill" points="{poly}"/>')
            out.append(f'<polyline class="{s.get("cls", "ink")}" points="{pts}"/>')
        out.append("</svg>")
        return "".join(out)

    return (plot,)


@app.cell(hide_code=True)
def _(mo):
    mo.md(r"""
    # Quantum wells and resonant tunneling

    <span class="byline"><a href="/">Sadman Ahmed Shanto</a> · PHYS 540 Solid State, USC, Fall 2022</span>

    A *quantum well* is a potential well thin enough that only discrete energies are allowed inside it. Quantum wells sit in lasers, photodetectors, modulators and switches. Here we solve a well numerically, put two wells next to each other, and send electrons through a pair of barriers. The plots are live, so move the sliders.
    """)
    return


@app.cell(hide_code=True)
def _(mo):
    mo.md(r"""
    ## A GaAs well

    <figure><img src="public/qw1d.png" alt="GaAs layer between AlGaAs layers and the resulting conduction-band well" width="420"/><figcaption>Figure credit: David Miller, Stanford University</figcaption></figure>

    An electron sees a lower energy in the GaAs layer than in the AlGaAs around it. When the layer is about as thin as the electron's de Broglie wavelength, the electron acts like a particle in a box along $z$ and stays free to move in $x$ and $y$.
    """)
    return


@app.cell(hide_code=True)
def _(mo):
    mo.md(r"""
    ## Separating the problem

    Starting from

    $$-\frac{\hbar^2}{2 m_{\text{eff}}} \nabla^2 \psi(\mathbf{r})+V(z)\, \psi(\mathbf{r})=E\, \psi(\mathbf{r}),$$

    we try $\psi(\mathbf{r})=\psi_n(z)\, \psi_{xy}(\mathbf{r}_{xy})$ and divide by $\psi(\mathbf{r})$. The in-plane part gives plane waves, $\psi_{xy} \propto e^{i \mathbf{k}_{xy} \cdot \mathbf{r}_{xy}}$ with $E_{xy} = \hbar^2 k_{xy}^2 / 2 m_{\text{eff}}$. The part along $z$ is a 1D problem,

    $$-\frac{\hbar^2}{2 m_{\text{eff}}} \frac{d^2 \psi_n}{d z^2}+V(z)\, \psi_n=E_n\, \psi_n, \qquad E = E_n + E_{xy}.$$

    We solve it on a grid with spacing $\Delta$. The second derivative becomes a tridiagonal matrix, so $H_{ii} = \hbar^2 / m\Delta^2 + V_i$ and $H_{i,i\pm1} = -\hbar^2 / 2 m \Delta^2$. Its eigenvalues are the allowed $E_n$, for any $V$ we like.

    <details><summary>Subbands</summary>
    <figure><img src="public/subband.png" alt="Parabolic subbands starting at each confined energy" width="320"/><figcaption>Figure credit: David Miller, Stanford University</figcaption></figure>
    Each confined level $E_n$ carries its own parabola of in-plane energy $E_{xy}$, i.e., a <em>subband</em>.
    </details>
    """)
    return


@app.cell(hide_code=True)
def _(mo):
    mo.md(r"""
    ## One well or two

    Below we use the GaAs effective mass, $m_{\text{eff}} = 0.067\, m_e$. Bring two wells close and each level splits into a symmetric and an antisymmetric pair.
    """)
    return


@app.cell(hide_code=True)
def _(mo):
    wells = mo.ui.radio(["One well", "Two wells"], value="Two wells", inline=True)
    show = mo.ui.radio(["ψ", "|ψ|²"], value="ψ", inline=True)
    width = mo.ui.slider(2, 16, step=0.5, value=7, label="Well width (nm)", show_value=True)
    depth = mo.ui.slider(50, 400, step=10, value=200, label="Depth (meV)", show_value=True)
    gap = mo.ui.slider(0.5, 8, step=0.5, value=2, label="Gap (nm)", show_value=True)
    return depth, gap, show, wells, width


@app.cell(hide_code=True)
def _(C, depth, gap, mo, np, plot, show, wells, width):
    _x = np.linspace(-30, 30, 601)
    _dx = _x[1] - _x[0]
    _w, _D, _g = width.value, depth.value, gap.value
    _V = np.zeros_like(_x)
    if wells.value == "One well":
        _V[np.abs(_x) < _w / 2] = -_D
    else:
        _V[(np.abs(_x) > _g / 2) & (np.abs(_x) < _g / 2 + _w)] = -_D
    _t = C / _dx**2
    _H = np.diag(2 * _t + _V) - _t * (np.eye(len(_x), k=1) + np.eye(len(_x), k=-1))
    _E, _psi = np.linalg.eigh(_H)
    _bound = [i for i in range(len(_E)) if _E[i] < 0][:8]
    _series = [{"x": _x, "y": _V, "cls": "ink heavy"}]
    _scale = 0.09 * _D
    for _i in _bound:
        _p = _psi[:, _i] / np.max(np.abs(_psi[:, _i]))
        if _p[np.argmax(np.abs(_p))] < 0:
            _p = -_p
        _y = (_p**2 if show.value == "|ψ|²" else _p) * _scale + _E[_i]
        _series.append({"x": _x, "y": _y, "cls": "accent"})
    _svg = plot(_series, (-30, 30), (-_D * 1.08, 0.18 * _D), "z (nm)", "Energy (meV)", "Bound states of the well",
                hlines=[_E[i] for i in _bound])
    _n = len(_bound)
    _note = f"{_n} bound state{'s' if _n != 1 else ''}. Ground state at {_E[_bound[0]]:.0f} meV." if _n else "No bound states."
    if wells.value == "Two wells" and _n >= 2:
        _note += f" Lowest pair split by {(_E[_bound[1]] - _E[_bound[0]]):.2f} meV."
    _controls = [mo.hstack([wells, show], justify="start", gap=2), width, depth] + ([gap] if wells.value == "Two wells" else [])
    mo.vstack([mo.vstack(_controls, gap=0.5), mo.Html(_svg), mo.md(f'<p class="note">{_note}</p>')])
    return


@app.cell(hide_code=True)
def _(mo):
    mo.md(r"""
    ## Two wells and the ammonia maser

    The nitrogen in NH$_3$ can sit on either side of the plane of hydrogens, i.e., in one of two wells. Start it on the left, $|\psi(0)\rangle = \tfrac{1}{\sqrt2}\left(|\psi_1\rangle + |\psi_2\rangle\right)$, and its density evolves as

    $$|\psi(x,t)|^2 = \tfrac12\left(\psi_1^2+\psi_2^2\right) + \cos(\Omega t)\, \psi_1\psi_2, \qquad \Omega = \frac{E_2-E_1}{\hbar}.$$

    At $t = \pi/\Omega$ it sits in the right well, so the nitrogen moves back and forth at $f = \Omega/2\pi$. The splitting $E_2 - E_1$ is tiny, so this frequency is low, and the molecule emits radiation at it, i.e., it acts as a maser. Below is the same two-level physics in a GaAs double well.
    """)
    return


@app.cell(hide_code=True)
def _(mo):
    barrier = mo.ui.slider(0.5, 4, step=0.25, value=1.5, label="Barrier (nm)", show_value=True)
    phase = mo.ui.slider(0, 1, step=0.02, value=0, label="Time (periods)", show_value=True)
    return barrier, phase


@app.cell(hide_code=True)
def _(C, HBAR, barrier, mo, np, phase, plot):
    _x = np.linspace(-20, 20, 501)
    _dx = _x[1] - _x[0]
    _w, _D, _b = 6.0, 150.0, barrier.value
    _V = np.where((np.abs(_x) > _b / 2) & (np.abs(_x) < _b / 2 + _w), -_D, 0.0)
    _t = C / _dx**2
    _H = np.diag(2 * _t + _V) - _t * (np.eye(len(_x), k=1) + np.eye(len(_x), k=-1))
    _E, _psi = np.linalg.eigh(_H)
    _p1, _p2 = _psi[:, 0] / np.sqrt(_dx), _psi[:, 1] / np.sqrt(_dx)
    if _p1.sum() < 0:
        _p1 = -_p1
    if (_p2[_x < 0]).sum() < 0:
        _p2 = -_p2
    _rho = 0.5 * (_p1**2 + _p2**2) + np.cos(2 * np.pi * phase.value) * _p1 * _p2
    _dE = _E[1] - _E[0]
    _top = 1.15 * np.max((_p1 + _p2) ** 2 / 2)
    _Vs = (_V + _D) / _D * _top
    _svg = plot([{"x": _x, "y": _Vs, "cls": "ink heavy"}, {"x": _x, "y": _rho, "cls": "accent", "fill": 0}],
                (-20, 20), (0, _top * 1.05), "z (nm)", "|ψ(z, t)|²", "Density of a particle tunneling between two wells")
    _period = 2 * np.pi * HBAR / _dE
    _note = f"Splitting E₂ − E₁ = {_dE:.2f} meV, so the particle goes left to right and back every {_period:.2f} ps."
    mo.vstack([mo.vstack([barrier, phase], gap=0.5), mo.Html(_svg), mo.md(f'<p class="note">{_note}</p>')])
    return


@app.cell(hide_code=True)
def _(mo):
    mo.md(r"""
    ## Resonant tunneling

    <figure><img src="public/tunnel.png" alt="Tunneling through one barrier compared with resonant tunneling through two" width="620"/><figcaption>Figure credit: Purdue University</figcaption></figure>

    Below the top of a single barrier, only a small fraction of electrons get through. With two barriers, electrons whose energy matches a level of the well between them pass through both with almost no reflection. This is *resonant tunneling*.

    <details><summary>Band picture</summary>
    <figure><img src="public/reso_tunnel.png" alt="Band diagram of a double-barrier resonant tunneling structure" width="560"/><figcaption>Figure credit: Purdue University</figcaption></figure>
    </details>
    """)
    return


@app.cell(hide_code=True)
def _(mo):
    v0 = mo.ui.slider(100, 400, step=10, value=300, label="Barrier height (meV)", show_value=True)
    bw = mo.ui.slider(0.5, 4, step=0.25, value=2, label="Barrier width (nm)", show_value=True)
    ww = mo.ui.slider(2, 12, step=0.5, value=5, label="Well width (nm)", show_value=True)
    return bw, v0, ww


@app.cell(hide_code=True)
def _(C, bw, mo, np, plot, v0, ww):
    _V0, _b, _w = v0.value, bw.value, ww.value
    _E = np.linspace(0.5, 1.3 * _V0, 1400)
    _edges = np.array([0, _b, _b + _w, 2 * _b + _w])
    _Vs = np.array([0, _V0, 0, _V0, 0])
    _k = np.sqrt((_E[:, None] - _Vs[None, :] + 0j) / C)

    def _D(k, x):
        e = np.exp(1j * k * x)
        return np.array([[e, 1 / e], [1j * k * e, -1j * k / e]]).transpose(2, 0, 1)

    _M = np.tile(np.eye(2, dtype=complex), (len(_E), 1, 1))
    for _j, _xe in enumerate(_edges):
        _M = np.linalg.solve(_D(_k[:, _j + 1], _xe), _D(_k[:, _j], _xe)) @ _M
    _T = np.clip(np.abs(np.linalg.det(_M) / _M[:, 1, 1]) ** 2, 0, 1)
    _svg = plot([{"x": _E, "y": _T, "cls": "accent", "fill": 0}], (0, 1.3 * _V0), (0, 1.05), "Electron energy (meV)",
                "Transmission", "Transmission through a double barrier", vlines=[_V0])
    _peaks = [i for i in range(1, len(_E) - 1) if _T[i] > 0.5 and _T[i] >= _T[i - 1] and _T[i] >= _T[i + 1] and _E[i] < _V0]
    if _peaks:
        _note = f"Below the barrier top (dashed), the electron gets through at {', '.join(f'{_E[i]:.0f}' for i in _peaks[:4])} meV."
    else:
        _note = "No resonance below the barrier top. Try a wider well."
    mo.vstack([mo.vstack([v0, bw, ww], gap=0.5), mo.Html(_svg), mo.md(f'<p class="note">{_note}</p>')])
    return


if __name__ == "__main__":
    app.run()
