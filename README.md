# Simulação interativa de SPH

- Página: https://rick-os.github.io/SPH-Interative-Simulation/
- Repositório: https://github.com/rick-os/SPH-Interative-Simulation

Página web que roda, no navegador, o algoritmo do artigo "O Método SPH em Perspectiva" (esquema adiabático de Lucy, 1977) em 2D, com parâmetros ajustáveis.

## Como usar

- **Abrir:** dê duplo clique em `index.html`. Não há build, servidor nem instalação.
- **Testar o núcleo:** `node test/test.mjs` (Node 18 ou superior, sem dependências).
- **Reproduzir a validação do artigo:** `ALPHA=0.2 node validation/pulsation3d.mjs 100 0.6 0.05 1 40` (argumentos: N, h, ε, semente, t final; gera `validation/pulsacao_N100_h0.6.csv`).
- **Publicar:** a página é estática. No GitHub Pages, aponte a publicação para a raiz do ramo principal (`index.html` fica na raiz do repositório).

## Decisão de stack

HTML + CSS + JavaScript puro, com `<canvas>` 2D e scripts clássicos (sem módulos).

| Critério | Escolha | Motivo |
|---|---|---|
| Linguagem | JavaScript | Roda em qualquer navegador; a simulação e a interface ficam na mesma linguagem |
| Framework | nenhum | "Keep It Simple": três arquivos de código, legíveis do início ao fim |
| Build | nenhum | Sem Node, npm ou bundler para quem for editar |
| Desenho | Canvas 2D | Suficiente para centenas de partículas (WebGL só se N passar de ~5 mil) |
| Scripts | clássicos, não `import` | Módulos ES exigem servidor local; assim `index.html` abre direto do disco |
| Testes | Node puro | O núcleo não toca o DOM e roda igual no Node e no navegador |

Descartados: Python + WebAssembly/Pyodide (carregamento pesado), React/Vite (build desnecessário), WebGL (complexidade sem ganho na escala do trabalho).

## Escopo

**Dentro (versão 1):**
- Gás em 2D numa caixa 1 × 1, kernel de Lucy, entropia por partícula, passo de Courant, leapfrog e início calmo.
- Cinco cenários, controles ao vivo, interação com o mouse (empurrar; Shift atrai).
- Cores por velocidade, densidade, pressão ou entropia.
- Contadores: tempo, Δt, vizinhas por partícula, pares testados por passo, ms por passo, variação da energia.
- Destaque do raio de suporte e das vizinhas da partícula sob o mouse.
- Chave que liga/desliga a busca de vizinhos, para mostrar o custo O(N²) de 1977.

**Fora (versão 1):**
- Autogravidade (Eq. 12 do artigo) e 3D na página. O caso de validação (politrópica n = 3/2, pulsação) é 3D e autogravitante, e roda no script `validation/pulsation3d.mjs`.
- Tensão superficial, incompressibilidade (WCSPH/PCISPH), fronteiras sólidas além do espelhamento.
- Salvar/carregar estado, gravação de vídeo (use a gravação de tela do sistema, até 2 min).

## Estrutura

```
index.html        página, painel e texto "O que a simulação calcula"
style.css         estilo mínimo, claro e escuro
src/sph.js        núcleo físico (sem DOM): kernel, vizinhas, densidade, forças, passo
src/presets.js    condições iniciais dos cenários
src/main.js       controles (array CONTROLS), mouse, desenho e laço de animação
test/test.mjs     testes do núcleo
validation/       script 3D da pulsação (Lucy 1977), CSVs e resultados em JSON por semente
artigo/           artigo em LaTeX (main.tex) e PDF
```

Para adicionar um **parâmetro**: acrescente um objeto em `CONTROLS` (`main.js`) e o campo em `sim.params` (`sph.js`). Para adicionar um **cenário**: acrescente um objeto em `presets.js`.

## Correspondência com o artigo

| No artigo | No código (`sph.js`) |
|---|---|
| Eq. (6), kernel de Lucy | `kernelW`, `kernelDW`, `NORM` (em 2D: 5/(πh²)) |
| Algoritmo 1, linhas 05-08 (somas do kernel) | `computeAccel`, primeiro laço |
| Eq. (11) e linhas 11-14 (P, c, ∇P) | `computeAccel`, segundo e terceiro laços |
| Linha 16 (aceleração) | `computeAccel` (gravidade uniforme no lugar da gravidade entre partículas) |
| Eq. (15), passo de Courant | `timestep` |
| Eq. (14), leapfrog | `step`, `startLeapfrog` |
| Algoritmo 2, início calmo | `step` com `relax = true` |

O script `validation/pulsation3d.mjs` usa a gravidade da Eq. (12) em 3D e todos os pares, e produz os resultados da Seção 5 do artigo.

O teste 2 de `test/test.mjs` roda o exemplo de três partículas da Seção 4.3 (kernel 3D, h = 1) e confere ρ, P, a e c com a Tabela 1 do artigo.

## O que não é de 1977

Está marcado no código com `[POST-1977]`:
- busca de vizinhos por grade (o artigo, Seção 4.4, observa que ela não aparece nos trabalhos de 1977);
- paredes por partículas-fantasma espelhadas;
- viscosidade artificial par-a-par, no lugar da Eq. (13) de Lucy. A forma de Lucy exige ∇·u, e a forma par-a-par é a usual na literatura posterior. **Verifique a fonte antes de citá-la no artigo.**

## Limitações conhecidas

- **Gás, não líquido:** sem coesão, a nuvem se espalha até as paredes. Com velocidade do som alta frente à gravidade, o gás ocupa a caixa quase uniformemente.
- **Energia:** a força −∇P/ρ não vem de um lagrangiano, então a energia não se conserva exatamente. Com viscosidade 0 e nuvem densa, o teste mostra variação menor que 0,1% em t = 0,06. Com a viscosidade ligada, parte da energia vira calor que o código não contabiliza. Isso ilustra o ponto da Seção 6 do artigo sobre os esquemas originais.
- **Nuvem rarefeita:** quando o espaçamento passa de h, o estimador de densidade degenera (poucas vizinhas), como Lucy relata para poucas partículas.
- **Passo único do mouse:** a força é aplicada por passo, então depende do valor de Δt escolhido.

## Resultados da validação (resumo)

Politrópica n = 3/2, N = 100, h = 0,6, γ = 5/3, S = −1,2862, G = M = R = 1, α = 0,2, perturbação homóloga ε = 0,05, cinco sementes:

| Grandeza | Valor |
|---|---|
| Período médio (t ≤ 20) | 3,345 (desvio 0,013), contra 3,40 de Lucy e 3,82 exato |
| Variação da energia em t = 40 | 0,47% a 0,63% |
| R_rms do equilíbrio relaxado | 0,486 (modelo exato: 0,554) |
| Tempo por passo (N = 100, Node.js 22) | ≈ 2,4 ms |

Depois de t ≈ 15 o raio médio deriva (até ≈ 0,66 em t = 40), inclusive sem perturbação. A causa não foi investigada. Com N = 40 o período é 2,94 e a pulsação não se perde até t = 40, diferente do que Lucy relata.

## Próximos passos

1. Investigar a deriva do raio médio (por exemplo, forma simétrica da força de pressão, outras sementes e valores de h).
2. Gravar o vídeo da Parte III (até 2 min) a partir da própria página.
3. Incluir autogravitação (Eq. 12) na página interativa.
