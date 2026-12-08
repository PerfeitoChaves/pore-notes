/**
 * Strips Markdown and pore. formatting syntax for a clean single-line sidebar preview.
 */
export function getPlainExcerpt(content: string, maxLen = 90): string {
  if (!content) return '';
  const cleaned = content
    .replace(/```[\s\S]*?```/g, ' [código] ')
    .replace(/:::postit(?:\[[a-z]+\])?\s*([^\n]*)\n([\s\S]*?):::/gi, '$1 $2')
    .replace(/:::prompt(?:\[collapsed=(?:true|false)\])?\s*([^\n]*)\n([\s\S]*?):::/gi, (_, t) =>
      t.trim() ? `Prompt: ${t.trim()}` : ' [prompt] ',
    )
    .replace(/:::(?:destaque|callout(?:\[[a-z]+\])?)(?:[^\n]*)\n([\s\S]*?):::/gi, '$1')
    .replace(/:::toggle(?:\[open=(?:true|false)\])?\s*([^\n]*)\n([\s\S]*?):::/gi, '$1 $2')
    .replace(/:::colunas(?:\[(?:2|3)\])?\s*\n([\s\S]*?):::/gi, (_, body: string) =>
      body.replace(/---col---/gi, ' '),
    )
    .replace(/:::audio\[([^\]]*)\]\([^)]*\)/gi, ' [áudio] ')
    .replace(/:::video\[([^\]]*)\]\([^)]*\)/gi, ' [vídeo] ')
    .replace(/:::file\[([^\]]*)\]\([^)]*\)/gi, ' [arquivo] ')
    .replace(/:::link\[([^\]]*)\]\([^)]*\)/gi, ' [link] ')
    .replace(/\[\[subpage:[^\]]+\]\]/g, '')
    .replace(/:anim:[0-9a-f_]+:([^:\n]+):/gi, '$1')
    .replace(/:icon:[a-z0-9-]+(?::[a-z]+)?:/gi, '')
    .replace(/\{(?:cor|color|size|font):[^}]+\}([\s\S]*?)\{\/(?:cor|color|size|font)\}/gi, '$1')
    .replace(/\{(sup|sub|kbd|caps)\}([\s\S]*?)\{\/\1\}/gi, '$2')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, ' [imagem] ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/^\s*[-*]\s+\[[ xX]\]\s+/gm, '')
    .replace(/^\s*(?:[-*+]|\d+\.)\s+/gm, '')
    .replace(/^\s*(?:-{3,}|\*{3,})\s*$/gm, ' ')
    .replace(/==\[[a-z]+\]|\+\+\[[a-z]+\]/gi, '')
    .replace(/(\*\*|__|~~|==|\+\+|!!|::|\|\||\*|_)/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen).trimEnd()}…`;
}
