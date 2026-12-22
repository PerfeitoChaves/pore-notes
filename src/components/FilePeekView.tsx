import { memo, useMemo } from 'react';
import type { FilePeek } from '../lib/filePeek';
import { fileGroupOf } from '../lib/sidePanel';
import { tokenizeCode } from '../lib/syntaxHighlight';
import { FileGlyph, fileTint } from './FileGlyph';
import { safePage } from './readers/TextReader';
import { SlideView, slidePictures } from './readers/SlidesReader';
import { useBlobUrls } from './readers/useFile';

const NO_SLIDES: never[] = [];

/** The beginning of a file, drawn small. Only a picture of it: nothing in here can be pressed. */
export const FilePeekView = memo(function FilePeekView({ peek }: { peek: FilePeek }) {
  const slides = peek.kind === 'slide' ? peek.slide : null;
  const urls = useBlobUrls(useMemo(() => slidePictures(slides ? [slides] : NO_SLIDES), [slides]));
  switch (peek.kind) {
    case 'page':
      return <img className="peek-paper" src={peek.url} alt="" decoding="async" />;
    case 'slide':
      return (
        <div className="peek-slide">
          <SlideView deck={peek.deck} slide={peek.slide} urls={urls} />
        </div>
      );
    case 'web':
      return (
        <div className="peek-web">
          <iframe
            sandbox=""
            tabIndex={-1}
            title=""
            srcDoc={safePage(peek.html)}
          />
        </div>
      );
    case 'table':
      return (
        <table className="peek-table">
          <tbody>
            {peek.rows.map((row, r) => (
              <tr key={r}>
                {Array.from({ length: Math.max(...peek.rows.map((cells) => cells.length)) }, (_, c) => (
                  <td key={c}>{row[c]}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    case 'names':
      return (
        <ul className="peek-names">
          {peek.names.map((name, i) => (
            <li key={i} style={fileTint(fileGroupOf({ name, mime: '' }))}>
              <FileGlyph item={{ name, mime: '' }} size={12} />
              <span>{name}</span>
            </li>
          ))}
          {peek.more > 0 && <li className="peek-more">e mais {peek.more.toLocaleString('pt-BR')}</li>}
        </ul>
      );
    case 'code':
      return (
        <pre className="peek-paper peek-code">
          {tokenizeCode(peek.text, peek.language).map((token, i) => (
            <span key={i} className={token.type === 'plain' ? undefined : `tok-${token.type}`}>
              {token.text}
            </span>
          ))}
        </pre>
      );
    case 'words':
      return (
        <div className="peek-paper peek-words">
          {peek.lines.map((line, i) => (
            <p key={i} data-as={line.as}>
              {line.text}
            </p>
          ))}
        </div>
      );
    case 'document':
      return (
        <div className="peek-paper peek-words">
          {peek.blocks.map((block, i) => {
            if (block.type === 'image') return null;
            if (block.type === 'table') {
              return (
                <table key={i} className="peek-table">
                  <tbody>
                    {block.rows.slice(0, 6).map((row, r) => (
                      <tr key={r}>
                        {row.map((cell, c) => (
                          <td key={c}>{cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              );
            }
            const { style, runs } = block.paragraph;
            return (
              <p key={i} data-as={/^h\d$/.test(style) ? 'title' : style === 'list' ? 'item' : 'text'}>
                {runs.map((run) => run.text).join('')}
              </p>
            );
          })}
        </div>
      );
  }
});
