# pore.

Espaço de notas minimalista e monocromático (tema claro e escuro) construído com React, TypeScript e Vite, voltado para foco, organização de projetos, cofre de prompts e acompanhamento diário de treinos e rotinas — com sistema de movimento fluido estilo **HyperOS** e empacotamento nativo para **Desktop Windows (`Pore.exe`)**.

## Funcionalidades principais

- **Fluidez & Física estilo HyperOS**: curvas de mola e amortecimento crítico, superfícies acrílicas monocromáticas com desfoque gaussiano (`backdrop-filter`), pílula deslizante nos controles segmentados, acordeões contínuos na barra lateral e blocos de prompt, animações de entrada e saída interrompíveis, resposta tátil ao clique/arraste, transição circular de tema via *View Transitions API* e *bottom sheets* com gesto lateral no mobile (`prefers-reduced-motion` respeitado).
- **Organização do espaço**: pastas de projeto, subpastas, categorias, arrastar e soltar, arquivamento com restauração, **Lixeira com retenção de 30 dias** e seleção em lote.
- **Notas em blocos + Markdown**: edição por blocos arrastáveis com **Desfazer/Refazer (`Ctrl+Z` / `Ctrl+Shift+Z`)**, comandos `/`, **Templates rápidos** (Diário de Foco, Ata de Reunião, Spec de Projeto, Pack de Prompts, Estudo e Treino), **Sumário flutuante (`Ctrl+Shift+O`)**, **Localizar e Substituir na nota (`Ctrl+F` / `Ctrl+H`)**, **Histórico local de versões (`Ctrl+Shift+H`)**, tabelas, código, post-its, mídia, anexos, links internos (`[[Nome da página]]`) com atualização ao renomear e backlinks (**Mencionada em**).
- **Busca inteligente e Tags**: pesquisa sem distinção de acentos com trechos destacados na barra lateral e no `Ctrl+K`, além de filtro unificado por `#tags` (incluindo tags do Cofre de Prompts).
- **Cofre de Prompts e Segurança**: blocos de prompt expansíveis com variáveis `{{...}}` preenchíveis (**Copiar pronto**), proteção de páginas, subpáginas, mídias e snapshots de versão com **PIN de 4/6 dígitos ou senha** (Web Crypto PBKDF2 600k + AES-GCM 256-bit), *rate limiting*, opção de ocultar título/ícone, trava automática configurável, trava ao ocultar a aba, sanitização de SVG, proteção contra *zip bomb* e **CSP** em produção.
- **Páginas especializadas**: **Meu Dia (`Alt+H`)**, **Treinos & Rotina**, **Agenda**, **Quadro Kanban**, **Matriz de Foco**, **Checklist**, **Feed de Notas** e **Quadro Infinito**.
- **Início & Web + Navegador Integrado (WebView2)**: tela inicial padrão focada na web (`Início & Web`), múltiplas abas Chromium reais isoladas em `desktop/PoreDesktop.cs` (`IsWebMessageEnabled = false` nos sites externos), buscador padrão configurável (DuckDuckGo, Google, Bing, Brave, Startpage, Ecosia, Wikipedia, OpenAlex), Modo Leitor limpo, captura para nota Markdown, barra e pastas de favoritos, histórico com Modo Privado, prevenção de rastreamento, extensões MV3 locais/Web Store e **Gerenciador de Abas (`Ctrl+Shift+A`)** com abas fixadas, grupos por cor, controle de áudio, arrastar para reordenar, limpeza de duplicadas, exportação de sessão e reabertura de abas fechadas (`Ctrl+Shift+T`). Atalhos estilo Google Chrome (`Ctrl+T`, `Ctrl+W`, `Ctrl+Shift+T`, `Ctrl+Shift+A`, `Ctrl+Tab`, `Ctrl+1..9`, `Ctrl+L`, `Ctrl+D`, `Ctrl+H`, `Alt+←/→`, `Ctrl+R`/`F5`) capturados inclusive dentro de sites externos via `AcceleratorKeyPressed`.
- **Assistente de Escrita Proativo (estilo QuillBot)**: sublinhado em tempo real para ortografia, gramática e estilo com popover de correção em 1 clique tanto nas notas do `pore.` (`src/components/ProactiveWritingOverlay.tsx` + `src/lib/writingAssistant.ts`) quanto em campos de texto de sites externos (WhatsApp Web, Discord, etc.) via extensão nativa `desktop/extensions/pore-assistant`.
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
