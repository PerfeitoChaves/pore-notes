import type { Note } from '../types/note';

/** Title of the page that receives what is added from the gallery or from files. */
export function dayPageTitle(kind: 'images' | 'files', now: number = Date.now()): string {
  const day = new Date(now).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });
  return `${kind === 'images' ? 'Imagens' : 'Arquivos'} de ${day}`;
}

/** Today's page, if it was already made and can still be written to. */
export function findDayPage(notes: Note[], title: string): Note | undefined {
  return notes.find((note) => note.title === title && (note.pageType ?? 'note') === 'note' && !note.lock && !note.lockedEdit);
}
