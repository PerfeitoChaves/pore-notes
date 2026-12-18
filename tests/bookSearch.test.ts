import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildOpenLibraryCoverUrl,
  extractIsbnQuery,
  mergeBookSearchResults,
  normalizeCoverUrl,
  parseGoogleBooksResponse,
  parseOpenLibraryResponse,
} from '../src/lib/bookSearch.ts';

describe('bookSearch', () => {
  it('detects ISBN-10 and ISBN-13 queries ignoring hyphens and spaces', () => {
    assert.equal(extractIsbnQuery('978-85-359-1066-3'), '9788535910663');
    assert.equal(extractIsbnQuery('ISBN: 0-201-63361-X'), '020163361X');
    assert.equal(extractIsbnQuery('Dom Casmurro'), null);
    assert.equal(extractIsbnQuery('12345'), null);
  });

  it('normalizes cover URLs cleanly', () => {
    assert.equal(
      buildOpenLibraryCoverUrl(12345, 'L'),
      'https://covers.openlibrary.org/b/id/12345-L.jpg?default=false',
    );
    assert.equal(
      normalizeCoverUrl('http://books.google.com/books/content?id=abc&printsec=frontcover&img=1&zoom=1&edge=curl'),
      'https://books.google.com/books/content?id=abc&printsec=frontcover&img=1&zoom=2',
    );
  });

  it('parses Open Library search payloads safely', () => {
    const res = parseOpenLibraryResponse({
      docs: [
        {
          key: '/works/OL1W',
          title: 'Dom Casmurro',
          author_name: ['Machado de Assis'],
          cover_i: 8228691,
          first_publish_year: 1899,
          isbn: ['1234567890', '9788535910663'],
          publisher: ['Companhia das Letras', 'Outra'],
          first_sentence: 'Uma noite destas...',
        },
        { title: '' },
      ],
    });
    assert.equal(res.length, 1);
    assert.equal(res[0].source, 'openlibrary');
    assert.equal(res[0].title, 'Dom Casmurro');
    assert.equal(res[0].author, 'Machado de Assis');
    assert.equal(res[0].publishedYear, '1899');
    assert.equal(res[0].isbn, '9788535910663');
    assert.equal(res[0].publisher, 'Companhia das Letras');
    assert.ok(res[0].coverUrl.includes('/8228691-L.jpg'));
  });

  it('parses Google Books volumes payloads safely', () => {
    const res = parseGoogleBooksResponse({
      items: [
        {
          id: 'vol1',
          volumeInfo: {
            title: 'Memórias Póstumas de Brás Cubas',
            authors: ['Machado de Assis'],
            publishedDate: '1881-01-01',
            publisher: 'Tipografia Nacional',
            description: 'Romance realista brasileiro.',
            industryIdentifiers: [
              { type: 'ISBN_10', identifier: '8535910660' },
              { type: 'ISBN_13', identifier: '9788535910663' },
            ],
            imageLinks: {
              thumbnail: 'http://books.google.com/books/content?id=1&zoom=1&edge=curl',
            },
          },
        },
      ],
    });
    assert.equal(res.length, 1);
    assert.equal(res[0].source, 'googlebooks');
    assert.equal(res[0].publishedYear, '1881');
    assert.equal(res[0].isbn, '9788535910663');
    assert.ok(res[0].coverUrl.startsWith('https://'));
    assert.ok(!res[0].coverUrl.includes('edge=curl'));
  });

  it('merges duplicates across sources, enriching metadata and keeping covers first', () => {
    const primary = parseGoogleBooksResponse({
      items: [
        {
          id: 'gb1',
          volumeInfo: {
            title: 'Dom Casmurro',
            authors: ['Machado de Assis'],
            publishedDate: '1899',
            description: 'Longer synopsis from Google Books',
            industryIdentifiers: [{ type: 'ISBN_13', identifier: '9788535910663' }],
          },
        },
        {
          id: 'gb2',
          volumeInfo: {
            title: 'Book Without Cover',
            authors: ['Some Author'],
          },
        },
      ],
    });
    const secondary = parseOpenLibraryResponse({
      docs: [
        {
          key: '/works/OL1W',
          title: 'Dom Casmurro',
          author_name: ['Machado de Assis'],
          cover_i: 999,
          isbn: ['9788535910663'],
          publisher: ['Garnier'],
        },
        {
          key: '/works/OL2W',
          title: 'Quincas Borba',
          author_name: ['Machado de Assis'],
          cover_i: 777,
        },
      ],
    });

    const merged = mergeBookSearchResults(primary, secondary);
    assert.equal(merged.length, 3);
    assert.equal(merged[0].title, 'Dom Casmurro');
    assert.ok(merged[0].coverUrl.includes('/999-L.jpg'));
    assert.equal(merged[0].description, 'Longer synopsis from Google Books');
    assert.equal(merged[0].publisher, 'Garnier');
    assert.equal(merged[1].title, 'Quincas Borba');
    assert.equal(merged[2].title, 'Book Without Cover');
  });
});
