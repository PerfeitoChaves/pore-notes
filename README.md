# pore.

Espaço de notas minimalista e monocromático (tema claro e escuro) construído com React, TypeScript e Vite, voltado para foco, organização de projetos, cofre de prompts e acompanhamento diário de treinos e rotinas — com sistema de movimento fluido estilo **HyperOS** e empacotamento nativo para **Desktop Windows (`Pore.exe`)**.

## Funcionalidades principais

- **Fluidez & Física estilo HyperOS**: curvas de mola e amortecimento crítico, superfícies acrílicas monocromáticas com desfoque gaussiano (`backdrop-filter`), pílula deslizante nos controles segmentados, acordeões contínuos na barra lateral e blocos de prompt, animações de entrada e saída interrompíveis, resposta tátil ao clique/arraste, transição circular de tema via *View Transitions API* e *bottom sheets* com gesto lateral no mobile (`prefers-reduced-motion` respeitado).
- **Organização do espaço**: pastas de projeto, subpastas, categorias, arrastar e soltar, arquivamento com restauração, **Lixeira com retenção de 30 dias** e seleção em lote.
- **Notas em blocos + Markdown**: edição por blocos arrastáveis com **Desfazer/Refazer (`Ctrl+Z` / `Ctrl+Shift+Z`)**, comandos `/`, **Templates rápidos** (Diário de Foco, Ata de Reunião, Spec de Projeto, Pack de Prompts, Estudo e Treino), **Sumário flutuante (`Ctrl+Shift+O`)**, **Localizar e Substituir na nota (`Ctrl+F` / `Ctrl+H`)**, **Histórico local de versões (`Ctrl+Shift+H`)**, tabelas, código, post-its, mídia, anexos, links internos (`[[Nome da página]]`) com atualização ao renomear e backlinks (**Mencionada em**).
- **Busca inteligente e Tags**: pesquisa sem distinção de acentos com trechos destacados na barra lateral e no `Ctrl+K`, além de filtro unificado por `#tags` (incluindo tags do Cofre de Prompts).
- **Cofre de Prompts e Segurança**: blocos de prompt expansíveis com variáveis `{{...}}` preenchíveis (**Copiar pronto**), proteção de páginas, subpáginas, mídias e snapshots de versão com **PIN de 4/6 dígitos ou senha** (Web Crypto PBKDF2 600k + AES-GCM 256-bit), *rate limiting*, opção de ocultar título/ícone, trava automática configurável, trava ao ocultar a aba, sanitização de SVG, proteção contra *zip bomb* e **CSP** em produção.
- **Calendário (`Alt+C`)**: visões Dia, 4 dias, Semana, Mês e Agenda; eventos, tarefas e eventos de dia inteiro, com repetição diária, em dias úteis, semanal, mensal (dia ou "2ª terça"), trimestral, semestral, anual ou personalizada; arrastar para mudar dia e horário, puxar a borda para mudar a duração; cada evento tem capa, pessoas (contatos com e-mail e telefone), cor livre, local com sugestões automáticas e link para o mapa, link com prévia e descrição; várias agendas com cores; mostra também os eventos das páginas **Agenda** e os hábitos das páginas **Treinos & Rotina**, que podem ser marcados como feitos ali mesmo.
- **Páginas especializadas**: **Meu Dia (`Alt+H`)**, **Treinos & Rotina**, **Agenda**, **Quadro Kanban**, **Matriz de Foco**, **Checklist**, **Feed de Notas** e **Quadro Infinito**.
- **Prévia de links**: cole uma URL numa linha vazia e ela vira um cartão com título, descrição, imagem e ícone do site (buscados sozinhos e guardados na nota); URLs soltas no texto viram links, e passar o mouse sobre qualquer link mostra uma prévia flutuante. A busca roda no servidor local (`/__pore_web/preview`, só endereços públicos) e fica em cache no aparelho.
- **Assistente de Escrita Proativo (estilo QuillBot)**: sublinhado em tempo real para ortografia, gramática e estilo com popover de correção em 1 clique nas notas do `pore.` (`src/components/ProactiveWritingOverlay.tsx` + `src/lib/writingAssistant.ts`).
- **Desktop Nativo, Pasta Local & Backup**: inicialização leve com *code-splitting*, espelhamento automático para pasta local no PC (`Ctrl+Shift+S`, `.md` + JSON), backups em `.json`, `.zip` com mídias ou `.pore` criptografado com senha, e modo leitura sincronizado para segunda aba.

## Executar como software instalado no Windows (Desktop)

```bash
npm install
npm run desktop:build
npm run desktop:start
```

- O build gera o executável nativo `Pore.exe` na raiz do projeto (abre em janela dedicada isolada sem barra do navegador e encerra o servidor local automaticamente ao fechar).
- Para criar atalhos na **Área de Trabalho** e no **Menu Iniciar**:

```bash
npm run desktop:shortcut
```

## Desenvolvimento web e build

```bash
npm run dev
npm run build
```
