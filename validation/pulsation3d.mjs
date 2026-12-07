// Validação 3D (Parte III): pulsação radial de uma politrópica n = 3/2, caso de Lucy (1977).
// Unidades G = M = R = 1. Uso: node validation/pulsation3d.mjs [N=100] [h=0.6] [eps=0.05] [semente=1] [tfim=40]
import { createRequire } from 'module';
import { writeFileSync } from 'fs';
const require = createRequire(import.meta.url);
const SPH = require('../src/sph.js');
const [N = 100, H = 0.6, EPS = 0.05, SEED = 1, TEND = 40] = process.argv.slice(2).map(Number);
const COURANT = Number(process.env.ALPHA || 0.4);
const GAMMA = 5 / 3, S0 = -1.2862, G = 1, M = 1, m = M / N, DELTA = 0.3;
const dim = 3;
const NORM = SPH.NORM[3];

// ---- Lane-Emden n = 3/2: perfil de massa para amostrar as posições iniciais ---------------------------
function laneEmden(n = 1.5) {
  const xs = [0], th = [1], mass = [0]; let xi = 1e-6, t = 1 - xi * xi / 6, p = -xi / 3; // t = theta, p = theta'
  const f = (x, t, p) => [p, -Math.pow(Math.max(t, 0), n) - 2 * p / x];
  const dx = 1e-4; let massI = 0;
  while (t > 0) {
    const [k1t, k1p] = f(xi, t, p), [k2t, k2p] = f(xi + dx / 2, t + dx / 2 * k1t, p + dx / 2 * k1p),
      [k3t, k3p] = f(xi + dx / 2, t + dx / 2 * k2t, p + dx / 2 * k2p), [k4t, k4p] = f(xi + dx, t + dx * k3t, p + dx * k3p);
    const tn = t + dx / 6 * (k1t + 2 * k2t + 2 * k3t + k4t), pn = p + dx / 6 * (k1p + 2 * k2p + 2 * k3p + k4p);
    massI += dx * (xi * xi * Math.pow(Math.max(t, 0), n)); xi += dx; t = tn; p = pn;
    xs.push(xi); th.push(Math.max(t, 0)); mass.push(massI);
  }
  const tot = mass[mass.length - 1];
  return { xi1: xi, xs, mass: mass.map(v => v / tot), th };
}
const LE = laneEmden();
function radiusAtMassFraction(u) {
  let lo = 0, hi = LE.mass.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (LE.mass[mid] < u) lo = mid; else hi = mid; }
  const f = (u - LE.mass[lo]) / (LE.mass[hi] - LE.mass[lo] || 1);
  return (LE.xs[lo] + f * (LE.xs[hi] - LE.xs[lo])) / LE.xi1;   // R = 1
}

// ---- Estado -----------------------------------------------------------------------------------------
const rnd = SPH.mulberry32(SEED);
const x = new Float64Array(N), y = new Float64Array(N), z = new Float64Array(N);
const vx = new Float64Array(N), vy = new Float64Array(N), vz = new Float64Array(N);
const ax = new Float64Array(N), ay = new Float64Array(N), az = new Float64Array(N);
const rho = new Float64Array(N), P = new Float64Array(N), c = new Float64Array(N);
const S = new Float64Array(N).fill(S0);
for (let i = 0; i < N; i++) {                      // amostra de Monte Carlo (posições independentes)
  const r = radiusAtMassFraction(rnd()), ct = 2 * rnd() - 1, st = Math.sqrt(1 - ct * ct), ph = 2 * Math.PI * rnd();
  x[i] = r * st * Math.cos(ph); y[i] = r * st * Math.sin(ph); z[i] = r * ct;
}
function recenter() {
  let cx = 0, cy = 0, cz = 0; for (let i = 0; i < N; i++) { cx += x[i]; cy += y[i]; cz += z[i]; }
  cx /= N; cy /= N; cz /= N; for (let i = 0; i < N; i++) { x[i] -= cx; y[i] -= cy; z[i] -= cz; }
}
recenter();

// q(z) da Eq. (12) e potencial par-a-par correspondente (U = -G m^2/h * Phi(z))
const q = u => (105 / 4) * (u ** 3 / 3 - 6 * u ** 5 / 5 + 4 * u ** 6 / 3 - 3 * u ** 7 / 7);
const Gp = u => (105 / 4) * (u ** 2 / 6 - 3 * u ** 4 / 10 + 4 * u ** 5 / 15 - u ** 6 / 14);
const Phi = u => (u >= 1 ? 1 / u : 1 + Gp(1) - Gp(u));
let cmax = 1;

function accel() {                                   // Algoritmo 1, linhas 04-17 (todos os pares, O(N^2))
  const h = H, nW = NORM / h ** 3, nD = nW / h;
  const s = new Float64Array(N), gx = new Float64Array(N), gy = new Float64Array(N), gz = new Float64Array(N);
  const sx = new Float64Array(N), sy = new Float64Array(N), sz = new Float64Array(N);
  for (let j = 0; j < N; j++) {
    let r0 = 0, s0 = 0;
    for (let k = 0; k < N; k++) {
      const dx = x[j] - x[k], dy = y[j] - y[k], dz = z[j] - z[k], r = Math.hypot(dx, dy, dz);
      if (r >= h) continue;
      const zz = r / h, u = 1 - zz, w = nW * (1 + 3 * zz) * u * u * u;
      r0 += w; s0 += S[k] * w;
      if (r > 1e-12) {
        const d = nD * (-12 * zz * u * u) / r;
        gx[j] += d * dx; gy[j] += d * dy; gz[j] += d * dz;
        sx[j] += S[k] * d * dx; sy[j] += S[k] * d * dy; sz[j] += S[k] * d * dz;
      }
    }
    rho[j] = m * r0; s[j] = m * s0;
  }
  cmax = 0;
  for (let j = 0; j < N; j++) {
    P[j] = Math.pow(rho[j], GAMMA) * Math.exp((GAMMA - 1) * s[j] / rho[j]);
    c[j] = Math.sqrt(GAMMA * P[j] / rho[j]); cmax = Math.max(cmax, c[j]);
    const inv = 1 / rho[j], sr = s[j] * inv * inv, A = GAMMA * inv, B = GAMMA - 1;
    const gpx = P[j] * (A * m * gx[j] + B * (m * sx[j] * inv - sr * m * gx[j]));
    const gpy = P[j] * (A * m * gy[j] + B * (m * sy[j] * inv - sr * m * gy[j]));
    const gpz = P[j] * (A * m * gz[j] + B * (m * sz[j] * inv - sr * m * gz[j]));
    ax[j] = -gpx * inv; ay[j] = -gpy * inv; az[j] = -gpz * inv;
  }
  for (let j = 0; j < N; j++) for (let k = 0; k < N; k++) {   // gravidade, Eq. (12)
    if (k === j) continue;
    const dx = x[j] - x[k], dy = y[j] - y[k], dz = z[j] - z[k], r = Math.hypot(dx, dy, dz);
    const f = G * m * q(Math.min(r / H, 1)) / (r * r * r);
    ax[j] -= f * dx; ay[j] -= f * dy; az[j] -= f * dz;
  }
}
const dtNow = () => COURANT * H / cmax;
function energy() {
  let E = 0, K = 0, U = 0, W = 0;
  for (let j = 0; j < N; j++) {
    K += 0.5 * m * (vx[j] ** 2 + vy[j] ** 2 + vz[j] ** 2);
    U += m * P[j] / ((GAMMA - 1) * rho[j]);
    for (let k = j + 1; k < N; k++) W -= G * m * m / H * Phi(Math.hypot(x[j] - x[k], y[j] - y[k], z[j] - z[k]) / H);
  }
  return { E: K + U + W, K, U, W };
}
const rms = () => { let a = 0; for (let j = 0; j < N; j++) a += x[j] ** 2 + y[j] ** 2 + z[j] ** 2; return Math.sqrt(a / N); };

// ---- Fase 1: início calmo (Algoritmo 2): relaxação amortecida por ~5 períodos ---------------------
const T_EXACT = 3.82, nRelax = Number(process.env.RELAX_PERIODS || 5) * T_EXACT;
let t = 0; const rms0 = rms();
while (t < nRelax) {
  accel(); const dt = dtNow(), d1 = 1 + DELTA;
  for (let i = 0; i < N; i++) {
    vx[i] = (vx[i] + dt * ax[i]) / d1; vy[i] = (vy[i] + dt * ay[i]) / d1; vz[i] = (vz[i] + dt * az[i]) / d1;
    x[i] += d1 * dt * vx[i]; y[i] += d1 * dt * vy[i]; z[i] += d1 * dt * vz[i];
  }
  t += dt;
}
vx.fill(0); vy.fill(0); vz.fill(0); recenter();
accel(); const rmsEq = rms(); const rhoC = Math.max(...rho); const eqE = energy(); const virial = 2 * eqE.U + eqE.W;

// ---- Fase 2: perturbação homóloga e integração (Algoritmo 1, leapfrog) -------------------------------
for (let i = 0; i < N; i++) { x[i] *= 1 + EPS; y[i] *= 1 + EPS; z[i] *= 1 + EPS; }
accel(); { const dt = dtNow(); for (let i = 0; i < N; i++) { vx[i] += 0.5 * dt * ax[i]; vy[i] += 0.5 * dt * ay[i]; vz[i] += 0.5 * dt * az[i]; } }
const rows = []; t = 0; const tStart = performance.now(); const e0 = (accel(), energy()); let maxVr = 0;
while (t < TEND) {
  accel(); const dt = dtNow();
  for (let i = 0; i < N; i++) {
    vx[i] += dt * ax[i]; vy[i] += dt * ay[i]; vz[i] += dt * az[i];
    x[i] += dt * vx[i]; y[i] += dt * vy[i]; z[i] += dt * vz[i];
  }
  t += dt; rows.push([t, rms(), energy().E]);
}
// períodos: máximos e mínimos do raio quadrático médio, com interpolação parabólica
function extrema(sign) {
  const out = [];
  for (let i = 1; i < rows.length - 1; i++) {
    const a = sign * rows[i - 1][1], b = sign * rows[i][1], cc = sign * rows[i + 1][1];
    if (b > a && b >= cc) { const den = a - 2 * b + cc, off = den ? 0.5 * (a - cc) / den : 0; out.push(rows[i][0] + off * (rows[i + 1][0] - rows[i - 1][0]) / 2); }
  }
  return out;
}
const spacing = e => e.slice(1).map((v, i) => v - e[i]);
const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
const TWIN = Number(process.env.TWIN || 20);   // janela inicial usada na medida do período (antes da deriva secular)
const inWin = e => e.filter(v => v <= TWIN);
const pk = spacing(inWin(extrema(+1))), mn = spacing(inWin(extrema(-1)));
const periods = pk.concat(mn);
const msPorPasso = (performance.now() - tStart) / rows.length;
const E1 = (accel(), energy());
const res = {
  N, h: H, eps: EPS, seed: SEED, gamma: GAMMA, S: S0,
  rmsInicialAleatorio: rms0, rmsEquilibrio: rmsEq, virial2U_mais_W: virial, U_equilibrio: eqE.U, W_equilibrio: eqE.W, rhoCentralEquilibrio: rhoC,
  periodoMedio: periods.length ? mean(periods) : null, periodoPicos: pk.length ? mean(pk) : null, periodoVales: mn.length ? mean(mn) : null,
  nPeriodosMedidos: periods.length, janelaT: TWIN, periodoLucy: 3.40, periodoExato: T_EXACT,
  rmsMin: Math.min(...rows.map(r => r[1])), rmsMax: Math.max(...rows.map(r => r[1])),
  rmsUltimoQuartoMin: Math.min(...rows.slice(Math.floor(rows.length * 0.75)).map(r => r[1])),
  rmsUltimoQuartoMax: Math.max(...rows.slice(Math.floor(rows.length * 0.75)).map(r => r[1])),
  E0: e0.E, E1: E1.E, dE: (E1.E - e0.E) / Math.abs(e0.E), passos: rows.length, msPorPasso, tfim: t
};
console.log(JSON.stringify(res, null, 2));
writeFileSync(new URL(`./pulsacao_N${N}_h${H}.csv`, import.meta.url), 't,rms,E\n' + rows.map(r => r.join(',')).join('\n') + '\n');
