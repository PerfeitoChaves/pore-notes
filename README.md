# pore.

Espaço de notas minimalista e monocromático (tema claro e escuro) construído com React, TypeScript e Vite, voltado para foco, organização de projetos, biblioteca de prompts e acompanhamento diário de treinos e rotinas — com sistema de movimento fluido estilo **HyperOS** e empacotamento nativo para **Desktop Windows (`Pore.exe`)**.

## Funcionalidades principais

- **Fluidez & Física estilo HyperOS**: curvas de mola e amortecimento crítico, superfícies acrílicas monocromáticas com desfoque gaussiano (`backdrop-filter`), pílula deslizante nos controles segmentados, acordeões contínuos na barra lateral e blocos de prompt, animações de entrada e saída interrompíveis, resposta tátil ao clique/arraste, transição circular de tema via *View Transitions API* e *bottom sheets* com gesto lateral no mobile (`prefers-reduced-motion` respeitado).
- **Organização do espaço**: pastas de projeto, subpastas, categorias, arrastar e soltar, arquivamento com restauração, **Lixeira com retenção de 30 dias** e seleção em lote.
- **Notas em blocos + Markdown**: edição por blocos arrastáveis com **Desfazer/Refazer (`Ctrl+Z` / `Ctrl+Shift+Z`)**, comandos `/`, **Templates rápidos** (Diário de Foco, Ata de Reunião, Spec de Projeto, Pack de Prompts, Estudo e Treino), **Sumário flutuante (`Ctrl+Shift+O`)**, **Localizar e Substituir na nota (`Ctrl+F` / `Ctrl+H`)**, **Histórico local de versões (`Ctrl+Shift+H`)**, tabelas, código, post-its, mídia, anexos, links internos (`[[Nome da página]]`) com atualização ao renomear e backlinks (**Mencionada em**).
- **Busca inteligente e Tags**: pesquisa sem distinção de acentos com trechos destacados na barra lateral e no `Ctrl+K`, além de filtro unificado por `#tags` (incluindo as dos prompts).
- **Prompts e segurança**: blocos de prompt expansíveis com variáveis `{{...}}` preenchíveis (**Copiar pronto**), proteção de páginas, subpáginas, mídias e snapshots de versão com **PIN de 4/6 dígitos ou senha** (Web Crypto PBKDF2 600k + AES-GCM 256-bit), *rate limiting*, opção de ocultar título/ícone, trava automática configurável, trava ao ocultar a aba, sanitização de SVG, proteção contra *zip bomb* e **CSP** em produção.
- **Cofre (só no PC)**: fotos, vídeos, PDFs e qualquer outro arquivo embaralhados no disco, que abrem apenas no pore., com uma senha própria ([como funciona](#cofre)).
- **Calendário (`Alt+C`)**: visões Dia, 4 dias, Semana, Mês e Agenda; eventos, tarefas e eventos de dia inteiro, com repetição diária, em dias úteis, semanal, mensal (dia ou "2ª terça"), trimestral, semestral, anual ou personalizada; arrastar para mudar dia e horário, puxar a borda para mudar a duração; cada evento tem capa, pessoas (contatos com e-mail e telefone), cor livre, local com sugestões automáticas e link para o mapa, link com prévia e descrição; várias agendas com cores; mostra também os eventos das páginas **Agenda** e os hábitos das páginas **Treinos & Rotina**, que podem ser marcados como feitos ali mesmo.
- **Páginas especializadas**: **Meu Dia (`Alt+H`)**, **Treinos & Rotina**, **Agenda**, **Quadro Kanban**, **Matriz de Foco**, **Checklist**, **Feed de Notas** e **Quadro Infinito**.
- **Prévia de links**: cole uma URL numa linha vazia e ela vira um cartão com título, descrição, imagem e ícone do site (buscados sozinhos e guardados na nota); URLs soltas no texto viram links, e passar o mouse sobre qualquer link mostra uma prévia flutuante. A busca roda no servidor local (`/__pore_web/preview`, só endereços públicos) e fica em cache no aparelho.
- **Assistente de Escrita Proativo (estilo QuillBot)**: sublinhado em tempo real para ortografia, gramática e estilo com popover de correção em 1 clique nas notas do `pore.` (`src/components/ProactiveWritingOverlay.tsx` + `src/lib/writingAssistant.ts`).
- **Desktop Nativo, Pasta Local, Projetos & Backup**: inicialização leve com *code-splitting*, espelhamento automático para pasta local no PC (`Ctrl+Shift+S`, `.md` + JSON), importação e exportação de projetos completos (`.pore-project.json` ou `.pore-project.zip` com pastas, categorias, subpáginas, Kanban, Agenda, Flashcards, Checklist, Base de Dados e mídias sem sobrescrever o restante do espaço), backups em `.json`, `.zip` com mídias ou `.pore` criptografado com senha, e modo leitura sincronizado para segunda aba.

## Segurança e recuperação

- A revisão automática online é opcional. Em **Configurações → Escrita**, ative-a apenas se quiser enviar trechos ao LanguageTool. A revisão manual pede confirmação. Páginas protegidas ficam fora da revisão online e do widget Meu Dia.
- O espelho compara hashes SHA-256 com o registro local desta instalação. Arquivos antigos ou editados fora do app são preservados e podem gerar cópias numeradas. Revise separadamente arquivos anteriores à ativação do PIN, inclusive snapshots e backups antigos. A proteção não é retroativa nesses arquivos.
- Use **ZIP** ou **.pore com mídias** para transportar anexos. O JSON não inclui mídias. O limite é de 250 MiB descompactados e 4.998 anexos nos novos arquivos. Os hashes permitem detectar corrupção acidental. Use uma senha para manter o conteúdo privado.
- Ao restaurar, exporte uma cópia antes de confirmar. A restauração substitui notas e pastas. Durante a operação, o app mantém um registro temporário para desfazer alterações incompletas nos anexos e no histórico. Reabra o app se uma gravação for interrompida.
- Use o menu da aba para reabrir uma aba fechada. O atalho Ctrl+Shift+T também funciona onde o navegador não o reserva.

## Sem internet

Escrever, editar, buscar e ler livros já importados funciona sem internet, e o que você muda offline vai pro Google Drive quando a conexão volta. As fontes do app e do leitor (`public/fonts`, licença SIL OFL) e os emojis animados do seletor (`public/emoji`, Noto Animated Emoji, CC BY 4.0) vêm dentro do app, então o visual é o mesmo offline e o app não consulta o Google Fonts. Precisam de internet: o sync e o login do Google, a busca de livros e capas, o dicionário, vídeos do YouTube/Vimeo e imagens coladas por link. As vozes naturais do leitor (Kokoro, Faber e Dii) são baixadas uma vez, pelo painel de leitura em voz alta, e depois leem offline; o catálogo e as licenças estão em `public/voice`. Para trocar a lista de fontes ou de emojis, rode `node scripts/vendor-fonts.mjs` ou `python3 scripts/vendor-emoji.py`.

## Entrar com o Google

**Entrar com o Google** (em **Configurações → Dados & nuvem**, no `Ctrl+K` ou com `Ctrl+Shift+S`) deixa as notas iguais no PC e no celular. Elas ficam numa pasta do próprio app no seu Drive, a única coisa que o pore. enxerga lá. Um Drive trancado com frase-senha por uma versão antiga (até a 1.0.101) é aberto sozinho pelo aparelho que a criou, assim que ele atualiza.

Fotos, áudios, PDFs e livros vão junto, cada um por si: o que o Google recusar aparece no painel com o motivo e a hora da próxima tentativa, sem segurar as notas nem os outros arquivos. O que você apaga de vez no app sai também do Drive e dos outros aparelhos. A pasta não aparece no seu Drive, mas **oculta não quer dizer criptografada**: só as páginas com PIN ou senha sobem trancadas, com os anexos delas. O resto pode ser lido por quem entrar na sua conta do Google.

O Google só abre o login para apps registrados. É de graça, uma vez só, e quem registra é o dono do app:

1. **PC**: abra a [página do Google](https://console.cloud.google.com/auth/overview/personal?apis=ws&clientType=desktop) com a conta que vai guardar as notas, crie o cliente e baixe o JSON, que só dá para baixar nessa hora. Entregue o arquivo na tela que o app mostra quando falta o registro.
2. **Celular**: na [mesma página, para Android](https://console.cloud.google.com/auth/overview/personal?apis=ws&clientType=android), escolha **o mesmo projeto** e cole o pacote e o SHA-1. O app mostra os dois quando o Google não o reconhece, e eles também ficam no resumo do build. Com projetos diferentes, um aparelho não vê as notas do outro.
3. **Instalador já registrado** (opcional): guarde o conteúdo do JSON no segredo `PORE_GOOGLE_CLIENT` do repositório. Daí em diante o `Pore-Setup.exe` sai pronto, e o botão funciona sem levar o arquivo a cada PC.

Nesse registro pessoal só entra a conta que o criou. Um projeto antigo do Google Cloud também serve, desde que publicado: em modo de teste, o login vence em 7 dias.

## Diagnóstico

Em **Configurações → Dados & nuvem → Diagnóstico** ficam os últimos erros de sincronização, login e gravação deste aparelho, além de erros inesperados do app. O registro não guarda o texto das notas e troca e-mails e tokens por marcadores. Use **Exportar** para gerar um `.json` e anexe esse arquivo ao relatar um problema. A versão mostrada ali é a mesma do APK (`1.0.<build>`).

## Atualização do banco local

Antes de atualizar, exporte um backup com os anexos e feche outras abas ou janelas do Pore. Na primeira abertura, a versão 2 do IndexedDB migra as notas em uma transação e conserva a ordem. Depois, uma edição simples grava apenas a nota alterada e os metadados do conjunto. Versões antigas que abrem o banco na versão 1 não conseguem ler o banco atualizado. Guarde o backup para poder voltar à versão anterior em um perfil separado.

Em Configurações, o filtro de mídias órfãs permite selecionar e confirmar a exclusão. Notas na lixeira, ícones e versões anteriores também contam como referências. Uma página com PIN guarda, ao lado do texto trancado, a lista dos arquivos que usa. As que foram trancadas até a versão 1.0.132 ainda não têm essa lista, e a limpeza fica pausada, aqui e no Drive, até cada uma ser aberta uma vez.

## Testes

Execute `npm ci` e `npm test` com Node 22 atualizado. O teste de integração usa um perfil descartável do Chrome, com dados sintéticos e servidor local. Defina `CHROME_BIN` se o executável estiver em outro caminho. Fora do CI, o teste é pulado quando o Chrome não é localizado. O `npm test` monta o app uma vez, em `node_modules/.cache/pore-tests`, para todos os testes que o abrem. Um arquivo rodado sozinho (`node --test desktop/tests/reader.test.mjs`) aproveita essa montagem, e o app é montado de novo quando algo de que ele é feito muda. Os testes cobrem a migração de 10 mil notas, gravação incremental, conflitos entre duas instâncias com Drive simulado, proteção por PIN, restauração de backup e limpeza seletiva de anexos. O teste de layout no celular abre cada tela com 412 px de largura e falha se algo passar da borda direita, se um toque longo em um botão puder selecionar o texto dele ou se a página lançar erro. Outro confere que, sem ninguém tocar, o app para de desenhar a tela em poucos segundos: emoji animado e cursor não ficam rodando para sempre, gastando bateria. O teste de salvar e sincronizar usa o app compilado em dois perfis separados (celular e PC) ligados a um Drive simulado. Ele confere que uma nota digitada continua lá depois de recarregar e chega no outro aparelho. Também confere que a edição feita no outro aparelho volta e que o texto escrito sem internet é guardado e enviado quando a conexão volta. Outro faz isso com os arquivos: a foto apagada que sai do Drive e do outro aparelho, o arquivo recusado que não segura as notas, a página com PIN e o livro que chega antes do arquivo dele. Os do Cofre usam o motor de verdade e, no fim, procuram o conteúdo e os nomes do que foi guardado em tudo que o app e o Chrome deixaram no disco.

Três coisas ficam fora do `npm test` comum e rodam em todo build das branches de trabalho:

- **Vozes de verdade**: `node desktop/tests/get-voice.mjs <pasta> faber kokoro` baixa as vozes como o app baixa. Com `PORE_TEST_VOICES=<pasta>`, os testes que falam deixam de ser pulados, tanto no `npm test` quanto nos do Java.
- **O lado Android**: em `android/`, `./gradlew testReleaseUnitTest` testa a leitura em voz alta num Android simulado (Robolectric).
- **O APK num Android**: `PORE_APK=Pore.apk node --test android/tests/device.test.mjs` instala o APK no emulador que o `adb` achar e usa o app como uma pessoa. O que houver do app naquele aparelho é apagado.

## Executar como software instalado no Windows (Desktop)

Para só usar, baixe o instalador da release mais recente: [`Pore-Setup.exe`](https://github.com/PerfeitoChaves/pore-notes/releases/latest/download/Pore-Setup.exe). Ele instala para o seu usuário, sem pedir administrador, e já traz o Node.js, então não precisa instalar mais nada. Requer Windows 10 ou 11 de 64 bits com o WebView2, que já vem no Windows 11. Se o pore. já estiver instalado, o instalador mostra a versão de agora e a nova e atualiza no lugar (mesma pasta, sem perguntar de novo pelo atalho).

As notas não ficam na pasta do programa: ficam em `%LOCALAPPDATA%\PoreNotes` e na cópia local em `Documentos\PoreVault`. Por isso atualizar ou desinstalar não apaga nada. O instalador não é assinado digitalmente, então o Windows pode mostrar o aviso do SmartScreen: clique em **Mais informações → Executar assim mesmo**.

### Cofre

O botão **Cofre**, na barra da esquerda, guarda arquivos embaralhados no disco. Eles só abrem no pore. deste PC, com uma senha que é só do Cofre:

- arraste arquivos ou pastas para dentro, ou use **Adicionar**. Vai uma cópia: os originais continuam onde estavam, sem proteção, até você usar **Apagar os originais**. O pore. confere cada cópia antes de apagar o original dela, e o que ele apaga não passa pela Lixeira;
- fotos, vídeos, áudios, PDFs, textos, documentos do Office e o que está dentro de um ZIP abrem ali mesmo, sem deixar uma cópia aberta no disco;
- **Salvar fora do Cofre** grava uma cópia, sem proteção, onde você escolher;
- ele tranca no botão **Trancar**, depois de 5 minutos sem uso, ao fechar a janela do pore., ao bloquear o Windows (Win+L) e quando o PC dorme. Fechar a janela e bloquear esperam terminar o que está entrando ou saindo. Quando o PC dorme, corta na hora.

**Quem esquece a senha perde os arquivos.** Ninguém consegue recuperar, nem o pore.

O que ele protege, e o que não protege:

- No disco, em `Documentos\PoreVault\cofre`, fica tudo embaralhado com AES-256-GCM, e a chave só sai com a senha (scrypt). Nomes, pastas e miniaturas também. Quem abre essa pasta vê quantos arquivos são, o tamanho de cada um e quando entraram.
- O Cofre não vai para o Google Drive nem para os backups do pore. Para ter uma cópia de segurança, copie a pasta `cofre` inteira: ela continua embaralhada e abre com a mesma senha.
- Não dá para arrastar para fora, imprimir ou abrir em outro programa direto do Cofre, porque isso deixaria uma cópia aberta no disco.
- O original apagado ainda pode ser recuperado por programas feitos para isso, e o Explorador do Windows guarda miniaturas das pastas que você abriu.
- Com o Cofre aberto, um vírus no PC vê o que você vê. Ao hibernar, o Windows grava a memória no disco, e o que você tinha acabado de abrir pode ir junto.

### Histórico de cópias (Ctrl+Alt+V)

Com o pore. aberto na bandeja, tudo que você copia (Ctrl+C) em qualquer programa fica guardado: texto, imagens, GIFs e arquivos. São até 1000 itens mais os fixados (dá para mudar), e o histórico sobrevive a reiniciar o PC. **Ctrl+Alt+V** abre a janela em cima do programa em que você está: filtros (Tudo, Texto, Links, Imagens, Arquivos, Fixados), miniatura em cada item e uma prévia grande do item selecionado (o GIF anima). A janela pode ser arrastada pelo topo e redimensionada pelas bordas, e lembra o tamanho:

- digite para buscar (ignora acentos; várias palavras filtram juntas; acha arquivos pelo nome e imagens com "imagem" ou "gif"); **Tab** troca o filtro;
- **Enter** ou clique cola; **Shift+Enter** cola só o texto, sem formatação (num item de arquivos, cola os caminhos como texto); **Ctrl+1…9** cola direto um dos 9 primeiros; **Ctrl+C** só copia, sem colar;
- **Ctrl+P** fixa (o item fixado fica no topo e não sai com o limite nem ao limpar);
- **Ctrl+E** edita o texto ali mesmo (**Ctrl+S** salva, **Esc** cancela; fechar a janela salva o que você digitou);
- **Ctrl+O** abre o item numa janela grande: texto inteiro com letra ajustável, quebra de linha e fonte mono, imagem em tamanho real, todos os arquivos de uma cópia;
- **Del** apaga, com **Desfazer** (Ctrl+Z) logo depois; um item fixado pede confirmação;
- passar o mouse num item mostra os botões de fixar, ver e apagar; o clique direito (ou o botão ⋯) tem o resto: salvar como nota, abrir link no navegador, salvar imagem como, mostrar o arquivo na pasta;
- copiar o mesmo texto, imagem ou arquivo de novo não duplica: ele só sobe pro topo.

A engrenagem (**Ctrl+,**) abre a memória do histórico: quantos itens guardar (100 a 5.000), quanto espaço dar para imagens e arquivos (256 MB a 10 GB), apagar sozinho o que não for usado há um dia, uma semana, um mês, três meses ou um ano, e se guarda imagens e arquivos. Antes de aplicar um limite menor ela mostra quantos itens antigos vão sair e pede confirmação; os fixados nunca saem.

Arquivos copiados no Explorador ficam guardados pelo caminho e colam de volta como arquivo. Imagens e GIFs de até 25 MB entre eles também ganham uma cópia guardada, então ainda colam mesmo se o original for apagado ou estiver numa pasta temporária. O GIF colado vai como arquivo `.gif`, que é como os apps de chat mantêm a animação. Atenção: quando você usa "Copiar imagem" num GIF no navegador, o navegador costuma entregar só o primeiro quadro; para manter a animação, copie o arquivo.

O histórico fica só neste PC, em `%LOCALAPPDATA%\PoreNotes\clipboard-history.bin`, com as imagens em `clipboard-blobs` na mesma pasta, tudo criptografado para o seu usuário do Windows (DPAPI), e **nunca vai para o Google Drive**. Imagens e cópias de arquivos ocupam até 1 GB por padrão (os fixados não contam); passando disso, os itens mais antigos saem primeiro. Senhas copiadas de gerenciadores que marcam a cópia como privada (Bitwarden, 1Password, KeePass etc.) não entram. Pelo menu da bandeja dá para pausar o histórico ou limpar tudo menos os fixados.

Para compilar a partir do código:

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
