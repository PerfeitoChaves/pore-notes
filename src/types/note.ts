export interface NoteLockPayload {
  v: 'aes-gcm' | 'fallback';
  salt: string;
  iv: string;
  ciphertext: string;
}

export type PageType =
  | 'note'
  | 'agenda'
  | 'kanban'
  | 'matrix'
  | 'checklist'
  | 'stream'
  | 'canvas'
  | 'routine';

export interface WorkspaceFolder {
  id: string;
  name: string;
  icon?: string;
  parentId: string | null;
  collapsed?: boolean;
  archived?: boolean;
  createdAt: number;
}

export interface WorkspaceCategory {
  id: string;
  name: string;
  folderId: string | null;
  collapsed?: boolean;
  createdAt: number;
}

export interface WorkspaceStructure {
  folders: WorkspaceFolder[];
  categories: WorkspaceCategory[];
}

export interface Note {
  id: string;
  title: string;
  content: string;
  pageType?: PageType;
  pinned: boolean;
  parentId: string | null;
  folderId?: string | null;
  categoryId?: string | null;
  icon?: string;
  archived?: boolean;
  lock?: NoteLockPayload;
  createdAt: number;
  updatedAt: number;
}

export type ViewMode = 'blocks' | 'markdown' | 'read' | 'split';

export type EditorFont =
  | 'inter'
  | 'plex'
  | 'space'
  | 'jetbrains'
  | 'fira'
  | 'newsreader'
  | 'lora'
  | 'caveat';

export type ThemeMode = 'light' | 'dark';

export type HighlightColor = 'amarelo' | 'cinza' | 'verde' | 'rosa' | 'azul';

export type PostitColor = 'amarelo' | 'cinza' | 'preto' | 'verde' | 'rosa' | 'azul';

export type InlineSize = 'sm' | 'md' | 'lg' | 'xl' | '2xl';

export type InlineFont = 'sans' | 'mono' | 'serif' | 'hand';

export type GifSize = 'sm' | 'md' | 'lg';

export type MediaAlignment = 'left' | 'center' | 'right';

export type AttachmentKind = 'pdf' | 'docx' | 'excel' | 'md';

export type TableAlignment = 'left' | 'center' | 'right';

export interface UserPrefs {
  theme: ThemeMode;
  font: EditorFont;
  fontSize: number;
  viewMode: ViewMode;
  sidebarOpen: boolean;
  autoLockMinutes: number;
}

export type SaveState = 'idle' | 'saving' | 'saved' | 'error';
