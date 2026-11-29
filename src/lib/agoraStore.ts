/**
 * "Agora" (barra lateral): grupos de abas/notas e tags das abas.
 * Itens são identificados por chave: "tab:<id>" (aba do navegador) ou
 * "note:<id>" (nota aberta). Fica no localStorage deste computador.
 */

export type AgoraColor = 'gray' | 'blue' | 'violet' | 'emerald' | 'amber' | 'rose';

export interface AgoraGroup {
  id: string;
  name: string;
  color: AgoraColor;
  collapsed: boolean;
  members: string[];
}

export interface AgoraState {
  groups: AgoraGroup[];
  /** Tags de abas do navegador (nas notas a tag vira #tag no texto). */
  tags: Record<string, string[]>;
}

export const AGORA_COLORS: AgoraColor[] = ['blue', 'violet', 'emerald', 'amber', 'rose', 'gray'];

const KEY = 'pore_agora_v1';
let cache: AgoraState | null = null;
const listeners = new Set<(s: AgoraState) => void>();

function load(): AgoraState {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<AgoraState>) : null;
    cache = {
      groups: Array.isArray(parsed?.groups)
        ? parsed!.groups.filter(
            (g): g is AgoraGroup =>
              Boolean(g) && typeof g.id === 'string' && Array.isArray(g.members),
          )
        : [],
      tags: parsed?.tags && typeof parsed.tags === 'object' ? parsed.tags : {},
    };
  } catch {
    cache = { groups: [], tags: {} };
  }
  return cache;
}

function commit(next: AgoraState): void {
  cache = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // sem armazenamento: vale só nesta sessão
  }
  listeners.forEach((cb) => cb(next));
}

export function getAgora(): AgoraState {
  return load();
}

export function subscribeAgora(cb: (s: AgoraState) => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

function withoutMembers(groups: AgoraGroup[], keys: string[]): AgoraGroup[] {
  const drop = new Set(keys);
  return groups
    .map((g) => ({ ...g, members: g.members.filter((m) => !drop.has(m)) }))
    .filter((g) => g.members.length > 0);
}

/** Cria um grupo com estes itens (tirando-os de outros grupos). */
export function createGroup(keys: string[], name = 'Grupo'): string {
  const cur = load();
  const id = `grp_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const used = new Set(cur.groups.map((g) => g.color));
  const color = AGORA_COLORS.find((c) => !used.has(c)) ?? 'blue';
  const unique = [...new Set(keys)];
  commit({
    ...cur,
    groups: [...withoutMembers(cur.groups, unique), { id, name, color, collapsed: false, members: unique }],
  });
  return id;
}

export function addToGroup(groupId: string, keys: string[]): void {
  const cur = load();
  if (!cur.groups.some((g) => g.id === groupId)) return;
  const groups = cur.groups
    .map((g) =>
      g.id === groupId
        ? { ...g, members: [...g.members.filter((m) => !keys.includes(m)), ...keys] }
        : { ...g, members: g.members.filter((m) => !keys.includes(m)) },
    )
    .filter((g) => g.members.length > 0);
  commit({ ...cur, groups });
}

export function removeFromGroups(keys: string[]): void {
  const cur = load();
  commit({ ...cur, groups: withoutMembers(cur.groups, keys) });
}

export function patchGroup(groupId: string, patch: Partial<Omit<AgoraGroup, 'id' | 'members'>>): void {
  const cur = load();
  commit({ ...cur, groups: cur.groups.map((g) => (g.id === groupId ? { ...g, ...patch } : g)) });
}

export function ungroup(groupId: string): void {
  const cur = load();
  commit({ ...cur, groups: cur.groups.filter((g) => g.id !== groupId) });
}

export function addTabTags(keys: string[], tag: string): void {
  const clean = tag.replace(/^#/, '').trim().toLowerCase();
  if (!clean) return;
  const cur = load();
  const tags = { ...cur.tags };
  for (const k of keys) {
    const list = tags[k] ?? [];
    if (!list.includes(clean)) tags[k] = [...list, clean];
  }
  commit({ ...cur, tags });
}

export function removeTabTag(key: string, tag: string): void {
  const cur = load();
  const list = (cur.tags[key] ?? []).filter((t) => t !== tag);
  const tags = { ...cur.tags };
  if (list.length) tags[key] = list;
  else delete tags[key];
  commit({ ...cur, tags });
}

/**
 * Tira de grupos/tags as ABAS que não existem mais. Notas ficam (podem estar
 * só fechadas por enquanto; quando reabrir, volta pro grupo).
 */
export function pruneAgora(existing: Set<string>): void {
  const cur = load();
  const keep = (m: string) => m.startsWith('note:') || existing.has(m);
  const groups = cur.groups
    .map((g) => ({ ...g, members: g.members.filter(keep) }))
    .filter((g) => g.members.length > 0);
  const tags: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(cur.tags)) if (existing.has(k) || k.startsWith('note:')) tags[k] = v;
  const changed =
    groups.length !== cur.groups.length ||
    groups.some((g, i) => g.members.length !== cur.groups[i]?.members.length) ||
    Object.keys(tags).length !== Object.keys(cur.tags).length;
  if (changed) commit({ groups, tags });
}
