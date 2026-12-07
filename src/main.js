/* main.js — interface: controles, laço de animação e desenho. Para mudar parâmetros ou cenários,
 * edite CONTROLS (abaixo) e presets.js; o núcleo físico está em sph.js. */
(function () {
  'use strict';

  // ---- Controles -------------------------------------------------------------------------------
  // live: aplica na hora. reset: só vale após "Reiniciar". apply(p, v) escreve o valor na simulação.
  const CONTROLS = [
    { group: 'Método (1977)' },
    { id: 'hf', label: 'Raio de suporte h / espaçamento', min: 2, max: 4.5, step: 0.1, value: 3, fmt: v => v.toFixed(1),
      apply: (s, v, st) => { s.params.h = v * st.d; } },
    { id: 'gamma', label: 'Índice adiabático γ', min: 1.1, max: 3, step: 0.05, value: 5 / 3, fmt: v => v.toFixed(2),
      apply: (s, v) => { s.params.gamma = v; s.refreshEntropy(); } },
    { id: 'cScale', label: 'Velocidade do som (× cenário)', min: 0.4, max: 2, step: 0.05, value: 1, fmt: v => v.toFixed(2) + '×',
      apply: (s, v) => { s.params.cScale = v; s.refreshEntropy(); } },
    { id: 'courant', label: 'Fator de Courant α', min: 0.1, max: 0.9, step: 0.05, value: 0.4, fmt: v => v.toFixed(2),
      hint: 'Lucy (1977) observou instabilidade acima de 0,75 em um caso e de 0,59 em outro.',
      apply: (s, v) => { s.params.courant = v; } },
    { id: 'relax', label: 'Início calmo (relaxação amortecida)', type: 'check', value: false,
      apply: (s, v) => { s.params.relax = v; } },
    { id: 'delta', label: 'Amortecimento δ', min: 0, max: 1, step: 0.05, value: 0.3, fmt: v => v.toFixed(2),
      apply: (s, v) => { s.params.delta = v; } },
    { group: 'Ambiente' },
    { id: 'g', label: 'Gravidade uniforme g', min: 0, max: 3, step: 0.1, value: 1, fmt: v => v.toFixed(1),
      apply: (s, v) => { s.params.g = v; } },
    { id: 'visc', label: 'Viscosidade artificial', tag: 'pós-1977', min: 0, max: 2, step: 0.05, value: 0.5, fmt: v => v.toFixed(2),
      apply: (s, v) => { s.params.visc = v; } },
    { id: 'mouse', label: 'Força do mouse', min: 0, max: 60, step: 1, value: 25, fmt: v => v.toFixed(0), apply: () => {} },
    { group: 'Computação' },
    { id: 'useGrid', label: 'Busca de vizinhos por grade', tag: 'pós-1977', type: 'check', value: true,
      apply: (s, v) => { s.params.useGrid = v; } },
    { id: 'speed', label: 'Velocidade (× tempo real)', min: 0.1, max: 2, step: 0.1, value: 0.5, fmt: v => v.toFixed(1) + '×', apply: () => {} },
    { id: 'd', label: 'Espaçamento entre partículas d', tag: 'reinicia', min: 0.015, max: 0.04, step: 0.001, value: 0.025,
      fmt: v => v.toFixed(3), reset: true, apply: () => {} },
    { id: 'showSupport', label: 'Mostrar raio de suporte e vizinhas', type: 'check', value: true, apply: () => {} }
  ];

  // ---- Estado ------------------------------------------------------------------------------------
  const $ = id => document.getElementById(id);
  const canvas = $('canvas'), ctx = canvas.getContext('2d');
  const state = { values: {}, d: 0.025, sim: null, preset: PRESETS[0], paused: false, E0: null,
    tracked: 0, pointer: null, down: false, simTarget: 0, msPerStep: 0, lagging: false, mouseHover: null };

  // ---- Interface -------------------------------------------------------------------------------
  const controlsEl = $('controls');
  CONTROLS.forEach(c => {
    if (c.group) { const g = document.createElement('div'); g.className = 'group'; g.textContent = c.group; controlsEl.appendChild(g); return; }
    state.values[c.id] = c.value;
    const wrap = document.createElement('div');
    wrap.className = 'ctl' + (c.type === 'check' ? ' check' : '');
    const lab = document.createElement('label'); lab.htmlFor = 'c-' + c.id;
    const input = document.createElement('input'); input.id = 'c-' + c.id;
    const out = document.createElement('output');
    const text = document.createElement('span'); text.textContent = c.label;
    if (c.tag) { const t = document.createElement('span'); t.className = 'tag'; t.textContent = c.tag; text.appendChild(t); }
    if (c.type === 'check') {
      input.type = 'checkbox'; input.checked = c.value;
      lab.appendChild(input); lab.appendChild(text);
      input.addEventListener('change', () => { state.values[c.id] = input.checked; if (!c.reset) applyOne(c); });
    } else {
      input.type = 'range'; input.min = c.min; input.max = c.max; input.step = c.step; input.value = c.value;
      out.textContent = c.fmt(c.value);
      lab.appendChild(text); lab.appendChild(out); wrap.appendChild(lab); wrap.appendChild(input);
      input.addEventListener('input', () => {
        const v = parseFloat(input.value); state.values[c.id] = v; out.textContent = c.fmt(v);
        if (c.reset) { if (c.id === 'd') updateN(); } else applyOne(c);
      });
    }
    if (c.type === 'check') wrap.appendChild(lab);
    if (c.hint) { const h = document.createElement('p'); h.className = 'hint'; h.textContent = c.hint; wrap.appendChild(h); }
    controlsEl.appendChild(wrap);
    c.out = out; c.input = input;
  });
  const byId = id => CONTROLS.find(c => c.id === id);
  function applyOne(c) { if (state.sim && c.apply) c.apply(state.sim, state.values[c.id], state); }
  function applyAll() { CONTROLS.forEach(c => { if (c.id && !c.reset) applyOne(c); }); }
  function setControl(id, v) {
    const c = byId(id); state.values[id] = v;
    if (c.type === 'check') c.input.checked = v; else { c.input.value = v; c.out.textContent = c.fmt(v); }
  }
  function updateN() {
    const n = state.preset.build(state.values.d).length;
    $('preset-desc').textContent = state.preset.desc + ' (N = ' + n + ' partículas)';
  }

  const presetSel = $('preset');
  PRESETS.forEach((p, i) => { const o = document.createElement('option'); o.value = i; o.textContent = p.name; presetSel.appendChild(o); });
  presetSel.addEventListener('change', () => { state.preset = PRESETS[+presetSel.value]; loadPresetDefaults(); reset(); });
  function loadPresetDefaults() {
    Object.entries(state.preset.params || {}).forEach(([k, v]) => { if (byId(k)) setControl(k, v); });
  }

  // ---- Simulação ------------------------------------------------------------------------------
  function reset() {
    const d = state.values.d; state.d = d;
    const parts = state.preset.build(d);
    const sim = new SPH.Simulation({ h: state.values.hf * d, m: d * d });
    sim.params.mouse = null;
    sim.setParticles(parts);
    state.sim = sim;
    applyAll();
    sim.startLeapfrog();
    sim.computeAccel();
    state.E0 = sim.energy();
    state.simTarget = 0; state.tracked = nearestTo(0.5, 0.5);
    updateN();
    drawFrame();
  }
  function nearestTo(x, y) {
    const s = state.sim; let best = 0, bd = 1e9;
    for (let i = 0; i < s.n; i++) { const dd = (s.px[i] - x) ** 2 + (s.py[i] - y) ** 2; if (dd < bd) { bd = dd; best = i; } }
    return best;
  }

  // ---- Mouse -----------------------------------------------------------------------------------
  function toDomain(ev) {
    const r = canvas.getBoundingClientRect();
    return { x: (ev.clientX - r.left) / r.width, y: 1 - (ev.clientY - r.top) / r.height };
  }
  function setMouse(ev, down) {
    const p = toDomain(ev), s = state.sim; if (!s) return;
    if (down) s.params.mouse = { x: p.x, y: p.y, R: 0.12, strength: state.values.mouse, sign: ev.shiftKey ? -1 : 1 };
    else { s.params.mouse = null; state.tracked = nearestTo(p.x, p.y); }
  }
  canvas.addEventListener('pointerdown', ev => { state.down = true; canvas.setPointerCapture(ev.pointerId); setMouse(ev, true); });
  canvas.addEventListener('pointermove', ev => setMouse(ev, state.down));
  const up = () => { state.down = false; if (state.sim) state.sim.params.mouse = null; };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);

  // ---- Botões ----------------------------------------------------------------------------------
  $('btn-play').addEventListener('click', () => { state.paused = !state.paused; $('btn-play').textContent = state.paused ? 'Continuar' : 'Pausar'; });
  $('btn-step').addEventListener('click', () => { state.paused = true; $('btn-play').textContent = 'Continuar'; state.sim.step(); drawFrame(); });
  $('btn-reset').addEventListener('click', reset);
  $('color-mode').addEventListener('change', drawFrame);
  window.addEventListener('keydown', ev => { if (ev.code === 'Space' && ev.target === document.body) { ev.preventDefault(); $('btn-play').click(); } });

  // ---- Desenho ---------------------------------------------------------------------------------
  const STOPS = [[84, 110, 220], [60, 190, 210], [120, 225, 130], [250, 230, 70], [250, 120, 60]];
  function colormap(t) {
    t = Math.min(1, Math.max(0, t)) * (STOPS.length - 1);
    const i = Math.min(STOPS.length - 2, Math.floor(t)), f = t - i, a = STOPS[i], b = STOPS[i + 1];
    return 'rgb(' + Math.round(a[0] + f * (b[0] - a[0])) + ',' + Math.round(a[1] + f * (b[1] - a[1])) + ',' + Math.round(a[2] + f * (b[2] - a[2])) + ')';
  }
  function fitCanvas() {
    const dpr = window.devicePixelRatio || 1, r = canvas.getBoundingClientRect();
    const w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    return dpr;
  }
  function field(mode, s, i, rng) {
    switch (mode) {
      case 'speed': return Math.hypot(s.vx[i], s.vy[i]);
      case 'rho': return s.rho[i];
      case 'P': return s.P[i];
      default: return s.pS[i];
    }
  }
  function drawFrame() {
    const s = state.sim; if (!s) return;
    fitCanvas();
    const W = canvas.width, H = canvas.height, X = x => x * W, Y = y => (1 - y) * H;
    ctx.fillStyle = '#14161a'; ctx.fillRect(0, 0, W, H);
    const mode = $('color-mode').value;
    // Faixa de cores: referências fixas (estáveis) ou min-max (entropia)
    let lo, hi, unit = '';
    if (mode === 'speed') { lo = 0; hi = Math.max(1, s.maxSpeed()); }
    else if (mode === 'rho') { lo = 0.5; hi = 1.5; }
    else if (mode === 'P') { let mx = 1e-9, mn = 1e9; for (let i = 0; i < s.n; i++) { mx = Math.max(mx, s.P[i]); mn = Math.min(mn, s.P[i]); } lo = 0; hi = mx; }
    else { lo = 1e9; hi = -1e9; for (let i = 0; i < s.n; i++) { lo = Math.min(lo, s.pS[i]); hi = Math.max(hi, s.pS[i]); } if (hi - lo < 1e-6) hi = lo + 1; }
    $('legend').textContent = { speed: 'velocidade', rho: 'densidade (ρ₀ = 1)', P: 'pressão', S: 'entropia S' }[mode] + ': ' + lo.toFixed(2) + ' → ' + hi.toFixed(2);
    const rad = Math.max(1.5, 0.5 * state.d * W * 0.95);
    for (let i = 0; i < s.n; i++) {
      ctx.fillStyle = colormap((field(mode, s, i) - lo) / (hi - lo));
      ctx.beginPath(); ctx.arc(X(s.px[i]), Y(s.py[i]), rad, 0, 6.2832); ctx.fill();
    }
    // Raio de suporte e vizinhas da partícula acompanhada
    if (state.values.showSupport) {
      const j = Math.min(state.tracked, s.n - 1);
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(1, W / 600);
      ctx.beginPath(); ctx.arc(X(s.px[j]), Y(s.py[j]), s.params.h * W, 0, 6.2832); ctx.stroke();
      if (s.nStart) for (let q = s.nStart[j]; q < s.nStart[j + 1]; q++) {
        const k = s.nIdx[q]; if (k >= s.n || k === j) continue;
        ctx.beginPath(); ctx.arc(X(s.px[k]), Y(s.py[k]), rad + 1.5, 0, 6.2832); ctx.stroke();
      }
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(X(s.px[j]), Y(s.py[j]), rad * 0.45, 0, 6.2832); ctx.fill();
    }
    if (s.params.mouse) {
      ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.setLineDash([6, 6]);
      ctx.beginPath(); ctx.arc(X(s.params.mouse.x), Y(s.params.mouse.y), s.params.mouse.R * W, 0, 6.2832); ctx.stroke(); ctx.setLineDash([]);
    }
    drawStats();
  }
  function drawStats() {
    const s = state.sim, nb = s.nStart[s.n] / s.n;
    const E = s.energy(), dE = state.E0 ? (E - state.E0) / Math.abs(state.E0) * 100 : 0;
    const rows = [
      ['Tempo simulado', s.t.toFixed(3)], ['Passo Δt', s.lastDt.toExponential(2)], ['Partículas', s.n + ' + ' + s.ng + ' fantasmas'],
      ['Vizinhas por partícula', nb.toFixed(1)], ['Pares testados/passo', s.lastPairs.toLocaleString('pt-BR')],
      ['Tempo por passo', state.msPerStep.toFixed(2) + ' ms'], ['ΔE (cinét.+int.+pot.)', (dE >= 0 ? '+' : '') + dE.toFixed(1) + '%'],
      ['Estado', state.lagging ? 'atrasada (CPU)' : (state.paused ? 'pausada' : 'em tempo real')]
    ];
    $('stats').innerHTML = rows.map(r => '<div><dt>' + r[0] + '</dt><dd>' + r[1] + '</dd></div>').join('');
  }

  // ---- Laço de animação ---------------------------------------------------------------------
  let last = performance.now(), statCount = 0;
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const s = state.sim;
    if (!state.paused && s) {
      state.simTarget += state.values.speed * dt;
      const t0 = performance.now(); let n = 0;
      while (s.t < state.simTarget && performance.now() - t0 < 12) { s.step(); n++; }
      const spent = performance.now() - t0;
      if (n) state.msPerStep = 0.9 * state.msPerStep + 0.1 * (spent / n);
      state.lagging = s.t < state.simTarget - 0.05;
      if (state.lagging) state.simTarget = s.t;
    }
    drawFrame();
    requestAnimationFrame(frame);
  }

  loadPresetDefaults();
  reset();
  window.addEventListener('resize', drawFrame);
  requestAnimationFrame(frame);
})();
