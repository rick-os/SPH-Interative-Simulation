// Testes do núcleo: node test/test.mjs
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const SPH = require('../src/sph.js');
globalThis.self = globalThis; globalThis.SPH = SPH;
require('../src/presets.js');
let fails = 0;
const ok = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra ? '  ' + extra : '')); if (!cond) fails++; };
const near = (a, b, tol) => Math.abs(a - b) <= tol;

// 1) Normalização do kernel de Lucy (Eq. 6) em 1D, 2D e 3D
for (const dim of [1, 2, 3]) {
  const h = 0.7, N = 200000; let s = 0;
  for (let i = 0; i < N; i++) {
    const r = (i + 0.5) * h / N;
    const area = dim === 1 ? 2 : dim === 2 ? 2 * Math.PI * r : 4 * Math.PI * r * r;
    s += SPH.kernelW(r, h, dim) * area * (h / N);
  }
  ok(`kernel normalizado, dim=${dim}`, near(s, 1, 1e-4), `integral=${s.toFixed(6)}`);
}

// 2) Exemplo de três partículas do artigo (Seção 4.3, Tabela 1): kernel 3D, h=1, m=1, gamma=5/3, S=0
{
  const sim = new SPH.Simulation({ dim: 3, h: 1, m: 1, gamma: 5 / 3, g: 0, walls: false, visc: 0, useGrid: false });
  sim.setParticles([{ x: 0, y: 0, S: 0 }, { x: 0.5, y: 0, S: 0 }, { x: 1, y: 0, S: 0 }]);
  sim.computeAccel();
  const exp = { rho: [2.7417, 3.3945, 2.7417], P: [5.3707, 7.6669, 5.3707], a: [-3.7312, 0, 3.7312], c: [1.8069, 1.9402, 1.8069] };
  for (let j = 0; j < 3; j++) {
    ok(`artigo Tabela 1, j=${j + 1}`, near(sim.rho[j], exp.rho[j], 5e-4) && near(sim.P[j], exp.P[j], 5e-4) &&
      near(sim.ax[j], exp.a[j], 5e-4) && near(sim.c[j], exp.c[j], 5e-4),
      `rho=${sim.rho[j].toFixed(4)} P=${sim.P[j].toFixed(4)} a=${sim.ax[j].toFixed(4)} c=${sim.c[j].toFixed(4)}`);
  }
  ok('artigo: dt = 0,4 h/cmax ≈ 0,206', near(0.4 * 1 / sim.cmax, 0.2062, 5e-4), `dt=${(0.4 / sim.cmax).toFixed(4)}`);
}

// 3) Grade e todos-os-pares dão a mesma aceleração (e a grade testa menos pares)
{
  const d = 0.025;
  const parts = PRESETS[0].build(d);
  const mk = useGrid => {
    const s = new SPH.Simulation({ h: 3 * d, m: d * d, useGrid, gamma: 5 / 3 });
    s.setParticles(parts.map(p => ({ ...p })));
    s.computeAccel(); return s;
  };
  const a = mk(true), b = mk(false);
  let maxd = 0;
  for (let i = 0; i < a.n; i++) maxd = Math.max(maxd, Math.abs(a.ax[i] - b.ax[i]), Math.abs(a.ay[i] - b.ay[i]));
  ok('grade == todos os pares', maxd < 1e-9, `max|Δa|=${maxd.toExponential(2)}`);
  ok('grade testa menos pares', a.lastPairs < b.lastPairs / 3, `grade=${a.lastPairs}, todos=${b.lastPairs}, N=${a.n}`);
}

// 4) Estabilidade: roda cada preset por 2 s simulados
for (const P of PRESETS) {
  const d = 0.025;
  const sim = new SPH.Simulation(Object.assign({ h: 3 * d, m: d * d, gamma: 5 / 3 }, P.params));
  sim.setParticles(P.build(d));
  sim.startLeapfrog();
  sim.computeAccel(); const E0 = sim.energy();
  let bad = false, steps = 0;
  while (sim.t < 2 && steps < 200000) {
    sim.step(); steps++;
    if (!isFinite(sim.px[0]) || !isFinite(sim.cmax)) { bad = true; break; }
  }
  sim.computeAccel();
  let inside = true;
  for (let i = 0; i < sim.n; i++) if (sim.px[i] < 0 || sim.px[i] > 1 || sim.py[i] < 0 || sim.py[i] > 1) inside = false;
  const E1 = sim.energy();
  ok(`preset "${P.name}" estável (N=${sim.n}, ${steps} passos)`, !bad && inside && steps < 200000,
    `ΔE/E0=${((E1 - E0) / Math.abs(E0) * 100).toFixed(1)}%  vmax=${sim.maxSpeed().toFixed(2)}`);
}

// 5) Sem viscosidade nem paredes ativas, a energia varia pouco num intervalo curto (expansão)
{
  const d = 0.025, P = PRESETS[2];
  const sim = new SPH.Simulation(Object.assign({ h: 3 * d, m: d * d, gamma: 5 / 3, visc: 0 }, P.params));
  sim.setParticles(P.build(d)); sim.startLeapfrog();
  sim.computeAccel(); const E0 = sim.energy();
  while (sim.t < 0.06) sim.step();
  sim.computeAccel(); const E1 = sim.energy();
  ok('energia ≈ conservada (visc=0, t<0,06, antes de a nuvem ficar rarefeita)', Math.abs((E1 - E0) / E0) < 0.05, `ΔE/E0=${((E1 - E0) / E0 * 100).toFixed(2)}%`);
}
console.log(fails ? `\n${fails} falha(s)` : '\ntodos os testes passaram');
process.exit(fails ? 1 : 0);
