# pore.

Espaço de notas minimalista e monocromático (tema claro e escuro) construído com React, TypeScript e Vite, voltado para foco, organização de projetos, cofre de prompts e acompanhamento diário de treinos e rotinas.

## Funcionalidades principais

- **Organização do espaço**: pastas de projeto, subpastas, categorias, arrastar e soltar, arquivamento com restauração e seleção em lote.
- **Notas em blocos + Markdown**: edição por blocos arrastáveis, comandos `/`, tabelas, código, post-its, mídia, anexos, links internos (`[[Nome da página]]`) com autocompletar e seção de backlinks (**Mencionada em**).
- **Cofre de Prompts e Segurança por PIN**: blocos de prompt expansíveis com variáveis `{{...}}` preenchíveis (**Copiar pronto**), seleção de modelo, tags e contador de tokens/caracteres; proteção de páginas e subpáginas com PIN de 4 dígitos (Web Crypto PBKDF2 + AES-GCM), trava imediata e trava automática configurável por inatividade (`Off`, `5m`, `15m`, `30m`).
- **Páginas especializadas**:
  - **Meu Dia (`Alt+H`)**: painel diário unificado com compromissos da Agenda, rotinas e check-in de treino, tarefas de foco imediato (`Fazer agora`) e destaques de Checklist/Kanban.
  - **Treinos & Rotina**: acompanhamento por pilares (`Academia`, `Estudo`, `Trabalho`, `Lazer`), visão simplificada (**Check-in**) e visão completa (**Detalhado** com séries, cargas, última carga, detecção de PR, meta semanal, duração da sessão e cronômetro de descanso com bipe opcional).
  - **Agenda**, **Quadro Kanban**, **Matriz de Foco**, **Checklist**, **Feed de Notas** (canais em bloco contínuo) e **Quadro Infinito** (canvas com pan/zoom).
- **Backup & PWA**: exportação/importação completa do espaço em `.json` (redigindo notas trancadas por PIN) e suporte a instalação como aplicativo (PWA) com cache offline em produção.

## Executar localmente

```bash
npm install
npm run dev
```

## Build de produção

```bash
npm run build
npm run preview
```

## App para Windows (.exe)

O pore. também roda como aplicativo de desktop (Electron), sem navegador nem servidor:

```bash
npm run desktop        # abre o app a partir do build atual
npm run desktop:dist   # gera o instalador em release/pore Setup <versão>.exe
```

- As notas do app ficam no perfil dele (`%APPDATA%\pore`), separadas das do navegador. Para levar notas de um para o outro, use **Exportar/Importar backup**.
- Links abrem no navegador padrão, e só uma instância do app roda por vez.
- O instalador não é assinado: na primeira execução o Windows pode mostrar "O Windows protegeu o computador". Clique em **Mais informações → Executar assim mesmo**.
