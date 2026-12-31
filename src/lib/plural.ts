/** "1 parcela", "3 parcelas", "1.200 parcelas". */
export function plural(n: number, one: string, many: string): string {
  return `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;
}
