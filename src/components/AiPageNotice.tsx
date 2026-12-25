import type { PageRead } from '../lib/aiRag';

/** Tells how much of the page the AI was given, when it did not fit whole. */
export function AiPageNotice({ read, tip }: { read: PageRead | null; tip?: string }) {
  if (!read || read.share === 1) return null;
  return (
    <div className="ai-inline-notice">
      <span>
        Página longa para este motor: a IA leu só o começo ({Math.floor(read.share * 100)}%).{tip && ` ${tip}`}
      </span>
    </div>
  );
}
