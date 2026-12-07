# Simulação interativa de SPH

Página web que roda, no navegador, o algoritmo do artigo "O Método SPH em Perspectiva" (esquema adiabático de Lucy, 1977) em 2D, com parâmetros ajustáveis.

## Como usar

- **Abrir:** dê duplo clique em `index.html`. Não há build, servidor nem instalação.
- **Testar o núcleo:** `node test/test.mjs` (Node 18 ou superior, sem dependências).
- **Publicar:** copie a pasta para qualquer hospedagem estática (GitHub Pages, por exemplo).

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
- Autogravidade (Eqs. 12 do artigo) e 3D. O caso de validação do artigo (politrópica n = 3/2, pulsação) é 3D e autogravitante; ele pertence à Parte III e não está nesta página.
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

## Próximos passos

1. Revisar parâmetros e cores com você olhando a página rodando.
2. Gravar o vídeo da Parte III (até 2 min) a partir da própria página.
3. Escrever a implementação de validação (3D, autogravitante) como script à parte, citando o repositório no artigo.
4. Criar o repositório Git e preencher `[A PREENCHER]` na Seção 5 do artigo.
