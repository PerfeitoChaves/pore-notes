import type { Note, WorkspaceStructure } from '../types/note';

function toIsoDateOffset(offsetDays = 0): string {
  const date = new Date(Date.now() + offsetDays * 86_400_000);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Generates initial sample notes and smart project folders/categories
 * when local storage has no saved notes key yet.
 */
export function createSeedWorkspace(): {
  notes: Note[];
  structure: WorkspaceStructure;
} {
  const now = Date.now();
  const today = toIsoDateOffset(0);
  const tomorrow = toIsoDateOffset(1);

  const structure: WorkspaceStructure = {
    folders: [
      {
        id: 'ws-folder-casa',
        name: 'Casa',
        parentId: null,
        collapsed: false,
        createdAt: now - 1000 * 60 * 60 * 4,
      },
    ],
    categories: [
      {
        id: 'ws-cat-casa-rotina',
        name: 'Rotina & Trabalho',
        folderId: 'ws-folder-casa',
        collapsed: false,
        createdAt: now - 1000 * 60 * 60 * 4,
      },
      {
        id: 'ws-cat-casa-listas',
        name: 'Listas & Notas',
        folderId: 'ws-folder-casa',
        collapsed: false,
        createdAt: now - 1000 * 60 * 60 * 4,
      },
    ],
  };

  const notes: Note[] = [
    {
      id: 'pore-welcome',
      title: 'Bem-vindo ao pore.',
      icon: ':icon:sparkles:',
      pinned: true,
      parentId: null,
      folderId: null,
      categoryId: null,
      createdAt: now - 1000 * 60 * 60 * 3,
      updatedAt: now - 1000 * 60 * 4,
      content: `Um espaço silencioso para pensar, escrever e organizar ideias com velocidade. :anim:2728:✨:

Aqui você combina escrita pura com recursos ricos: ==grifar==, ::marcar::, ++sublinhar++ e !!destacar!! sem poluição visual.

:::destaque
Crie **pastas/projetos** e **categorias** direto na barra lateral para reunir Agenda, Kanban, Checklist e notas de texto livre no mesmo lugar.
:::

## Lista de tarefas

- [x] Experimentar ++sublinhado++, ==[amarelo]grifado== e ::marcador::
- [ ] Arrastar uma linha pela alça \`⋮⋮\` ou selecionar várias linhas no gutter
- [ ] Explorar o projeto de exemplo **Casa** na barra lateral

:::postit[amarelo] Lembrete rápido
Este é um post-it editável direto na página. Você pode trocar a cor pelas bolinhas no canto e escrever anotações soltas.
:::

## Tabela de atalhos

| Ação | Sintaxe / Atalho | Onde funciona |
| :--- | :--- | :--- |
| Paleta de comandos | \`Ctrl+K\` | Global |
| Grifar / Marcar / Sublinhar | \`==texto==\`, \`::texto::\`, \`++texto++\` | Linha e leitura |
| Bloco de comando | \`/\` no início da linha | Editor em blocos |
| Sublinhar seleção | \`Ctrl+U\` | Texto selecionado |

\`\`\`typescript
// Bloco de código com realce leve e cópia em um clique
export function focar(ideia: string): string {
  return \`pore. → \${ideia.trim()}\`;
}
\`\`\`

[[subpage:pore-subpage-demo]]

#minimalismo #guia`,
    },
    {
      id: 'pore-subpage-demo',
      title: 'Guia de sintaxe e mídia',
      icon: ':icon:doc:',
      pinned: false,
      parentId: 'pore-welcome',
      folderId: null,
      categoryId: null,
      createdAt: now - 1000 * 60 * 60 * 2,
      updatedAt: now - 1000 * 60 * 15,
      content: `Esta é uma **subpágina** ligada à nota principal. Use os breadcrumbs no topo para voltar rápido.

Você também pode variar {size:lg}tamanhos inline{/size} ou alternar {font:hand}fontes pontuais{/font} sem sair do texto.

Emojis animados: :anim:1f525:🔥: :anim:1f680:🚀: :anim:1f4a1:💡:

#guia #sintaxe`,
    },
    {
      id: 'pore-casa-agenda',
      title: 'Agenda da Casa',
      pageType: 'agenda',
      pinned: false,
      parentId: null,
      folderId: 'ws-folder-casa',
      categoryId: 'ws-cat-casa-rotina',
      createdAt: now - 1000 * 60 * 60 * 2,
      updatedAt: now - 1000 * 60 * 20,
      content: JSON.stringify({
        events: [
          {
            id: 'evt-casa-1',
            date: today,
            startTime: '09:00',
            endTime: '10:00',
            title: 'Revisar contas e manutenção',
            tag: 'Pessoal',
            done: false,
          },
          {
            id: 'evt-casa-2',
            date: tomorrow,
            startTime: '14:30',
            endTime: '15:30',
            title: 'Receber entrega no escritório',
            tag: 'Entrega',
            done: false,
          },
        ],
      }),
    },
    {
      id: 'pore-casa-kanban',
      title: 'Kanban de Trabalho',
      pageType: 'kanban',
      pinned: false,
      parentId: null,
      folderId: 'ws-folder-casa',
      categoryId: 'ws-cat-casa-rotina',
      createdAt: now - 1000 * 60 * 60 * 2,
      updatedAt: now - 1000 * 60 * 25,
      content: JSON.stringify({
        columns: [
          {
            id: 'backlog',
            title: 'Backlog',
            cards: [
              {
                id: 'crd-casa-1',
                title: 'Organizar bancada do escritório',
                priority: 'medium',
                tag: 'Casa',
              },
            ],
          },
          {
            id: 'doing',
            title: 'Em progresso',
            cards: [
              {
                id: 'crd-casa-2',
                title: 'Configurar backup local',
                priority: 'high',
                tag: 'Tech',
              },
            ],
          },
          {
            id: 'done',
            title: 'Concluído',
            cards: [
              {
                id: 'crd-casa-3',
                title: 'Definir orçamento mensal',
                priority: 'low',
                tag: 'Finanças',
              },
            ],
          },
        ],
      }),
    },
    {
      id: 'pore-casa-checklist',
      title: 'Checklist da Casa',
      pageType: 'checklist',
      pinned: false,
      parentId: null,
      folderId: 'ws-folder-casa',
      categoryId: 'ws-cat-casa-listas',
      createdAt: now - 1000 * 60 * 60 * 2,
      updatedAt: now - 1000 * 60 * 30,
      content: JSON.stringify({
        sections: [
          {
            id: 'sec-casa-1',
            title: 'Semana',
            items: [
              { id: 'chk-casa-1', text: 'Separar itens de mercado', done: true },
              { id: 'chk-casa-2', text: 'Conferir lâmpadas da sala', done: false },
            ],
          },
        ],
      }),
    },
    {
      id: 'pore-casa-notas',
      title: 'Anotações da Casa',
      pageType: 'note',
      pinned: false,
      parentId: null,
      folderId: 'ws-folder-casa',
      categoryId: 'ws-cat-casa-listas',
      createdAt: now - 1000 * 60 * 60 * 2,
      updatedAt: now - 1000 * 60 * 35,
      content: `Textos puros, medidas e contatos úteis reunidos dentro do projeto **Casa**.

- Pintura da sala: branco fosco neve
- Horário silencioso para foco: 08h30 – 11h30`,
    },
    {
      id: 'pore-quick-notes',
      title: 'Notas rápidas',
      icon: '📝',
      pinned: false,
      parentId: null,
      folderId: null,
      categoryId: null,
      createdAt: now - 1000 * 60 * 60 * 24,
      updatedAt: now - 1000 * 60 * 48,
      content: `Rascunhos soltos do dia.

1. Revisar prioridades da semana em três linhas
2. Guardar referências de leitura para o fim de semana
3. Manter apenas o essencial visível

---

Use \`#tags\` em qualquer ponto do texto para filtrar notas relacionadas na barra lateral.

#ideias`,
    },
  ];

  return { notes, structure };
}

/**
 * Generates initial sample notes when local storage has no saved notes key yet.
 */
export function createSeedNotes(): Note[] {
  return createSeedWorkspace().notes;
}
