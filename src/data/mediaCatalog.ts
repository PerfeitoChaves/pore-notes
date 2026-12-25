import type {
  EditorFont,
  HighlightColor,
  InlineFont,
  InlineSize,
  PostitColor,
  TextColor,
  UnderlineStyle,
} from '../types/note';

export interface FontOption {
  id: EditorFont;
  label: string;
  category: 'Sans' | 'Mono' | 'Serif' | 'Manuscrita';
  cssVar: string;
  preview: string;
}

export const FONT_OPTIONS: FontOption[] = [
  { id: 'figtree', label: 'Figtree', category: 'Sans', cssVar: 'var(--font-figtree)', preview: 'Redonda e leve' },
  { id: 'inter', label: 'Inter', category: 'Sans', cssVar: 'var(--font-inter)', preview: 'Clareza neutra' },
  { id: 'plex', label: 'IBM Plex Sans', category: 'Sans', cssVar: 'var(--font-plex)', preview: 'Editorial técnica' },
  { id: 'space', label: 'Space Grotesk', category: 'Sans', cssVar: 'var(--font-space)', preview: 'Geométrica moderna' },
  { id: 'jetbrains', label: 'JetBrains Mono', category: 'Mono', cssVar: 'var(--font-jetbrains)', preview: 'Código nítido' },
  { id: 'fira', label: 'Fira Code', category: 'Mono', cssVar: 'var(--font-fira)', preview: 'Ligaduras limpas' },
  { id: 'newsreader', label: 'Newsreader', category: 'Serif', cssVar: 'var(--font-newsreader)', preview: 'Leitura literária' },
  { id: 'lora', label: 'Lora', category: 'Serif', cssVar: 'var(--font-lora)', preview: 'Serifa contemporânea' },
  { id: 'caveat', label: 'Caveat', category: 'Manuscrita', cssVar: 'var(--font-caveat)', preview: 'Notas à mão' },
];

export const INLINE_SIZE_OPTIONS: { id: InlineSize; label: string; short: string }[] = [
  { id: 'sm', label: 'Pequeno', short: 'P' },
  { id: 'md', label: 'Normal', short: 'M' },
  { id: 'lg', label: 'Grande', short: 'G' },
  { id: 'xl', label: 'Extra grande', short: 'GG' },
  { id: '2xl', label: 'Título', short: '2X' },
];

export const INLINE_FONT_OPTIONS: { id: InlineFont; label: string }[] = [
  { id: 'sans', label: 'Sans' },
  { id: 'mono', label: 'Mono' },
  { id: 'serif', label: 'Serif' },
  { id: 'hand', label: 'Manuscrita' },
];

export const TEXT_COLORS: {
  id: TextColor;
  label: string;
  swatch: string;
  darkSwatch: string;
}[] = [
  { id: 'cinza', label: 'Cinza suave', swatch: '#586579', darkSwatch: '#94a3b8' },
  { id: 'marrom', label: 'Marrom sépia', swatch: '#6f4518', darkSwatch: '#d29b68' },
  { id: 'vermelho', label: 'Vermelho coral', swatch: '#c71e1e', darkSwatch: '#f87171' },
  { id: 'laranja', label: 'Laranja âmbar', swatch: '#ad4500', darkSwatch: '#fb923c' },
  { id: 'amarelo', label: 'Ouro ocre', swatch: '#885d00', darkSwatch: '#facc15' },
  { id: 'verde', label: 'Verde esmeralda', swatch: '#0e7536', darkSwatch: '#4ade80' },
  { id: 'azul', label: 'Azul cobalto', swatch: '#1d4ed8', darkSwatch: '#60a5fa' },
  { id: 'roxo', label: 'Roxo violeta', swatch: '#6d28d9', darkSwatch: '#c084fc' },
  { id: 'rosa', label: 'Rosa magenta', swatch: '#b3165a', darkSwatch: '#f472b6' },
];

export const HIGHLIGHT_COLORS: { id: HighlightColor; label: string; swatch: string }[] = [
  { id: 'amarelo', label: 'Amarelo suave', swatch: '#f5e68c' },
  { id: 'laranja', label: 'Laranja pêssego', swatch: '#fbd3a8' },
  { id: 'vermelho', label: 'Vermelho coral', swatch: '#fbc4c4' },
  { id: 'rosa', label: 'Rosa pálido', swatch: '#f3c6d3' },
  { id: 'roxo', label: 'Roxo lavanda', swatch: '#dfd0fb' },
  { id: 'azul', label: 'Azul gelo', swatch: '#bfdcf5' },
  { id: 'verde', label: 'Verde menta', swatch: '#b9e4c9' },
  { id: 'marrom', label: 'Marrom areia', swatch: '#e5d4c0' },
  { id: 'cinza', label: 'Cinza neutro', swatch: '#d4d4d4' },
];

export const UNDERLINE_STYLES: { id: UnderlineStyle; label: string; desc: string }[] = [
  { id: 'solido', label: 'Contínuo', desc: 'Sublinhado clássico fino' },
  { id: 'ondulado', label: 'Ondulado', desc: 'Linha ondulada de ênfase ou revisão' },
  { id: 'duplo', label: 'Duplo', desc: 'Traço duplo editorial' },
  { id: 'tracejado', label: 'Tracejado', desc: 'Linha tracejada para termos' },
  { id: 'grifo', label: 'Barra baixa', desc: 'Faixa inferior espessa de destaque' },
];

export const POSTIT_COLORS: { id: PostitColor; label: string; swatch: string }[] = [
  { id: 'amarelo', label: 'Papel amarelo', swatch: '#f7ebb3' },
  { id: 'cinza', label: 'Cinza papel', swatch: '#e5e5e5' },
  { id: 'preto', label: 'Grafite sólido', swatch: '#171717' },
  { id: 'verde', label: 'Verde sálvia', swatch: '#d5ebd8' },
  { id: 'rosa', label: 'Rosa suave', swatch: '#f5d6de' },
  { id: 'azul', label: 'Azul névoa', swatch: '#d4e5f7' },
];

export const CODE_LANGUAGES = [
  'texto',
  'mermaid',
  'math',
  'typescript',
  'javascript',
  'python',
  'html',
  'css',
  'json',
  'bash',
  'sql',
];

export interface EmojiItem {
  char: string;
  name: string;
  keywords: string;
}

export interface EmojiCategory {
  id: string;
  label: string;
  items: EmojiItem[];
}

export const EMOJI_CATEGORIES: EmojiCategory[] = [
  {
    id: 'essenciais',
    label: 'Essenciais',
    items: [
      { char: '✨', name: 'Brilhos', keywords: 'estrela magia destaque brilho' },
      { char: '📝', name: 'Anotação', keywords: 'nota caderno escrever lapis' },
      { char: '📌', name: 'Alfinete', keywords: 'fixar pin importante' },
      { char: '💡', name: 'Ideia', keywords: 'lampada insight pensamento' },
      { char: '🔥', name: 'Fogo', keywords: 'quente destaque prioridade' },
      { char: '⚡', name: 'Raio', keywords: 'rapido energia velocidade' },
      { char: '🎯', name: 'Alvo', keywords: 'meta foco objetivo' },
      { char: '✅', name: 'Concluído', keywords: 'check feito pronto ok' },
      { char: '⏳', name: 'Ampulheta', keywords: 'tempo espera prazo' },
      { char: '🚀', name: 'Foguete', keywords: 'lancamento rapido projeto' },
      { char: '🌿', name: 'Folha', keywords: 'calma natureza leve' },
      { char: '🖤', name: 'Coração preto', keywords: 'amor favorito minimal' },
      { char: '🔖', name: 'Marcador', keywords: 'tag salvar pagina' },
      { char: '📎', name: 'Clipe', keywords: 'anexo arquivo documento' },
      { char: '🗂️', name: 'Arquivo', keywords: 'pasta organizar notas' },
      { char: '🧩', name: 'Quebra-cabeça', keywords: 'peca solucao ideia' },
    ],
  },
  {
    id: 'rostos',
    label: 'Expressões',
    items: [
      { char: '😀', name: 'Sorrindo', keywords: 'feliz alegria sorriso' },
      { char: '😊', name: 'Contente', keywords: 'sorriso gentil bom' },
      { char: '🤔', name: 'Pensando', keywords: 'duvida reflexao ideia' },
      { char: '🤯', name: 'Mente explodindo', keywords: 'uau surpresa incrivel' },
      { char: '😎', name: 'Confiante', keywords: 'legal oculos estilo' },
      { char: '🥳', name: 'Festa', keywords: 'comemoracao parabens' },
      { char: '😌', name: 'Tranquilo', keywords: 'paz zen calma' },
      { char: '🫡', name: 'Saudação', keywords: 'combinado feito ok' },
      { char: '🙌', name: 'Mãos ao alto', keywords: 'vitoria comemorar' },
      { char: '👏', name: 'Palmas', keywords: 'aplauso parabens' },
      { char: '👍', name: 'Positivo', keywords: 'joinha aprovar sim' },
      { char: '👀', name: 'Olhos', keywords: 'olhar ver atencao' },
      { char: '💪', name: 'Força', keywords: 'foco energia trabalho' },
      { char: '🧠', name: 'Cérebro', keywords: 'mente pensar estudo' },
      { char: '☕', name: 'Café', keywords: 'manha pausa cafeina' },
      { char: '🎧', name: 'Fones', keywords: 'musica foco concentracao' },
    ],
  },
  {
    id: 'trabalho',
    label: 'Trabalho & Estudo',
    items: [
      { char: '💻', name: 'Notebook', keywords: 'codigo computador dev' },
      { char: '📐', name: 'Esquadro', keywords: 'design medida alinhar' },
      { char: '📊', name: 'Gráfico', keywords: 'dados tabela metrica' },
      { char: '📅', name: 'Calendário', keywords: 'data agenda reuniao' },
      { char: '📚', name: 'Livros', keywords: 'leitura estudo pesquisa' },
      { char: '🔍', name: 'Lupa', keywords: 'buscar pesquisa detalhe' },
      { char: '⚙️', name: 'Engrenagem', keywords: 'configurar sistema ajuste' },
      { char: '🔗', name: 'Link', keywords: 'conexao referencia url' },
      { char: '🔒', name: 'Cadeado', keywords: 'privado senha seguro' },
      { char: '📣', name: 'Megafone', keywords: 'aviso anuncio destaque' },
      { char: '🏆', name: 'Troféu', keywords: 'meta conquista premio' },
      { char: '🧭', name: 'Bússola', keywords: 'direcao caminho guia' },
      { char: '🧪', name: 'Tubo de ensaio', keywords: 'teste experimento lab' },
      { char: '📄', name: 'Página', keywords: 'documento subpagina texto' },
      { char: '🗃️', name: 'Caixa arquivo', keywords: 'organizar colecao' },
      { char: '🔔', name: 'Sino', keywords: 'lembrete alerta' },
    ],
  },
  {
    id: 'simbolos',
    label: 'Símbolos',
    items: [
      { char: '◾', name: 'Quadrado preto', keywords: 'ponto lista minimal' },
      { char: '◽', name: 'Quadrado branco', keywords: 'ponto caixa minimal' },
      { char: '🔷', name: 'Losango', keywords: 'marcador simbolo' },
      { char: '➡️', name: 'Seta direita', keywords: 'fluxo proximo' },
      { char: '⭐', name: 'Estrela', keywords: 'favorito destaque' },
      { char: '🌟', name: 'Estrela brilhante', keywords: 'favorito destaque' },
      { char: '⚠️', name: 'Alerta', keywords: 'atencao cuidado aviso' },
      { char: '❓', name: 'Dúvida', keywords: 'pergunta questao' },
      { char: '❗', name: 'Exclamação', keywords: 'importante urgente' },
      { char: '💯', name: '100 pontos', keywords: 'perfeito total' },
      { char: '♾️', name: 'Infinito', keywords: 'continuo ciclo' },
      { char: '⭕', name: 'Círculo', keywords: 'marcar ponto' },
      { char: '❌', name: 'Cancelar', keywords: 'erro nao fechar' },
      { char: '➕', name: 'Mais', keywords: 'adicionar novo' },
      { char: '➖', name: 'Menos', keywords: 'remover divisor' },
      { char: '〰️', name: 'Onda', keywords: 'linha separar' },
    ],
  },
];

export interface AnimatedEmojiItem {
  code: string;
  fallback: string;
  name: string;
  keywords: string;
}

export const ANIMATED_EMOJIS: AnimatedEmojiItem[] = [
  { code: '1f525', fallback: '🔥', name: 'Fogo', keywords: 'fogo quente hype destaque' },
  { code: '2728', fallback: '✨', name: 'Brilhos', keywords: 'brilho magia estrela' },
  { code: '1f680', fallback: '🚀', name: 'Foguete', keywords: 'foguete lancamento rapido' },
  { code: '1f4a1', fallback: '💡', name: 'Ideia', keywords: 'lampada insight ideia' },
  { code: '1f389', fallback: '🎉', name: 'Confete', keywords: 'festa comemorar sucesso' },
  { code: '2764', fallback: '❤️', name: 'Coração', keywords: 'amor coracao gostei' },
  { code: '1f44f', fallback: '👏', name: 'Palmas', keywords: 'palmas aplauso parabens' },
  { code: '1f914', fallback: '🤔', name: 'Pensativo', keywords: 'pensar duvida refletir' },
  { code: '1f602', fallback: '😂', name: 'Riso', keywords: 'rir engracado humor' },
  { code: '1f60d', fallback: '😍', name: 'Apaixonado', keywords: 'amar lindo adorar' },
  { code: '1f92f', fallback: '🤯', name: 'Mente explodindo', keywords: 'uau surpresa choque' },
  { code: '26a1', fallback: '⚡', name: 'Raio', keywords: 'energia rapido forca' },
  { code: '1f3af', fallback: '🎯', name: 'Alvo', keywords: 'foco meta objetivo' },
  { code: '2705', fallback: '✅', name: 'Check', keywords: 'feito concluido pronto' },
  { code: '1f440', fallback: '👀', name: 'Olhos', keywords: 'olhar atento observar' },
  { code: '1f64c', fallback: '🙌', name: 'Comemoração', keywords: 'vitoria celebracao' },
  { code: '1f52e', fallback: '🔮', name: 'Cristal', keywords: 'futuro visao previsao' },
  { code: '1f308', fallback: '🌈', name: 'Arco-íris', keywords: 'cor positivo leve' },
  { code: '2615', fallback: '☕', name: 'Café', keywords: 'cafe manha pausa' },
  { code: '1f31f', fallback: '🌟', name: 'Estrela brilhante', keywords: 'estrela destaque' },
  { code: '1f4aa', fallback: '💪', name: 'Força', keywords: 'determinacao trabalho' },
  { code: '1f60e', fallback: '😎', name: 'Estilo', keywords: 'confiante oculos' },
  { code: '1f973', fallback: '🥳', name: 'Celebração', keywords: 'festa aniversario' },
  { code: '1f496', fallback: '💖', name: 'Coração brilhante', keywords: 'carinho amor' },
  { code: '1f44d', fallback: '👍', name: 'Positivo', keywords: 'aprovado ok sim' },
  { code: '1f3c6', fallback: '🏆', name: 'Troféu', keywords: 'conquista vitoria' },
  { code: '1f331', fallback: '🌱', name: 'Broto', keywords: 'crescimento novo ideia' },
  { code: '1f514', fallback: '🔔', name: 'Sino', keywords: 'alerta lembrete' },
  { code: '1f4af', fallback: '💯', name: '100%', keywords: 'cem perfeito completo' },
  { code: '1f422', fallback: '🐢', name: 'Tartaruga', keywords: 'calma devagar zen' },
  { code: '1f431', fallback: '🐱', name: 'Gato', keywords: 'gatinho fofo' },
  { code: '1f47e', fallback: '👾', name: 'Pixel alien', keywords: 'jogo retro codigo' },
];

export interface CuratedGifItem {
  id: string;
  label: string;
  category: 'Reações' | 'Foco' | 'Sucesso' | 'Diversos';
  url: string;
  keywords: string;
}

export const CURATED_GIFS: CuratedGifItem[] = [
  {
    id: 'gif-rocket',
    label: 'Decolar projeto',
    category: 'Sucesso',
    url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f680/512.gif',
    keywords: 'foguete lancar projeto rapido',
  },
  {
    id: 'gif-sparkles',
    label: 'Destaque mágico',
    category: 'Foco',
    url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/2728/512.gif',
    keywords: 'brilhos destaque especial',
  },
  {
    id: 'gif-fire',
    label: 'Em chamas',
    category: 'Reações',
    url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f525/512.gif',
    keywords: 'fogo intenso prioridade',
  },
  {
    id: 'gif-idea',
    label: 'Nova ideia',
    category: 'Foco',
    url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f4a1/512.gif',
    keywords: 'lampada insight criativo',
  },
  {
    id: 'gif-party',
    label: 'Comemoração',
    category: 'Sucesso',
    url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f389/512.gif',
    keywords: 'confete festa meta batida',
  },
  {
    id: 'gif-mindblown',
    label: 'Incrível',
    category: 'Reações',
    url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f92f/512.gif',
    keywords: 'surpresa uau mente explodindo',
  },
  {
    id: 'gif-clap',
    label: 'Aplausos',
    category: 'Reações',
    url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f44f/512.gif',
    keywords: 'palmas parabens reconhecimento',
  },
  {
    id: 'gif-coffee',
    label: 'Pausa pro café',
    category: 'Foco',
    url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/2615/512.gif',
    keywords: 'cafe pausa manha trabalho',
  },
  {
    id: 'gif-target',
    label: 'No alvo',
    category: 'Foco',
    url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f3af/512.gif',
    keywords: 'alvo meta precisao',
  },
  {
    id: 'gif-trophy',
    label: 'Conquista',
    category: 'Sucesso',
    url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f3c6/512.gif',
    keywords: 'trofeu premio entrega',
  },
  {
    id: 'gif-turtle',
    label: 'Passo calmo',
    category: 'Diversos',
    url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f422/512.gif',
    keywords: 'tartaruga calma ritmo',
  },
  {
    id: 'gif-alien',
    label: 'Modo dev',
    category: 'Diversos',
    url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f47e/512.gif',
    keywords: 'pixel retro jogo codigo',
  },
];
