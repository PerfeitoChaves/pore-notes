import type { Mail } from '../lib/mailList';
import { plural } from '../lib/plural';
import { PaperclipIcon } from './Icons';

/** That something came with it, where there is no room to say what. */
export const MailClip = ({ mail: { files } }: { mail: Mail }) =>
  files.length > 0 && <span className="mail-clip" role="img" aria-label={plural(files.length, 'anexo', 'anexos')}><PaperclipIcon size={12} /></span>;
