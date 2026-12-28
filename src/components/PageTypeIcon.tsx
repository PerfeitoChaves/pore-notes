import type { IconSize } from '../lib/iconScale';
import type { PageType } from '../types/note';
import {
  BookOpenIcon,
  CalendarGridIcon,
  CalendarIcon,
  CanvasBoardIcon,
  CreditCardIcon,
  DatabaseIcon,
  DumbbellIcon,
  EventsIcon,
  FileDocIcon,
  FlashcardsIcon,
  FolderIcon,
  HashFeedIcon,
  KanbanIcon,
  ListChecksIcon,
  QuadrantIcon,
} from './Icons';

interface PageTypeIconProps {
  type: PageType;
  size?: IconSize;
}

export function PageTypeIcon({ type, size = 14 }: PageTypeIconProps) {
  switch (type) {
    case 'database':
      return <DatabaseIcon size={size} />;
    case 'flashcards':
      return <FlashcardsIcon size={size} />;
    case 'agenda':
      return <CalendarIcon size={size} />;
    case 'book':
      return <BookOpenIcon size={size} />;
    case 'calendar':
      return <CalendarGridIcon size={size} />;
    case 'finances':
      return <CreditCardIcon size={size} />;
    case 'events':
      return <EventsIcon size={size} />;
    case 'library':
      return <FolderIcon size={size} />;
    case 'kanban':
      return <KanbanIcon size={size} />;
    case 'matrix':
      return <QuadrantIcon size={size} />;
    case 'checklist':
      return <ListChecksIcon size={size} />;
    case 'stream':
      return <HashFeedIcon size={size} />;
    case 'canvas':
      return <CanvasBoardIcon size={size} />;
    case 'routine':
      return <DumbbellIcon size={size} />;
    case 'note':
    default:
      return <FileDocIcon size={size} />;
  }
}
