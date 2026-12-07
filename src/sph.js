/* sph.js — núcleo do simulador SPH (sem dependências, sem DOM).
 *
 * Implementa o esquema adiabático de Lucy (1977), conforme Algoritmo 1 do artigo:
 *   densidade e densidade de entropia por somas do kernel, P = rho^gamma * exp((gamma-1)*s/rho),
 *   aceleração = -grad(P)/rho, passo de Courant e integração leapfrog.
 * Funciona no navegador (window.SPH) e no Node (require).
 *
 * Acréscimos que NÃO estão nos artigos de 1977 (marcados no código com [POST-1977]):
 *   - busca de vizinhos por grade;  - paredes por partículas-fantasma espelhadas;
 *   - viscosidade artificial par-a-par (substitui a Eq. 13 do artigo, que exige div(u)).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SPH = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Normalização do kernel de Lucy, Eq. (6): W = NORM[dim]/h^dim * (1+3z)(1-z)^3, z = r/h <= 1.
  const NORM = { 1: 5 / 4, 2: 5 / Math.PI, 3: 105 / (16 * Math.PI) };

  function kernelW(r, h, dim) {
    const z = r / h;
    if (z >= 1) return 0;
    const u = 1 - z;
    return (NORM[dim] / Math.pow(h, dim)) * (1 + 3 * z) * u * u * u;
  }
  // dW/dr (o gradiente vetorial é dW/dr * (r_j - r_k)/r)
  function kernelDW(r, h, dim) {
    const z = r / h;
    if (z >= 1) return 0;
    const u = 1 - z;
    return (NORM[dim] / Math.pow(h, dim + 1)) * (-12 * z * u * u);
  }

  // Gerador pseudoaleatório determinístico (para pequenas perturbações da rede inicial).
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Rede quadrada de partículas com espaçamento d, ocupando [x0,x0+w] x [y0,y0+hh].
  function lattice(x0, y0, w, hh, d, jitter, seed) {
    const rnd = mulberry32(seed || 1);
    const out = [];
    const nx = Math.max(1, Math.round(w / d)), ny = Math.max(1, Math.round(hh / d));
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        out.push({
          x: x0 + (i + 0.5) * d + (rnd() - 0.5) * jitter * d,
          y: y0 + (j + 0.5) * d + (rnd() - 0.5) * jitter * d
        });
      }
    }
    return out;
  }

  class Simulation {
    constructor(opts) {
      this.params = Object.assign({
        dim: 2,          // dimensão do kernel (2 na página; 3 reproduz o exemplo do artigo)
        h: 0.075,        // raio de suporte
        m: 0.000625,     // massa de cada partícula
        gamma: 5 / 3,    // índice adiabático
        cScale: 1,       // multiplicador da velocidade do som de referência
        g: 1,            // gravidade uniforme (aponta para -y)
        courant: 0.4,    // alpha da Eq. (15)
        visc: 0.5,       // coeficiente da viscosidade artificial [POST-1977]
        relax: false,    // início calmo (Algoritmo 2)
        delta: 0.3,      // amortecimento do início calmo
        useGrid: true,   // busca de vizinhos por grade [POST-1977]
        walls: true,     // paredes por fantasmas [POST-1977]
        restitution: 0.3,
        boxW: 1, boxH: 1,
        dtMax: 0.01,
        mouse: null      // {x, y, R, strength, sign}
      }, opts || {});
      this.n = 0; this.ng = 0; this.cap = 0;
      this.t = 0; this.steps = 0; this.lastDt = 0;
      this.lastPairs = 0; this.cmax = 1;
      this.nCap = 0;
    }

    // list: [{x, y, vx, vy, c0}] ou [{..., S}]
    setParticles(list) {
      const n = list.length;
      this.n = n; this.ng = 0;
      const cap = 4 * n + 16; this.cap = cap;
      const F = () => new Float64Array(cap);
      this.px = F(); this.py = F(); this.pS = F();
      this.vx = F(); this.vy = F(); this.ax = F(); this.ay = F();
      this.rho = F(); this.sm = F(); this.P = F(); this.c = F();
      this.grx = F(); this.gry = F(); this.gsx = F(); this.gsy = F();
      this.cref = F();
      this.nStart = new Int32Array(n + 1);
      this.nCap = Math.max(1024, n * 48);
      this.nIdx = new Int32Array(this.nCap);
      this.nDx = new Float64Array(this.nCap);
      this.nDy = new Float64Array(this.nCap);
      this.nR = new Float64Array(this.nCap);
      this.cellStart = null; this.cellItems = new Int32Array(cap);
      const gam = this.params.gamma;
      for (let i = 0; i < n; i++) {
        const q = list[i];
        this.px[i] = q.x; this.py[i] = q.y;
        this.vx[i] = q.vx || 0; this.vy[i] = q.vy || 0;
        if (q.c0 !== undefined) this.cref[i] = q.c0;
        else this.cref[i] = Math.sqrt(gam * Math.exp((gam - 1) * q.S)); // c0 a rho = 1
      }
      this.refreshEntropy();
      this.t = 0; this.steps = 0;
    }

    // S = ln(c0^2/gamma)/(gamma-1), de modo que c = c0 em rho = 1 (Eq. 11).
    refreshEntropy() {
      const g = this.params.gamma, s = this.params.cScale;
      for (let i = 0; i < this.n; i++) {
        const c0 = this.cref[i] * s;
        this.pS[i] = Math.log((c0 * c0) / g) / (g - 1);
      }
    }

    // Partículas-fantasma: imagens espelhadas junto às paredes. [POST-1977]
    buildGhosts() {
      const { h, boxW: W, boxH: H, walls } = this.params;
      let k = this.n;
      if (walls) {
        const cap = this.cap;
        const add = (x, y, S) => { if (k < cap) { this.px[k] = x; this.py[k] = y; this.pS[k] = S; k++; } };
        for (let i = 0; i < this.n; i++) {
          const x = this.px[i], y = this.py[i], S = this.pS[i];
          const l = x < h, r = W - x < h, b = y < h, t = H - y < h;
          if (l) add(-x, y, S);
          if (r) add(2 * W - x, y, S);
          if (b) add(x, -y, S);
          if (t) add(x, 2 * H - y, S);
          if (l && b) add(-x, -y, S);
          if (l && t) add(-x, 2 * H - y, S);
          if (r && b) add(2 * W - x, -y, S);
          if (r && t) add(2 * W - x, 2 * H - y, S);
        }
      }
      this.ng = k - this.n;
    }

    growNeighbors() {
      const nc = this.nCap * 2;
      const gi = (a, T) => { const b = new T(nc); b.set(a); return b; };
      this.nIdx = gi(this.nIdx, Int32Array);
      this.nDx = gi(this.nDx, Float64Array);
      this.nDy = gi(this.nDy, Float64Array);
      this.nR = gi(this.nR, Float64Array);
      this.nCap = nc;
    }

    // Lista de vizinhas (CSR) de cada partícula real: todos os pontos (reais ou fantasmas) com r < h,
    // incluindo a própria partícula (r = 0).
    buildNeighbors() {
      const { h, boxW: W, boxH: H, useGrid } = this.params;
      const n = this.n, tot = n + this.ng, h2 = h * h;
      const px = this.px, py = this.py;
      let q = 0, tested = 0;

      const push = (j, k, dx, dy, r2) => {
        if (q >= this.nCap) this.growNeighbors();
        this.nIdx[q] = k; this.nDx[q] = dx; this.nDy[q] = dy; this.nR[q] = Math.sqrt(r2); q++;
      };

      if (!useGrid) {
        for (let j = 0; j < n; j++) {
          this.nStart[j] = q;
          const xj = px[j], yj = py[j];
          for (let k = 0; k < tot; k++) {
            const dx = xj - px[k], dy = yj - py[k], r2 = dx * dx + dy * dy;
            if (r2 < h2) push(j, k, dx, dy, r2);
          }
          tested += tot;
        }
      } else {
        const ox = -h, oy = -h;
        const gx = Math.ceil((W + 2 * h) / h) + 1, gy = Math.ceil((H + 2 * h) / h) + 1;
        const ncell = gx * gy;
        if (!this.cellStart || this.cellStart.length < ncell + 1) this.cellStart = new Int32Array(ncell + 1);
        const cs = this.cellStart; cs.fill(0, 0, ncell + 1);
        const cellOf = new Int32Array(tot);
        for (let k = 0; k < tot; k++) {
          let cx = Math.floor((px[k] - ox) / h), cy = Math.floor((py[k] - oy) / h);
          cx = cx < 0 ? 0 : (cx >= gx ? gx - 1 : cx);
          cy = cy < 0 ? 0 : (cy >= gy ? gy - 1 : cy);
          const c = cy * gx + cx; cellOf[k] = c; cs[c + 1]++;
        }
        for (let c = 0; c < ncell; c++) cs[c + 1] += cs[c];
        const fill = cs.slice(0, ncell);
        for (let k = 0; k < tot; k++) this.cellItems[fill[cellOf[k]]++] = k;
        const items = this.cellItems;
        for (let j = 0; j < n; j++) {
          this.nStart[j] = q;
          const xj = px[j], yj = py[j];
          const cj = cellOf[j], cx = cj % gx, cy = (cj - cx) / gx;
          for (let ey = cy - 1; ey <= cy + 1; ey++) {
            if (ey < 0 || ey >= gy) continue;
            for (let ex = cx - 1; ex <= cx + 1; ex++) {
              if (ex < 0 || ex >= gx) continue;
              const c = ey * gx + ex;
              for (let a = cs[c]; a < cs[c + 1]; a++) {
                const k = items[a];
                const dx = xj - px[k], dy = yj - py[k], r2 = dx * dx + dy * dy;
                tested++;
                if (r2 < h2) push(j, k, dx, dy, r2);
              }
            }
          }
        }
      }
      this.nStart[n] = q;
      this.lastPairs = tested;
    }

    // Linhas 04-17 do Algoritmo 1 (sem a gravidade de partículas) + acréscimos.
    computeAccel() {
      const p = this.params, n = this.n, m = p.m, h = p.h, gam = p.gamma, dim = p.dim;
      this.buildGhosts();
      this.buildNeighbors();
      const normW = NORM[dim] / Math.pow(h, dim), normD = normW / h;
      const { nStart, nIdx, nDx, nDy, nR, pS } = this;
      const { rho, sm, P, c, grx, gry, gsx, gsy, ax, ay } = this;

      // Linhas 05-08: somas do kernel
      for (let j = 0; j < n; j++) {
        let r0 = 0, s0 = 0, gx = 0, gy = 0, sx = 0, sy = 0;
        for (let q = nStart[j]; q < nStart[j + 1]; q++) {
          const k = nIdx[q], r = nR[q], Sk = pS[k];
          const z = r / h, u = 1 - z;
          const w = normW * (1 + 3 * z) * u * u * u;
          r0 += w; s0 += Sk * w;
          if (r > 1e-12) {
            const d = (normD * (-12 * z * u * u)) / r;
            gx += d * nDx[q]; gy += d * nDy[q];
            sx += Sk * d * nDx[q]; sy += Sk * d * nDy[q];
          }
        }
        rho[j] = m * r0; sm[j] = m * s0;
        grx[j] = m * gx; gry[j] = m * gy; gsx[j] = m * sx; gsy[j] = m * sy;
      }

      // Linhas 11-12: pressão e velocidade do som
      let cmax = 1e-9;
      for (let j = 0; j < n; j++) {
        P[j] = Math.pow(rho[j], gam) * Math.exp((gam - 1) * sm[j] / rho[j]);
        c[j] = Math.sqrt(gam * P[j] / rho[j]);
        if (c[j] > cmax) cmax = c[j];
      }
      this.cmax = cmax;

      // Linhas 13-16: gradiente de pressão e aceleração
      const mouse = p.mouse, av = p.visc, vx = this.vx, vy = this.vy;
      for (let j = 0; j < n; j++) {
        const rj = rho[j], inv = 1 / rj;
        const A = gam * inv, B = gam - 1;
        const sr = sm[j] * inv * inv;
        const gpx = P[j] * (A * grx[j] + B * (gsx[j] * inv - sr * grx[j]));
        const gpy = P[j] * (A * gry[j] + B * (gsy[j] * inv - sr * gry[j]));
        let fx = -gpx * inv, fy = -gpy * inv - p.g;

        // [POST-1977] viscosidade artificial par-a-par (somente entre partículas reais)
        if (av > 0) {
          for (let q = nStart[j]; q < nStart[j + 1]; q++) {
            const k = nIdx[q];
            if (k >= n || k === j) continue;
            const dx = nDx[q], dy = nDy[q], r = nR[q];
            const vr = (vx[j] - vx[k]) * dx + (vy[j] - vy[k]) * dy;
            if (vr < 0) {
              const mu = (h * vr) / (r * r + 0.01 * h * h);
              const pi = (-av * 0.5 * (c[j] + c[k]) * mu) / (0.5 * (rj + rho[k]));
              const z = r / h, u = 1 - z;
              const d = (normD * (-12 * z * u * u)) / r;   // dW/dr / r
              fx -= m * pi * d * dx; fy -= m * pi * d * dy;
            }
          }
        }
        if (mouse) {
          const dx = this.px[j] - mouse.x, dy = this.py[j] - mouse.y, d = Math.hypot(dx, dy);
          if (d < mouse.R && d > 1e-9) {
            const f = mouse.sign * mouse.strength * (1 - d / mouse.R);
            fx += f * dx / d; fy += f * dy / d;
          }
        }
        ax[j] = fx; ay[j] = fy;
      }
    }

    // Eq. (15): dt = alpha*h / max(c_s); com limites auxiliares.
    timestep() {
      const p = this.params;
      let dt = p.courant * p.h / this.cmax;
      if (p.g > 0) dt = Math.min(dt, 0.25 * Math.sqrt(p.h / p.g));
      return Math.min(dt, p.dtMax);
    }

    // Leapfrog precisa de v meio passo à frente de r: meia aceleração inicial.
    startLeapfrog() {
      this.computeAccel();
      const dt = this.timestep(), hd = 0.5 * dt;
      for (let i = 0; i < this.n; i++) { this.vx[i] += hd * this.ax[i]; this.vy[i] += hd * this.ay[i]; }
      this.lastDt = dt;
    }

    // Um passo completo do Algoritmo 1 (linhas 04-21); com relax=true, Algoritmo 2.
    step() {
      const p = this.params, n = this.n;
      this.computeAccel();
      const dt = this.timestep();
      const { px, py, vx, vy, ax, ay } = this;
      if (p.relax) {
        const d1 = 1 + p.delta;
        for (let i = 0; i < n; i++) {
          vx[i] = (vx[i] + dt * ax[i]) / d1; vy[i] = (vy[i] + dt * ay[i]) / d1;
          px[i] += d1 * dt * vx[i]; py[i] += d1 * dt * vy[i];
        }
      } else {
        for (let i = 0; i < n; i++) {
          vx[i] += dt * ax[i]; vy[i] += dt * ay[i];
          px[i] += dt * vx[i]; py[i] += dt * vy[i];
        }
      }
      // Rede de segurança: reflete partículas que atravessarem a parede.
      const W = p.boxW, H = p.boxH, e = p.restitution;
      for (let i = 0; i < n; i++) {
        if (px[i] < 0) { px[i] = -px[i]; vx[i] = Math.abs(vx[i]) * e; }
        else if (px[i] > W) { px[i] = 2 * W - px[i]; vx[i] = -Math.abs(vx[i]) * e; }
        if (py[i] < 0) { py[i] = -py[i]; vy[i] = Math.abs(vy[i]) * e; }
        else if (py[i] > H) { py[i] = 2 * H - py[i]; vy[i] = -Math.abs(vy[i]) * e; }
      }
      this.t += dt; this.steps++; this.lastDt = dt;
      return dt;
    }

    // Energia total por unidade de... (m somado): cinética + interna + potencial uniforme.
    energy() {
      const { m, gamma, g } = this.params;
      let E = 0;
      for (let i = 0; i < this.n; i++) {
        const v2 = this.vx[i] * this.vx[i] + this.vy[i] * this.vy[i];
        E += m * (0.5 * v2 + this.P[i] / ((gamma - 1) * this.rho[i]) + g * this.py[i]);
      }
      return E;
    }

    maxSpeed() {
      let s = 0;
      for (let i = 0; i < this.n; i++) s = Math.max(s, Math.hypot(this.vx[i], this.vy[i]));
      return s;
    }
  }

  return { Simulation, kernelW, kernelDW, lattice, NORM, mulberry32 };
});
