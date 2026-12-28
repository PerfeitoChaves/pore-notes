import { randomToken } from '../lib/randomId.ts';
import type { Note, PageType, WorkspaceCategory, WorkspaceFolder } from '../types/note';

/**
 * Ready-made study notebooks: a subject folder (e.g. Estudos › Hacker Ético)
 * with categories and pages of several types (notes, subpages, checklist,
 * kanban, agenda, flashcards) that show how a full course can live in pore.
 * They are added to the current workspace on demand (command palette), never
 * at startup, and get fresh ids every time.
 */
export interface SampleNotebookBundle {
  /** Area the subject lives in, at the root ("Estudos"); reused when it exists. */
  area: { name: string; icon?: string };
  /** The subject folder; its parentId is set to the area when added. */
  folder: WorkspaceFolder;
  categories: WorkspaceCategory[];
  notes: Note[];
  /** Page opened right after the notebook is added. */
  firstNoteId: string;
}

export interface SampleNotebook {
  id: string;
  label: string;
  description: string;
  build: () => SampleNotebookBundle;
}

export type SampleNotebookPlan =
  /** The subject is already in the area: open it instead of adding a copy. */
  | { kind: 'exists'; folderId: string }
  | {
      kind: 'add';
      /** Folders to append: the area (when it is new) and the subject. */
      folders: WorkspaceFolder[];
      categories: WorkspaceCategory[];
      notes: Note[];
      firstNoteId: string;
    };

const sameName = (a: string, b: string) =>
  a.trim().localeCompare(b.trim(), 'pt-BR', { sensitivity: 'base' }) === 0;

/**
 * Decides where a notebook goes: inside the root area folder of the same name
 * (created when missing), unless that area already holds the subject.
 */
export function planSampleNotebook(
  bundle: SampleNotebookBundle,
  existingFolders: readonly WorkspaceFolder[],
): SampleNotebookPlan {
  const live = existingFolders.filter((f) => !f.archived);
  const area = live.find((f) => !f.parentId && sameName(f.name, bundle.area.name));
  if (area) {
    const subject = live.find((f) => f.parentId === area.id && sameName(f.name, bundle.folder.name));
    if (subject) return { kind: 'exists', folderId: subject.id };
  }
  const newArea: WorkspaceFolder | null = area
    ? null
    : {
        id: newId('wsf'),
        name: bundle.area.name,
        ...(bundle.area.icon ? { icon: bundle.area.icon } : {}),
        parentId: null,
        collapsed: false,
        archived: false,
        createdAt: bundle.folder.createdAt,
      };
  const areaId = (area ?? newArea)!.id;
  return {
    kind: 'add',
    folders: [...(newArea ? [newArea] : []), { ...bundle.folder, parentId: areaId }],
    categories: bundle.categories,
    notes: bundle.notes,
    firstNoteId: bundle.firstNoteId,
  };
}

function uuid(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${randomToken(8)}`;
}

function newId(prefix: string): string {
  return `${prefix}_${uuid().slice(0, 8)}`;
}

function isoDateOffset(offsetDays: number): string {
  const date = new Date(Date.now() + offsetDays * 86_400_000);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const lines = (...rows: string[]) => rows.join('\n');

/* ───────────────────────── Hacker ético (iniciante) ───────────────────────── */

function buildEthicalHackingNotebook(): SampleNotebookBundle {
  const now = Date.now();
  const folder: WorkspaceFolder = {
    id: newId('wsf'),
    name: 'Hacker Ético',
    icon: ':icon:shield:',
    parentId: null,
    collapsed: false,
    archived: false,
    createdAt: now,
  };
  let catOrder = 0;
  const category = (name: string): WorkspaceCategory => ({
    id: newId('wsc'),
    name,
    folderId: folder.id,
    collapsed: false,
    // Categories are listed by creation time: keep them in this order.
    createdAt: now + catOrder++,
  });
  const catGuide = category('Guia');
  const catBasics = category('Módulos');
  const catPractice = category('Prática');

  // Ids first, so pages can link to their subpages.
  const id = {
    map: uuid(),
    ethics: uuid(),
    networks: uuid(),
    linux: uuid(),
    web: uuid(),
    method: uuid(),
    crypto: uuid(),
    lab: uuid(),
    plan: uuid(),
    journal: uuid(),
    agenda: uuid(),
    deck: uuid(),
    glossary: uuid(),
  };

  let order = 0;
  const page = (
    noteId: string,
    fields: {
      title: string;
      content: string;
      icon?: string;
      pageType?: PageType;
      categoryId: string | null;
      parentId?: string | null;
    },
  ): Note => {
    // Newest first in "recent" lists: keep the reading order of the notebook.
    const stamp = now - 1000 * 60 * order++;
    return {
      id: noteId,
      title: fields.title,
      content: fields.content,
      pageType: fields.pageType ?? 'note',
      ...(fields.icon ? { icon: fields.icon } : {}),
      pinned: false,
      parentId: fields.parentId ?? null,
      folderId: folder.id,
      categoryId: fields.categoryId,
      createdAt: stamp,
      updatedAt: stamp,
    };
  };

  /* Guia */

  const mapNote = page(id.map, {
    title: 'Comece aqui',
    icon: ':icon:compass:',
    categoryId: catGuide.id,
    content: lines(
      'Um caderno completo para quem está começando em **hacking ético** (segurança ofensiva): o que estudar, em que ordem, onde praticar com segurança e como revisar.',
      '',
      ':::callout[importante] A regra de ouro',
      'Só teste o que é **seu** ou o que você tem **autorização por escrito** para testar. Fora disso é crime, mesmo "só para ver". Leia a subpágina **Ética, leis e escopo** antes de qualquer prática.',
      ':::',
      '',
      '[[subpage:' + id.ethics + ']]',
      '',
      '## Como usar este caderno',
      '',
      '- **Guia**: esta página, a subpágina de ética e leis e o glossário.',
      '- **Módulos**: uma página por assunto. Leia, resuma com suas palavras e complete os exercícios.',
      '- **Prática**: monte o laboratório pelo checklist, acompanhe o plano no Kanban, registre cada exercício no diário e revise com o baralho de flashcards, que também puxa as perguntas escritas nas páginas desta pasta.',
      '- A **Agenda de estudos** aparece no Calendário e no Meu Dia.',
      '',
      ':::callout[dica] Flashcards dentro do texto',
      'Escreva a pergunta, o sinal `>>` entre espaços e a resposta na mesma linha: ela vira um flashcard. Um termo cercado por barras duplas (`||`) vira uma lacuna para completar. Abra o baralho **Flashcards: fundamentos** para revisar tudo de uma vez.',
      ':::',
      '',
      '## Roteiro sugerido (≈ 16 semanas)',
      '',
      '| Fase | Semanas | Foco | Onde praticar |',
      '| :--- | :--- | :--- | :--- |',
      '| 0 · Base | 1–2 | Ética, leis, como a internet funciona | TryHackMe Pre Security |',
      '| 1 · Redes | 3–5 | TCP/IP, portas, DNS, Wireshark | TryHackMe, captura no seu Wi-Fi |',
      '| 2 · Linux | 4–6 | Terminal, permissões, scripts | OverTheWire Bandit |',
      '| 3 · Web | 7–10 | HTTP, OWASP Top 10, Burp Suite | PortSwigger Web Security Academy, Juice Shop |',
      '| 4 · Metodologia | 11–14 | Recon, enumeração, exploração em laboratório | TryHackMe, Hack The Box Starting Point |',
      '| 5 · Relatório | 15–16 | Escrever achados e correções | Seus writeups no diário |',
      '',
      '## Próximos passos depois do caderno',
      '',
      '- Escolher uma trilha: **web**, **redes/infra**, **defesa (blue team)** ou **nuvem**.',
      '- Certificações de entrada, em ordem comum: CompTIA Security+ → eJPT → (mais tarde) OSCP.',
      '- Participar de CTFs para iniciantes (picoCTF é ótimo para começar).',
      '- Publicar writeups de máquinas **aposentadas** ou de laboratórios próprios: isso vira portfólio.',
      '',
      '## Meu compromisso',
      '',
      '- [ ] Li a página de ética e leis',
      '- [ ] Montei o laboratório isolado',
      '- [ ] Separei horários fixos na agenda (3 a 5 por semana)',
      '',
      '#hackeretico #roteiro',
    ),
  });

  const ethicsNote = page(id.ethics, {
    title: 'Ética, leis e escopo',
    icon: ':icon:id-card:',
    categoryId: catGuide.id,
    parentId: id.map,
    content: lines(
      'Hacking ético é usar as mesmas técnicas de um atacante **com permissão**, para encontrar falhas e ajudar a corrigi-las. O que separa o profissional do criminoso é a autorização.',
      '',
      '## Leis que você precisa conhecer (Brasil)',
      '',
      '| Lei | O que diz, em resumo |',
      '| :--- | :--- |',
      '| Lei 12.737/2012 ("Lei Carolina Dieckmann") | Criou o crime de invasão de dispositivo informático (art. 154-A do Código Penal). |',
      '| Lei 14.155/2021 | Aumentou as penas para invasão de dispositivo e fraudes eletrônicas. |',
      '| LGPD (Lei 13.709/2018) | Regras para tratar dados pessoais. Se um teste expõe dados de pessoas, você tem dever de cuidado. |',
      '| Marco Civil da Internet (Lei 12.965/2014) | Direitos e deveres no uso da internet, guarda de registros. |',
      '',
      ':::callout[aviso]',
      'Escanear, tentar senhas ou explorar falhas em sistemas de terceiros **sem autorização** pode ser crime, mesmo sem causar dano. "Eu só estava estudando" não é defesa.',
      ':::',
      '',
      '## Antes de qualquer teste profissional',
      '',
      '- **Autorização por escrito** de quem é dono do sistema.',
      '- **Escopo**: quais IPs, domínios e aplicações entram, e quais ficam de fora.',
      '- **Regras de engajamento**: horários, técnicas proibidas (ex.: negação de serviço), contatos de emergência.',
      '- **Confidencialidade**: o que você vê no teste não sai do relatório.',
      '',
      '## Onde praticar sem risco',
      '',
      '- Seu próprio laboratório, em máquinas virtuais isoladas.',
      '- Plataformas feitas para isso: TryHackMe, Hack The Box, OverTheWire, PortSwigger Academy, picoCTF.',
      '- Programas de **bug bounty**, só seguindo a política publicada de cada programa.',
      '',
      '## Divulgação responsável',
      '',
      'Achou uma falha por acaso num site real? Não explore. Avise o responsável pelo canal oficial (página de segurança, `security.txt`, e-mail de contato) e dê tempo para a correção antes de falar publicamente.',
      '',
      '## Revisão',
      '',
      '- O que separa um pentest de uma invasão? >> A autorização por escrito do dono do sistema, com escopo definido.',
      '- Qual artigo do Código Penal trata de invasão de dispositivo informático? >> Art. 154-A, criado pela Lei 12.737/2012.',
      '- O documento que define alvos permitidos, horários e técnicas de um teste se chama ||regras de engajamento||.',
      '',
      '#hackeretico #etica #leis',
    ),
  });

  /* Módulos */

  const networksNote = page(id.networks, {
    title: 'Redes',
    icon: ':icon:share:',
    categoryId: catBasics.id,
    content: lines(
      'Quase todo ataque e toda defesa passam pela rede. Entender **como os pacotes andam** é a base de tudo.',
      '',
      '## Modelo TCP/IP x OSI',
      '',
      '| TCP/IP | OSI | Exemplos |',
      '| :--- | :--- | :--- |',
      '| Aplicação | 7 Aplicação · 6 Apresentação · 5 Sessão | HTTP, DNS, SSH, SMTP |',
      '| Transporte | 4 Transporte | TCP, UDP |',
      '| Internet | 3 Rede | IP, ICMP |',
      '| Acesso à rede | 2 Enlace · 1 Física | Ethernet, Wi-Fi, ARP |',
      '',
      '## Portas que aparecem toda hora',
      '',
      '| Porta | Serviço | Observação |',
      '| :--- | :--- | :--- |',
      '| 21 | FTP | Senha trafega em texto puro |',
      '| 22 | SSH | Acesso remoto cifrado |',
      '| 25 | SMTP | Envio de e-mail |',
      '| 53 | DNS | Usa UDP (e TCP em respostas grandes) |',
      '| 80 / 443 | HTTP / HTTPS | Web |',
      '| 139 / 445 | SMB | Compartilhamento de arquivos no Windows |',
      '| 3306 | MySQL | Banco de dados |',
      '| 3389 | RDP | Área de trabalho remota do Windows |',
      '',
      '## TCP: o aperto de mão em três vias',
      '',
      '```text',
      'cliente  --SYN-->      servidor',
      'cliente  <--SYN/ACK--  servidor',
      'cliente  --ACK-->      servidor   (conexão aberta)',
      '```',
      '',
      ':::callout[info]',
      'O UDP não faz esse aperto de mão: manda e pronto. Por isso é mais rápido e por isso também é mais difícil saber se uma porta UDP está aberta.',
      ':::',
      '',
      '## Comandos para explorar a sua própria rede',
      '',
      '```bash',
      'ip a                 # seus endereços IP e interfaces',
      'ip route             # por onde o tráfego sai (gateway)',
      'ping -c 4 1.1.1.1    # o host responde?',
      'traceroute exemplo.com   # caminho até o destino',
      'ss -tulpn            # portas abertas na SUA máquina',
      'dig exemplo.com A    # consulta DNS',
      '```',
      '',
      '## Exercícios',
      '',
      '- [ ] Abrir o Wireshark, acessar um site HTTP de teste e achar o *three-way handshake*',
      '- [ ] Descobrir o IP, a máscara e o gateway da sua rede',
      '- [ ] Calcular quantos hosts cabem em uma rede /24 e em uma /28',
      '',
      '## Revisão',
      '',
      '- Qual a sequência do handshake TCP? >> SYN → SYN/ACK → ACK.',
      '- Em que camada do modelo OSI fica o protocolo IP? >> Camada 3, Rede.',
      '- Quantos hosts utilizáveis cabem em uma rede /24? >> 254 (256 endereços menos rede e broadcast).',
      '- O protocolo que traduz nomes como exemplo.com em endereços IP é o ||DNS||.',
      '- A porta padrão do SSH é a ||22||.',
      '',
      '#hackeretico #redes',
    ),
  });

  const linuxNote = page(id.linux, {
    title: 'Linux e terminal',
    icon: ':icon:terminal:',
    categoryId: catBasics.id,
    content: lines(
      'A maioria dos servidores e das ferramentas de segurança roda em Linux. Ficar à vontade no terminal economiza meses.',
      '',
      '## Navegação e arquivos',
      '',
      '```bash',
      'pwd                  # onde estou',
      'ls -la               # lista tudo, inclusive ocultos',
      'cd /etc              # muda de pasta',
      'cat arquivo.txt      # mostra o conteúdo',
      'less /var/log/syslog # lê arquivos grandes com rolagem',
      'find / -name "*.conf" 2>/dev/null   # procura arquivos',
      'grep -ri "senha" .   # procura texto dentro dos arquivos',
      '```',
      '',
      '## Permissões',
      '',
      '`-rwxr-xr--` quer dizer: dono **lê, escreve e executa**, grupo **lê e executa**, outros só **leem**.',
      '',
      '| Número | Permissão |',
      '| :--- | :--- |',
      '| 4 | r (ler) |',
      '| 2 | w (escrever) |',
      '| 1 | x (executar) |',
      '',
      '`chmod 754 script.sh` = 7 (4+2+1) para o dono, 5 (4+1) para o grupo, 4 para os outros.',
      '',
      ':::callout[aviso]',
      'Arquivos com permissão de escrita para todos, ou programas com o bit **SUID**, são falhas clássicas de escalada de privilégio. Aprenda a reconhecê-los no seu laboratório.',
      ':::',
      '',
      '## Pipes e redirecionamento',
      '',
      '```bash',
      'cat acessos.log | grep "404" | wc -l   # quantas linhas com 404',
      'ls -la > lista.txt                     # salva a saída num arquivo',
      'comando 2>/dev/null                    # esconde as mensagens de erro',
      '```',
      '',
      '## Prática recomendada',
      '',
      '- [ ] OverTheWire **Bandit**, níveis 0 a 10 (registre cada nível no diário)',
      '- [ ] Escrever um script bash que liste os arquivos modificados nas últimas 24 h',
      '- [ ] Criar um usuário sem privilégios na sua VM e testar o que ele consegue ou não fazer',
      '',
      '## Revisão',
      '',
      '- O que significa chmod 640? >> Dono lê e escreve (6), grupo só lê (4), outros sem acesso (0).',
      '- Qual comando procura texto dentro de arquivos? >> grep (ex.: grep -ri "termo" .).',
      '- Para onde mandar a saída de erro para escondê-la? >> 2>/dev/null',
      '- O usuário com poder total no Linux se chama ||root||.',
      '',
      '#hackeretico #linux',
    ),
  });

  const webNote = page(id.web, {
    title: 'Web e HTTP',
    icon: ':icon:globe:',
    categoryId: catBasics.id,
    content: lines(
      'Aplicações web são a maior superfície de ataque das empresas. Aqui o objetivo é entender **como a web conversa** e quais erros mais aparecem.',
      '',
      '## Anatomia de uma requisição',
      '',
      '```http',
      'GET /perfil?id=42 HTTP/1.1',
      'Host: loja.exemplo',
      'Cookie: sessao=abc123',
      'User-Agent: Mozilla/5.0',
      '```',
      '',
      '## Métodos e códigos de status',
      '',
      '| Método | Uso |',
      '| :--- | :--- |',
      '| GET | Buscar dados |',
      '| POST | Enviar dados (formulários, login) |',
      '| PUT / PATCH | Atualizar |',
      '| DELETE | Apagar |',
      '',
      '| Código | Significado |',
      '| :--- | :--- |',
      '| 200 | OK |',
      '| 301 / 302 | Redirecionamento |',
      '| 401 / 403 | Não autenticado / sem permissão |',
      '| 404 | Não encontrado |',
      '| 500 | Erro no servidor |',
      '',
      '## Sessões e cookies',
      '',
      'O HTTP não lembra de você entre uma requisição e outra. Quem lembra é o **cookie de sessão**. Se alguém rouba esse cookie, vira você. Por isso existem as flags `HttpOnly`, `Secure` e `SameSite`.',
      '',
      '## OWASP Top 10 (edição 2021)',
      '',
      '| # | Categoria | Ideia em uma frase |',
      '| :--- | :--- | :--- |',
      '| A01 | Quebra de controle de acesso | Ver ou mudar o que não é seu (ex.: trocar `id=42` por `id=43`) |',
      '| A02 | Falhas criptográficas | Dados sensíveis sem proteção adequada |',
      '| A03 | Injeção | Entrada do usuário vira comando (SQL, sistema, XSS) |',
      '| A04 | Design inseguro | A falha está no projeto, não no código |',
      '| A05 | Configuração incorreta | Padrões inseguros, mensagens de erro detalhadas |',
      '| A06 | Componentes vulneráveis | Bibliotecas e servidores desatualizados |',
      '| A07 | Falhas de identificação e autenticação | Senhas fracas, sessões mal cuidadas |',
      '| A08 | Falhas de integridade | Atualizações e dados sem verificação |',
      '| A09 | Falhas de log e monitoramento | O ataque acontece e ninguém percebe |',
      '| A10 | SSRF | O servidor é enganado a fazer requisições por você |',
      '',
      ':::callout[info]',
      'A OWASP atualiza essa lista de tempos em tempos. Confira a edição mais recente em owasp.org/Top10 e anote aqui o que mudou.',
      ':::',
      '',
      '## Ferramentas',
      '',
      '- **DevTools do navegador** (aba Rede): veja cada requisição e cada cookie.',
      '- **Burp Suite Community**: intercepta e repete requisições. Use apenas nos laboratórios.',
      '',
      '## Prática recomendada',
      '',
      '- [ ] PortSwigger Web Security Academy: laboratórios de *Access control* e *SQL injection* (nível Apprentice)',
      '- [ ] Rodar o **OWASP Juice Shop** no seu laboratório e resolver 5 desafios de 1 estrela',
      '- [ ] Para cada falha encontrada, escrever no diário **como corrigir**',
      '',
      '## Revisão',
      '',
      '- O que é IDOR? >> Acessar um objeto de outra pessoa só trocando um identificador na requisição; é um caso de quebra de controle de acesso.',
      '- Para que serve a flag HttpOnly de um cookie? >> Impede que JavaScript leia o cookie, dificultando o roubo de sessão por XSS.',
      '- Qual a principal defesa contra injeção de SQL? >> Consultas parametrizadas (prepared statements), nunca concatenar a entrada do usuário.',
      '- O código HTTP para "sem permissão" é ||403||.',
      '',
      '#hackeretico #web #owasp',
    ),
  });

  const methodNote = page(id.method, {
    title: 'Metodologia de pentest',
    icon: ':icon:target:',
    categoryId: catBasics.id,
    content: lines(
      'Ferramenta sem método vira barulho. Um teste de invasão profissional segue fases, e cada fase alimenta a próxima.',
      '',
      '## As fases',
      '',
      '1. **Pré-engajamento**: autorização, escopo, regras de engajamento.',
      '2. **Reconhecimento**: passivo (fontes públicas, OSINT) e ativo (tocar no alvo autorizado).',
      '3. **Varredura e enumeração**: hosts vivos, portas, serviços, versões.',
      '4. **Análise de vulnerabilidades**: o que daquilo tem falha conhecida (CVE) ou erro de configuração.',
      '5. **Exploração**: provar o impacto, sempre dentro do escopo.',
      '6. **Pós-exploração**: entender até onde o acesso vai, sem causar dano.',
      '7. **Relatório**: o produto final. Achados, risco, evidências e como corrigir.',
      '',
      ':::destaque',
      'O cliente não paga pela invasão, paga pelo **relatório**. Um achado sem explicação clara de impacto e correção vale pouco.',
      ':::',
      '',
      '## Caixa de ferramentas do iniciante',
      '',
      '| Fase | Ferramenta | Para quê |',
      '| :--- | :--- | :--- |',
      '| Recon | whois, dig, crt.sh | Domínios, DNS e certificados públicos |',
      '| Varredura | Nmap | Portas, serviços e versões |',
      '| Tráfego | Wireshark | Ver o que passa na rede |',
      '| Web | Burp Suite, ffuf/gobuster | Interceptar requisições, achar diretórios |',
      '| Exploração | Metasploit | Exploits prontos, **apenas no laboratório** |',
      '',
      '## Nmap no seu laboratório',
      '',
      '```bash',
      '# Troque 10.0.2.15 pelo IP da SUA máquina alvo no laboratório',
      'nmap -sn 10.0.2.0/24          # quem está vivo na rede do lab',
      'nmap -sV -p- 10.0.2.15        # todas as portas, com versão dos serviços',
      'nmap -sC -sV -oN alvo.txt 10.0.2.15   # scripts padrão e salva o resultado',
      '```',
      '',
      ':::callout[aviso]',
      'Rode varreduras só no seu laboratório, nas plataformas de treino ou no `scanme.nmap.org`, que o próprio projeto Nmap libera para testes leves.',
      ':::',
      '',
      '## Medindo a gravidade: CVSS',
      '',
      'O **CVSS** dá uma nota de 0 a 10 para uma vulnerabilidade: baixa (0,1–3,9), média (4–6,9), alta (7–8,9) e crítica (9–10). Use no relatório para priorizar as correções.',
      '',
      '## Revisão',
      '',
      '- Qual a diferença entre reconhecimento passivo e ativo? >> Passivo usa fontes públicas sem tocar no alvo; ativo interage diretamente com o alvo autorizado.',
      '- O que faz nmap -sV? >> Detecta a versão dos serviços nas portas abertas.',
      '- Qual é o entregável mais importante de um pentest? >> O relatório, com achados, impacto, evidências e correções.',
      '- Uma vulnerabilidade pública recebe um identificador do tipo ||CVE||.',
      '',
      '#hackeretico #metodologia #pentest',
    ),
  });

  const cryptoNote = page(id.crypto, {
    title: 'Criptografia essencial',
    icon: ':icon:key:',
    categoryId: catBasics.id,
    content: lines(
      'Você não precisa ser matemático, mas precisa saber **qual ferramenta resolve qual problema**.',
      '',
      '## Três coisas que parecem iguais e não são',
      '',
      '| Conceito | Volta ao original? | Exemplo | Serve para |',
      '| :--- | :--- | :--- | :--- |',
      '| Codificação | Sim, sem chave | Base64, URL encoding | Transportar dados, **não** protege |',
      '| Criptografia | Sim, com a chave | AES, RSA | Confidencialidade |',
      '| Hash | Não | SHA-256, bcrypt | Integridade e senhas |',
      '',
      '## Simétrica x assimétrica',
      '',
      '- **Simétrica** (AES): a mesma chave cifra e decifra. Rápida.',
      '- **Assimétrica** (RSA, curvas elípticas): chave pública cifra, chave privada decifra. Resolve a troca de chaves.',
      '- O **TLS** (o cadeado do HTTPS) usa as duas: assimétrica para combinar uma chave, simétrica para o resto da conversa.',
      '',
      '## Senhas',
      '',
      ':::callout[dica]',
      'Senhas devem ser guardadas com hash **lento e com sal**: bcrypt, scrypt ou Argon2. MD5 e SHA-1 puros são quebrados em segundos com listas de senhas comuns.',
      ':::',
      '',
      '```bash',
      'echo -n "pore" | sha256sum      # hash SHA-256',
      'echo -n "pore" | base64         # codificação: qualquer um desfaz',
      'echo "cG9yZQ==" | base64 -d     # desfazendo',
      '```',
      '',
      '## Revisão',
      '',
      '- Base64 protege um dado? >> Não. É só codificação; qualquer um decodifica sem chave.',
      '- Por que usar sal (salt) no hash de senhas? >> Para que senhas iguais gerem hashes diferentes e tabelas pré-calculadas não funcionem.',
      '- Que tipo de criptografia usa um par de chaves pública e privada? >> Assimétrica (ex.: RSA).',
      '- Um algoritmo recomendado para guardar senhas é o ||Argon2||.',
      '',
      '#hackeretico #criptografia',
    ),
  });

  /* Prática */

  const labNote = page(id.lab, {
    title: 'Montar o laboratório',
    pageType: 'checklist',
    categoryId: catPractice.id,
    content: JSON.stringify({
      sections: [
        {
          id: newId('sec'),
          title: 'Ambiente isolado',
          items: [
            { id: newId('chk'), text: 'Instalar VirtualBox ou VMware', done: false, indent: 0 },
            { id: newId('chk'), text: 'Baixar o Kali Linux (imagem oficial para VM) e conferir o hash', done: false, indent: 0 },
            { id: newId('chk'), text: 'Criar uma rede interna / host-only só para o laboratório', done: false, indent: 0, priority: true },
            { id: newId('chk'), text: 'Tirar um snapshot limpo de cada VM', done: false, indent: 0 },
          ],
        },
        {
          id: newId('sec'),
          title: 'Alvos vulneráveis (só na rede do lab)',
          items: [
            { id: newId('chk'), text: 'Metasploitable 2, nunca ligado à internet', done: false, indent: 0, priority: true },
            { id: newId('chk'), text: 'OWASP Juice Shop (via Docker)', done: false, indent: 0 },
            { id: newId('chk'), text: 'DVWA (Damn Vulnerable Web Application)', done: false, indent: 0 },
          ],
        },
        {
          id: newId('sec'),
          title: 'Plataformas de treino',
          items: [
            { id: newId('chk'), text: 'TryHackMe: trilha Pre Security', done: false, indent: 0 },
            { id: newId('chk'), text: 'OverTheWire: Bandit 0 a 10', done: false, indent: 0 },
            { id: newId('chk'), text: 'PortSwigger Web Security Academy: conta criada', done: false, indent: 0 },
            { id: newId('chk'), text: 'Hack The Box: Starting Point', done: false, indent: 0 },
            { id: newId('chk'), text: 'picoCTF: primeiros desafios', done: false, indent: 0 },
          ],
        },
        {
          id: newId('sec'),
          title: 'Ferramentas conferidas',
          items: [
            { id: newId('chk'), text: 'Nmap', done: false, indent: 0 },
            { id: newId('chk'), text: 'Wireshark', done: false, indent: 0 },
            { id: newId('chk'), text: 'Burp Suite Community, com o certificado no navegador do lab', done: false, indent: 0 },
            { id: newId('chk'), text: 'ffuf ou gobuster com uma wordlist (SecLists)', done: false, indent: 0 },
          ],
        },
      ],
    }),
  });

  const planNote = page(id.plan, {
    title: 'Plano de estudos',
    pageType: 'kanban',
    categoryId: catPractice.id,
    content: JSON.stringify({
      columns: [
        {
          id: 'backlog',
          title: 'A estudar',
          cards: [
            { id: newId('crd'), title: 'Web e HTTP + OWASP Top 10', priority: 'high', tag: 'Web' },
            { id: newId('crd'), title: 'Metodologia de pentest', priority: 'medium', tag: 'Método' },
            { id: newId('crd'), title: 'Criptografia essencial', priority: 'medium', tag: 'Cripto' },
            { id: newId('crd'), title: 'Primeiro relatório completo de um laboratório', priority: 'low', tag: 'Relatório' },
          ],
        },
        {
          id: 'doing',
          title: 'Estudando',
          cards: [
            { id: newId('crd'), title: 'Redes: handshake e portas', priority: 'high', tag: 'Redes', dueDate: isoDateOffset(7) },
            { id: newId('crd'), title: 'Bandit níveis 0 a 5', priority: 'medium', tag: 'Linux', dueDate: isoDateOffset(10) },
          ],
        },
        {
          id: 'review',
          title: 'Revisar',
          cards: [
            { id: newId('crd'), title: 'Leis e escopo: refazer os flashcards', priority: 'medium', tag: 'Ética' },
          ],
        },
        {
          id: 'done',
          title: 'Concluído',
          cards: [
            { id: newId('crd'), title: 'Ler a página Comece aqui', priority: 'low', tag: 'Início' },
          ],
        },
      ],
    }),
  });

  const journalNote = page(id.journal, {
    title: 'Diário de laboratório',
    icon: ':icon:flask:',
    categoryId: catPractice.id,
    content: lines(
      'Registre **cada** exercício aqui. Escrever o que fez, o que deu errado e como corrigiria é o que transforma prática em aprendizado e vira portfólio depois.',
      '',
      ':::callout[info] Modelo de registro',
      'Copie o bloco abaixo para cada novo exercício: **Alvo · Objetivo · Reconhecimento · Achados · Como corrigir · O que aprendi**.',
      ':::',
      '',
      '## Exemplo: OverTheWire Bandit, nível 0 → 1',
      '',
      '- **Alvo**: bandit.labs.overthewire.org, porta 2220 (plataforma feita para treino)',
      '- **Objetivo**: entrar por SSH e encontrar a senha do próximo nível',
      '',
      '```bash',
      'ssh bandit0@bandit.labs.overthewire.org -p 2220',
      'ls -la',
      'cat readme',
      '```',
      '',
      '- **Achado**: a senha estava num arquivo de texto legível na pasta inicial',
      '- **Como corrigir num sistema real**: nunca guardar credenciais em arquivos de texto; usar um cofre de segredos e permissões mínimas',
      '- **O que aprendi**: `-p` define a porta do SSH; `ls -la` mostra arquivos ocultos',
      '',
      '---',
      '',
      '## Novo registro',
      '',
      '- **Data**: ',
      '- **Alvo** (laboratório / plataforma): ',
      '- **Objetivo**: ',
      '',
      '### Reconhecimento',
      '',
      '- ',
      '',
      '### Achados',
      '',
      '| Achado | Gravidade | Evidência |',
      '| :--- | :--- | :--- |',
      '|  |  |  |',
      '',
      '### Como corrigir',
      '',
      '- ',
      '',
      '### O que aprendi',
      '',
      '- ',
      '',
      '#hackeretico #laboratorio #writeup',
    ),
  });

  const sessions: { offset: number; start: string; end: string; title: string }[] = [
    { offset: 0, start: '19:00', end: '20:00', title: 'Ética e leis: ler e fazer os flashcards' },
    { offset: 1, start: '19:00', end: '20:30', title: 'Redes: modelo TCP/IP e portas' },
    { offset: 2, start: '19:00', end: '20:00', title: 'Laboratório: instalar VirtualBox e Kali' },
    { offset: 4, start: '19:00', end: '20:30', title: 'Redes: Wireshark e handshake' },
    { offset: 5, start: '10:00', end: '12:00', title: 'Bandit níveis 0 a 5 (registrar no diário)' },
    { offset: 7, start: '19:00', end: '20:00', title: 'Revisão semanal de flashcards' },
    { offset: 8, start: '19:00', end: '20:30', title: 'Linux: permissões e pipes' },
    { offset: 10, start: '19:00', end: '20:30', title: 'Web: HTTP, cookies e sessões' },
    { offset: 12, start: '10:00', end: '12:00', title: 'Juice Shop: primeiros desafios' },
    { offset: 14, start: '19:00', end: '20:00', title: 'Revisão semanal e atualizar o Kanban' },
  ];

  const agendaNote = page(id.agenda, {
    title: 'Agenda de estudos',
    pageType: 'agenda',
    categoryId: catPractice.id,
    content: JSON.stringify({
      events: sessions.map((s) => ({
        id: newId('evt'),
        date: isoDateOffset(s.offset),
        startTime: s.start,
        endTime: s.end,
        title: s.title,
        tag: 'Foco',
        done: false,
      })),
    }),
  });

  /* Revisão (flashcards em Prática, glossário no Guia) */

  const card = (front: string, back: string, tag: string, i: number) => ({
    id: newId('fc'),
    front,
    back,
    tag,
    createdAt: now - 1000 * i,
  });

  const deckNote = page(id.deck, {
    title: 'Flashcards: fundamentos',
    pageType: 'flashcards',
    categoryId: catPractice.id,
    content: JSON.stringify({
      includeFolderNotes: true,
      cards: [
        card('O que torna um teste de invasão **ético**?', 'Autorização por escrito do dono do sistema, escopo definido e regras de engajamento combinadas.', 'Ética', 1),
        card('O que é **escopo** em um pentest?', 'A lista do que pode ser testado (IPs, domínios, aplicações) e do que fica de fora.', 'Ética', 2),
        card('Diferença entre **TCP** e **UDP**?', 'TCP abre conexão (handshake), garante entrega e ordem. UDP só envia, sem garantias, e é mais rápido.', 'Redes', 3),
        card('Para que serve o **ARP**?', 'Descobrir o endereço MAC que corresponde a um IP dentro da rede local.', 'Redes', 4),
        card('Porta padrão do **RDP**?', '3389', 'Redes', 5),
        card('Porta padrão do **SMB**?', '445', 'Redes', 6),
        card('O que é o bit **SUID** no Linux?', 'Faz o programa rodar com as permissões do dono do arquivo (muitas vezes root). Mal configurado, permite escalar privilégio.', 'Linux', 7),
        card('O que o comando `sudo -l` mostra?', 'Quais comandos o seu usuário pode rodar com sudo.', 'Linux', 8),
        card('O que é **XSS**?', 'Injetar JavaScript numa página que outros usuários vão abrir. A defesa é codificar a saída e usar CSP.', 'Web', 9),
        card('O que é **SQL injection**?', 'A entrada do usuário altera a consulta ao banco. A defesa é usar consultas parametrizadas.', 'Web', 10),
        card('O que é **CSRF**?', 'Fazer o navegador da vítima enviar uma ação autenticada sem ela querer. Defesas: token anti-CSRF e cookies SameSite.', 'Web', 11),
        card('O que é **OSINT**?', 'Inteligência de fontes abertas: informação pública (sites, redes sociais, DNS, certificados) usada no reconhecimento.', 'Método', 12),
        card('O que é uma **CVE**?', 'Um identificador público para uma vulnerabilidade conhecida, como CVE-2021-44228 (Log4Shell).', 'Método', 13),
        card('O que mede o **CVSS**?', 'A gravidade de uma vulnerabilidade, numa nota de 0 a 10.', 'Método', 14),
        card('Hash, criptografia e codificação: qual não tem volta?', 'O hash. Criptografia volta com a chave; codificação volta sem chave.', 'Cripto', 15),
        card('Diferença entre **red team** e **blue team**?', 'Red team simula o atacante; blue team defende, monitora e responde. Purple team é os dois colaborando.', 'Carreira', 16),
      ],
    }),
  });

  const glossaryNote = page(id.glossary, {
    title: 'Glossário',
    icon: ':icon:book:',
    categoryId: catGuide.id,
    content: lines(
      'Termos que aparecem em todo curso, vídeo e relatório. Acrescente os novos que encontrar.',
      '',
      '| Termo | Significado |',
      '| :--- | :--- |',
      '| Vulnerabilidade | Fraqueza que pode ser explorada |',
      '| Ameaça | Quem ou o que pode explorar a fraqueza |',
      '| Risco | Chance de a ameaça explorar a fraqueza × impacto |',
      '| Exploit | Código ou técnica que aproveita uma vulnerabilidade |',
      '| Payload | O que é executado depois que o exploit funciona |',
      '| 0-day | Falha ainda sem correção conhecida pelo fabricante |',
      '| CVE | Identificador público de uma vulnerabilidade |',
      '| CVSS | Nota de gravidade de 0 a 10 |',
      '| OSINT | Inteligência de fontes abertas |',
      '| Escopo | O que pode e o que não pode ser testado |',
      '| Regras de engajamento | Como, quando e com que limites o teste acontece |',
      '| Pentest | Teste de invasão autorizado |',
      '| Red / Blue / Purple team | Ataque simulado / defesa / os dois juntos |',
      '| SOC | Centro de operações de segurança, que monitora e responde a incidentes |',
      '| CTF | Capture the Flag: competição de desafios de segurança |',
      '| Bug bounty | Programa que paga por falhas reportadas dentro das regras |',
      '| Escalada de privilégio | Passar de um usuário comum para um com mais poder |',
      '| Writeup | Relato passo a passo de como um desafio foi resolvido |',
      '',
      '#hackeretico #glossario',
    ),
  });

  return {
    area: { name: 'Estudos', icon: ':icon:graduation:' },
    folder,
    categories: [catGuide, catBasics, catPractice],
    notes: [
      mapNote,
      ethicsNote,
      networksNote,
      linuxNote,
      webNote,
      methodNote,
      cryptoNote,
      labNote,
      planNote,
      journalNote,
      agendaNote,
      deckNote,
      glossaryNote,
    ],
    firstNoteId: mapNote.id,
  };
}

export const SAMPLE_NOTEBOOKS: SampleNotebook[] = [
  {
    id: 'ethical-hacking',
    label: 'Hacker Ético (iniciante)',
    description:
      'Caderno de estudos completo: roteiro, ética e leis, redes, Linux, web, metodologia, laboratório, agenda e flashcards',
    build: buildEthicalHackingNotebook,
  },
];
