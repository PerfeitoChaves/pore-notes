// Browser-executed module tests (real DOMParser, IndexedDB, Blob, File).
// Covers officeParsers (XML/DOCX/XLSX), vaultImporter, workspaceReplace, and knowledgeGraph.
import { strToU8, zipSync } from 'fflate';
import {
  getAllDescendantsByLocalName,
  getDirectChildrenByLocalName,
  getFirstDescendantByLocalName,
  parseDocxBlob,
  parseExcelBlob,
  parseRelationships,
} from '../../src/lib/officeParsers';
import { parseVaultImportFiles } from '../../src/lib/vaultImporter';
import { replaceAcrossNotes, searchWorkspaceNotes } from '../../src/lib/workspaceReplace';
import { buildKnowledgeGraph } from '../../src/lib/knowledgeGraph';
import type { Note } from '../../src/types/note';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

function assertEqual<T>(actual: T, expected: T, msg: string): void {
  if (actual !== expected) {
    throw new Error(`${msg}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function makeNote(partial: Partial<Note> & Pick<Note, 'id' | 'title'>): Note {
  return {
    content: '',
    folderId: null,
    parentId: null,
    pinned: false,
    archived: false,
    createdAt: 1,
    updatedAt: 1,
    ...partial,
  };
}

async function testOfficeXmlParsers() {
  const xml = `<root xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
    <a id="1"><b id="2"><c id="3"/></b><b id="4"/></a>
  </root>`;
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const a = getFirstDescendantByLocalName(doc.documentElement, 'a');
  assert(a, 'should find <a>');
  assertEqual(getDirectChildrenByLocalName(a, 'b').length, 2, 'direct <b> count');
  assertEqual(getAllDescendantsByLocalName(a, 'c').length, 1, 'descendant <c> count');

  const relBytes = strToU8(
    `<Relationships>
      <Relationship Id="rId1" Target="../media/pic.png"/>
      <Relationship Id="rId2" Target="https://example.com" TargetMode="External"/>
    </Relationships>`,
  );
  const rels = parseRelationships(relBytes, 'word/sub');
  assertEqual(rels.get('rId1'), 'word/media/pic.png', 'relative relationship path');
  assertEqual(rels.has('rId2'), false, 'external relationship ignored');

  // Minimal DOCX with heading, formatted run, list item, table, and image
  const docXml = `<?xml version="1.0" encoding="UTF-8"?>
    <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
                xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
                xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
      <w:body>
        <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Título DOCX</w:t></w:r></w:p>
        <w:p><w:r><w:rPr><w:b/><w:i/></w:rPr><w:t>Importante</w:t></w:r></w:p>
        <w:p><w:pPr><w:pStyle w:val="ListBullet"/></w:pPr><w:r><w:t>Item 1</w:t></w:r></w:p>
        <w:tbl>
          <w:tr><w:tc><w:p><w:r><w:t>Col A</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Col B</w:t></w:r></w:p></w:tc></w:tr>
          <w:tr><w:tc><w:p><w:r><w:t>1|2</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>ok</w:t></w:r></w:p></w:tc></w:tr>
        </w:tbl>
        <w:p><w:drawing><a:blip r:embed="rIdImg"/></w:drawing></w:p>
      </w:body>
    </w:document>`;
  const docxRels = `<Relationships><Relationship Id="rIdImg" Target="media/dot.png"/></Relationships>`;
  const fakePng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const docxZip = zipSync({
    'word/document.xml': strToU8(docXml),
    'word/_rels/document.xml.rels': strToU8(docxRels),
    'word/media/dot.png': fakePng,
  });
  const docx = await parseDocxBlob(new Blob([docxZip]));
  assert(docx.markdown.includes('# Título DOCX'), 'DOCX H1 markdown');
  assert(docx.markdown.includes('***Importante***'), 'DOCX bold+italic markdown');
  assert(docx.markdown.includes('- Item 1'), 'DOCX list item markdown');
  assert(docx.markdown.includes('1\\|2'), 'DOCX escaped pipe in table');
  assert(docx.blocks.some((b) => b.type === 'image'), 'DOCX extracted embedded image');

  // Minimal XLSX with shared strings, boolean, percent style, and sparse column B
  const xlsxZip = zipSync({
    'xl/sharedStrings.xml': strToU8(`<sst><si><t>Receita</t></si></sst>`),
    'xl/styles.xml': strToU8(`<styleSheet><cellXfs><xf numFmtId="0"/><xf numFmtId="9"/></cellXfs></styleSheet>`),
    'xl/workbook.xml': strToU8(`<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Resumo" r:id="rId1"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`),
    'xl/worksheets/sheet1.xml': strToU8(`<worksheet><sheetData>
      <row><c r="A1" t="s"><v>0</v></c><c r="C1" t="b"><v>1</v></c></row>
      <row><c r="A2" s="1"><v>0.25</v></c><c r="B2" t="inlineStr"><is><t>Meta</t></is></c></row>
    </sheetData></worksheet>`),
  });
  const xlsx = await parseExcelBlob(new Blob([xlsxZip]), 'plano.xlsx');
  assertEqual(xlsx.sheets.length, 1, 'XLSX sheet count');
  assertEqual(xlsx.sheets[0].name, 'Resumo', 'XLSX sheet name');
  assertEqual(xlsx.sheets[0].rows[0][0], 'Receita', 'XLSX shared string');
  assertEqual(xlsx.sheets[0].rows[0][1], '', 'XLSX sparse empty cell');
  assertEqual(xlsx.sheets[0].rows[0][2], 'Sim', 'XLSX boolean');
  assertEqual(xlsx.sheets[0].rows[1][0], '25%', 'XLSX percent style');
  assertEqual(xlsx.sheets[0].rows[1][1], 'Meta', 'XLSX inlineStr');
}

async function testVaultImporter() {
  // Single markdown file with YAML frontmatter, prose, Notion hex suffix, and wikilink alias
  const mdFile = new File(
    [
      `---\ntitle: "Guia Pore"\ntags: [estudo, "#foco"]\n---\n# Guia Pore\n\nVeja [[Nota Alvo 0123456789abcdef0123456789abcdef|apelido]].\n\n[Link](./Outro%20Doc%20abcdef0123456789abcdef0123456789.md)\n`,
    ],
    'Guia 0123456789abcdef0123456789abcdef.md',
    { type: 'text/markdown' },
  );
  const single = await parseVaultImportFiles([mdFile]);
  assertEqual(single.notes.length, 1, 'single md note count');
  assertEqual(single.notes[0].title, 'Guia Pore', 'YAML title');
  assert(single.notes[0].content.includes('#estudo #foco'), 'YAML tags prefixed');
  assert(single.notes[0].content.includes('[[Nota Alvo]]'), 'Notion hex stripped from wikilink alias');
  assert(single.notes[0].content.includes('[[Outro Doc]]'), 'relative md link converted to wikilink');

  // Leading horizontal rule must NOT be stripped as YAML frontmatter
  const hrFile = new File(['---\nIsso é prosa comum.\n---\nFim.'], 'hr.md', { type: 'text/markdown' });
  const hrRes = await parseVaultImportFiles([hrFile]);
  assert(hrRes.notes[0].content.includes('Isso é prosa comum.'), 'HR prose preserved');

  // ZIP vault with wrapper folder, nested subfolder, image asset, CSV database, and __MACOSX/hidden files ignored
  const fakePng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const vaultBytes = zipSync({
    'MyVault/Projetos/Ideia.md': strToU8('# Minha Ideia\n\n![[capa.png]]\n'),
    'MyVault/assets/capa.png': fakePng,
    'MyVault/Dados.csv': strToU8('Nome,Status\nTarefa A,Feito\n'),
    'MyVault/.obsidian/config.json': strToU8('{}'),
    '__MACOSX/._Ideia.md': strToU8('junk'),
    '__proto__': strToU8('ignored'),
  });
  const zipFile = new File([vaultBytes], 'vault.zip', { type: 'application/zip' });
  const zipRes = await parseVaultImportFiles([zipFile]);
  assertEqual(zipRes.folders.length, 1, 'wrapper folder stripped, only Projetos kept');
  assertEqual(zipRes.folders[0].name, 'Projetos', 'nested folder name');
  assertEqual(zipRes.mediaCount, 1, 'embedded png imported');
  const ideia = zipRes.notes.find((n) => n.title === 'Minha Ideia');
  assert(ideia, 'imported markdown note found');
  assert(/!\[capa\.png\]\(media:[^)]+\)/.test(ideia.content), 'obsidian embed rewritten to media:id');
  const dbNote = zipRes.notes.find((n) => n.pageType === 'database');
  assert(dbNote && dbNote.title === 'Dados', 'CSV imported as database page');
}

function testWorkspaceReplace() {
  const notes: Note[] = [
    makeNote({ id: 'n1', title: 'Alpha Beta', content: 'beta line\n#dev', folderId: 'f1' }),
    makeNote({ id: 'n2', title: 'Locked Note', content: 'beta secret', lock: { salt: 's', check: 'c' } as Note['lock'] }),
    makeNote({ id: 'n3', title: 'Trashed', content: 'beta trash', trashedAt: 123 }),
    makeNote({ id: 'n4', title: 'Read Only', content: 'beta ro', lockedEdit: true }),
    makeNote({
      id: 'n5',
      title: 'Finances DB',
      pageType: 'finances',
      content: JSON.stringify({ version: 1, currency: 'BRL', items: [{ id: '1', name: 'beta', amountCents: 100, kind: 'expense', cycle: 'once', category: 'outros', startDate: '2026-12-01', active: true, paidDates: [] }] }),
    }),
  ];

  const hits = searchWorkspaceNotes(notes, new Set(), { query: 'beta' });
  assertEqual(hits.length, 3, 'excludes locked and trashed notes');
  assertEqual(hits.find((h) => h.noteId === 'n1')?.canReplace, true, 'normal note replaceable');
  assertEqual(hits.find((h) => h.noteId === 'n4')?.canReplace, false, 'edit-locked not replaceable');
  assertEqual(hits.find((h) => h.noteId === 'n5')?.canReplace, false, 'structured finances page not replaceable');

  const tagHits = searchWorkspaceNotes(notes, new Set(), { query: 'beta', tag: 'dev' });
  assertEqual(tagHits.length, 1, 'tag filter narrows results');

  const patches = replaceAcrossNotes(
    notes,
    new Set(),
    new Set(['n1', 'n2', 'n3', 'n4', 'n5']),
    { query: 'beta', replacement: 'gamma', caseSensitive: false },
  );
  assertEqual(patches.length, 1, 'only unlocked editable standard note patched');
  assertEqual(patches[0].title, 'Alpha gamma', 'title replaced');
  assertEqual(patches[0].content, 'gamma line\n#dev', 'body replaced');
  assertEqual(patches[0].replacements, 2, 'replacement count');
}

function testKnowledgeGraph() {
  const notes: Note[] = [
    makeNote({ id: 'p', title: 'Hub', content: 'Ref [[Child]] e [[Private]]', folderId: 'folderA', pinned: true }),
    makeNote({ id: 'c', title: 'Child', parentId: 'p', content: 'Link [[Leaf]]' }),
    makeNote({ id: 'l', title: 'Leaf', content: 'Sem saída' }),
    makeNote({ id: 'o', title: 'Orphan', content: '' }),
    makeNote({
      id: 'sec',
      title: 'Private',
      content: '[[Orphan]]',
      lock: { salt: 's', check: 'c', hideTitle: true } as Note['lock'],
    }),
    makeNote({ id: 'tr', title: 'Trashed', trashedAt: 1, content: '[[Hub]]' }),
  ];

  const full = buildKnowledgeGraph(notes, new Set(), { includeOrphans: true });
  assertEqual(full.nodes.length, 5, 'excludes trashed notes');
  const childNode = full.nodes.find((n) => n.id === 'c');
  assertEqual(childNode?.folderId, 'folderA', 'subpage inherits parent folder');
  const secretNode = full.nodes.find((n) => n.id === 'sec');
  assertEqual(secretNode?.label, 'Página privada', 'locked hideTitle masks label');
  // Locked note content must NOT produce outgoing edge to Orphan
  assert(!full.edges.some((e) => e.source === 'sec' && e.target === 'o'), 'locked note leaks no wikilink edges');

  const noOrphans = buildKnowledgeGraph(notes, new Set(), { includeOrphans: false });
  assert(!noOrphans.nodes.some((n) => n.id === 'o'), 'orphan omitted when includeOrphans=false');

  const local = buildKnowledgeGraph(notes, new Set(), { centerNoteId: 'p', localDepth: 1 });
  assert(!local.nodes.some((n) => n.id === 'l'), 'depth 1 excludes 2-hop leaf');
  assert(local.nodes.some((n) => n.id === 'c'), 'depth 1 includes direct child');

  const searched = buildKnowledgeGraph(notes, new Set(), { query: 'leaf' });
  assertEqual(searched.nodes.length, 1, 'query filters graph nodes');
  assertEqual(searched.edges.length, 0, 'edges dropped when endpoint filtered out');
}

async function main() {
  await testOfficeXmlParsers();
  await testVaultImporter();
  testWorkspaceReplace();
  testKnowledgeGraph();
  await fetch('/result', { method: 'POST', body: 'ok' });
}

main().catch(async (err) => {
  const msg = err instanceof Error ? err.stack || err.message : String(err);
  await fetch('/result', { method: 'POST', body: msg });
});
