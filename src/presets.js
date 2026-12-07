/* presets.js — condições iniciais. Cada preset recebe o espaçamento d e devolve partículas + parâmetros. */
(function (root) {
  'use strict';
  const L = (x0, y0, w, h, d, extra) =>
    root.SPH.lattice(x0, y0, w, h, d, 0.02, 7).map(q => Object.assign(q, extra));

  root.PRESETS = [
    {
      id: 'queda', name: 'Bloco de gás em queda',
      desc: 'Um bloco de gás cai sob gravidade uniforme e se espalha ao bater no chão.',
      params: { g: 2 },
      build: d => L(0.35, 0.5, 0.3, 0.4, d, { c0: 1.2 })
    },
    {
      id: 'colapso', name: 'Coluna que colapsa',
      desc: 'Coluna de gás encostada na parede esquerda, solta sob gravidade.',
      params: { g: 2 },
      build: d => L(0.02, 0.02, 0.28, 0.6, d, { c0: 1.2 })
    },
    {
      id: 'expansao', name: 'Expansão de uma nuvem',
      desc: 'Nuvem sem gravidade: a pressão a expande até as paredes.',
      params: { g: 0 },
      build: d => L(0.4, 0.4, 0.2, 0.2, d, { c0: 4 })
    },
    {
      id: 'colisao', name: 'Colisão de duas nuvens',
      desc: 'Duas nuvens avançam uma contra a outra, sem gravidade.',
      params: { g: 0 },
      build: d => L(0.1, 0.4, 0.2, 0.2, d, { c0: 4, vx: 1.5 }).concat(L(0.7, 0.4, 0.2, 0.2, d, { c0: 4, vx: -1.5 }))
    },
    {
      id: 'entropias', name: 'Duas entropias (tubo de choque)',
      desc: 'Metade esquerda quente (c0 alto) e direita fria (c0 baixo); a entropia S viaja com cada partícula.',
      params: { g: 0 },
      build: d => L(0.05, 0.3, 0.45, 0.4, d, { c0: 8 }).concat(L(0.5, 0.3, 0.45, 0.4, d, { c0: 3 }))
    }
  ];
})(typeof self !== 'undefined' ? self : this);
