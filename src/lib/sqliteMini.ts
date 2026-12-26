/**
 * Zero-dependency pure-TypeScript SQLite 3 reader and writer tailored for Anki `.apkg` packages.
 * Implements standard SQLite 3 format 3 B-trees (interior `0x05` and leaf `0x0d`), varints,
 * serial types (including 64-bit ints, floats, blobs, UTF-8/UTF-16 text), and overflow chains.
 */

export type SqliteValue = null | number | bigint | string | Uint8Array;

export interface SqliteTableRow {
  rowid: bigint;
  values: SqliteValue[];
}

export interface SqliteDatabase {
  pageSize: number;
  encoding: 'utf-8' | 'utf-16le' | 'utf-16be';
  tables: Map<string, { rootPage: number; sql: string }>;
  readTable(tableName: string): SqliteTableRow[];
}

const SQLITE_HEADER_MAGIC = 'SQLite format 3\0';
const textEncoder = new TextEncoder();
const textDecoderUtf8 = new TextDecoder('utf-8');

function decodeString(bytes: Uint8Array, encoding: 'utf-8' | 'utf-16le' | 'utf-16be'): string {
  if (encoding === 'utf-8') return textDecoderUtf8.decode(bytes);
  try {
    return new TextDecoder(encoding).decode(bytes);
  } catch {
    return textDecoderUtf8.decode(bytes);
  }
}

/* ─────────────────────────── Varint Codec ─────────────────────────── */

export function readVarint(buf: Uint8Array, offset: number): { value: bigint; nextOffset: number } {
  let result = 0n;
  for (let i = 0; i < 8; i += 1) {
    if (offset + i >= buf.length) {
      throw new Error('Unexpected EOF while reading SQLite varint');
    }
    const byte = buf[offset + i];
    result = (result << 7n) | BigInt(byte & 0x7f);
    if ((byte & 0x80) === 0) {
      return { value: result, nextOffset: offset + i + 1 };
    }
  }
  if (offset + 8 >= buf.length) {
    throw new Error('Unexpected EOF while reading 9-byte SQLite varint');
  }
  result = (result << 8n) | BigInt(buf[offset + 8]);
  return { value: result, nextOffset: offset + 9 };
}

export function encodeVarint(val: number | bigint): Uint8Array {
  let u = typeof val === 'bigint' ? BigInt.asUintN(64, val) : BigInt.asUintN(64, BigInt(Math.trunc(val)));
  if (u <= 0x7fn) return new Uint8Array([Number(u)]);
  if (u > 0x00ff_ffff_ffff_ffffn) {
    // 9-byte encoding: 8 bytes of 7 bits + 9th byte of 8 bits
    const out = new Uint8Array(9);
    out[8] = Number(u & 0xffn);
    u >>= 8n;
    for (let i = 7; i >= 0; i -= 1) {
      out[i] = Number(u & 0x7fn) | 0x80;
      u >>= 7n;
    }
    return out;
  }
  const chunks: number[] = [];
  chunks.push(Number(u & 0x7fn));
  u >>= 7n;
  while (u > 0n) {
    chunks.push(Number(u & 0x7fn) | 0x80);
    u >>= 7n;
  }
  chunks.reverse();
  return new Uint8Array(chunks);
}

/* ─────────────────────────── Record Decoder ─────────────────────────── */

function readSignedInt(buf: Uint8Array, offset: number, byteLen: number): number | bigint {
  let val = 0n;
  for (let i = 0; i < byteLen; i += 1) {
    val = (val << 8n) | BigInt(buf[offset + i]);
  }
  const signBit = 1n << BigInt(byteLen * 8 - 1);
  if ((val & signBit) !== 0n) {
    val -= 1n << BigInt(byteLen * 8);
  }
  if (val >= BigInt(Number.MIN_SAFE_INTEGER) && val <= BigInt(Number.MAX_SAFE_INTEGER)) {
    return Number(val);
  }
  return val;
}

function decodeRecord(
  payload: Uint8Array,
  encoding: 'utf-8' | 'utf-16le' | 'utf-16be',
): SqliteValue[] {
  const { value: headerSizeBig, nextOffset: typesStart } = readVarint(payload, 0);
  const headerSize = Number(headerSizeBig);
  if (headerSize < 1 || headerSize > payload.length) {
    throw new Error('Invalid SQLite record header size');
  }

  const serialTypes: number[] = [];
  let pos = typesStart;
  while (pos < headerSize) {
    const { value: st, nextOffset } = readVarint(payload, pos);
    if (nextOffset <= pos || nextOffset > headerSize) {
      throw new Error('Cabeçalho de registro SQLite malformado.');
    }
    serialTypes.push(Number(st));
    pos = nextOffset;
  }

  const values: SqliteValue[] = [];
  let bodyPos = headerSize;
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  const ensureBytes = (len: number) => {
    if (!Number.isFinite(len) || len < 0 || bodyPos + len > payload.length) {
      throw new Error('Registro SQLite truncado ou fora dos limites.');
    }
  };

  for (const st of serialTypes) {
    switch (st) {
      case 0:
        values.push(null);
        break;
      case 1:
        ensureBytes(1);
        values.push(readSignedInt(payload, bodyPos, 1));
        bodyPos += 1;
        break;
      case 2:
        ensureBytes(2);
        values.push(readSignedInt(payload, bodyPos, 2));
        bodyPos += 2;
        break;
      case 3:
        ensureBytes(3);
        values.push(readSignedInt(payload, bodyPos, 3));
        bodyPos += 3;
        break;
      case 4:
        ensureBytes(4);
        values.push(readSignedInt(payload, bodyPos, 4));
        bodyPos += 4;
        break;
      case 5:
        ensureBytes(6);
        values.push(readSignedInt(payload, bodyPos, 6));
        bodyPos += 6;
        break;
      case 6:
        ensureBytes(8);
        values.push(readSignedInt(payload, bodyPos, 8));
        bodyPos += 8;
        break;
      case 7:
        ensureBytes(8);
        values.push(view.getFloat64(bodyPos, false));
        bodyPos += 8;
        break;
      case 8:
        values.push(0);
        break;
      case 9:
        values.push(1);
        break;
      default:
        if (st >= 12 && st % 2 === 0) {
          const len = (st - 12) / 2;
          ensureBytes(len);
          values.push(payload.slice(bodyPos, bodyPos + len));
          bodyPos += len;
        } else if (st >= 13 && st % 2 === 1) {
          const len = (st - 13) / 2;
          ensureBytes(len);
          values.push(decodeString(payload.subarray(bodyPos, bodyPos + len), encoding));
          bodyPos += len;
        } else {
          values.push(null);
        }
        break;
    }
  }
  return values;
}

/* ─────────────────────────── SQLite 3 Reader ─────────────────────────── */

const MAX_SQLITE_PAYLOAD_BYTES = 32 * 1024 * 1024;
const MAX_SQLITE_BTREE_DEPTH = 64;
const MAX_SQLITE_TABLE_ROWS = 500_000;

export function openSqliteDatabase(bytes: Uint8Array): SqliteDatabase {
  if (bytes.length < 100) {
    throw new Error('Arquivo SQLite inválido (menor que 100 bytes).');
  }
  for (let i = 0; i < SQLITE_HEADER_MAGIC.length; i += 1) {
    if (bytes[i] !== SQLITE_HEADER_MAGIC.charCodeAt(i)) {
      throw new Error('Cabeçalho SQLite 3 não encontrado.');
    }
  }

  const headerView = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const rawPageSize = headerView.getUint16(16, false);
  const pageSize = rawPageSize === 1 ? 65536 : rawPageSize;
  if (pageSize < 512 || (pageSize & (pageSize - 1)) !== 0) {
    throw new Error(`Tamanho de página SQLite inválido: ${pageSize}`);
  }
  const reserved = bytes[20];
  const usableSize = pageSize - reserved;
  if (usableSize < 480) {
    throw new Error('Tamanho útil de página SQLite inválido.');
  }
  const maxLocal = usableSize - 35;
  const minLocal = Math.floor(((usableSize - 12) * 32) / 255) - 23;
  const encCode = headerView.getUint32(56, false);
  const encoding: 'utf-8' | 'utf-16le' | 'utf-16be' =
    encCode === 2 ? 'utf-16le' : encCode === 3 ? 'utf-16be' : 'utf-8';
  const totalPages = Math.floor(bytes.length / pageSize);
  const maxPayloadAllowed = Math.min(MAX_SQLITE_PAYLOAD_BYTES, bytes.length);

  const pageOffset = (pageNo: number): number => {
    if (pageNo < 1 || pageNo > totalPages) {
      throw new Error(`Número de página SQLite fora do intervalo: ${pageNo}`);
    }
    return (pageNo - 1) * pageSize;
  };

  const assemblePayload = (
    pageStart: number,
    localOffset: number,
    payloadSizeBig: bigint,
  ): Uint8Array => {
    if (payloadSizeBig < 0n || payloadSizeBig > BigInt(maxPayloadAllowed)) {
      throw new Error('Tamanho de registro SQLite inválido ou acima do limite.');
    }
    const payloadSize = Number(payloadSizeBig);
    if (localOffset < 0 || localOffset > usableSize) {
      throw new Error('Deslocamento de célula SQLite inválido.');
    }
    if (payloadSize <= maxLocal) {
      if (localOffset + payloadSize > usableSize || pageStart + localOffset + payloadSize > bytes.length) {
        throw new Error('Payload local SQLite fora dos limites da página.');
      }
      return bytes.subarray(pageStart + localOffset, pageStart + localOffset + payloadSize);
    }
    const k = minLocal + ((payloadSize - minLocal) % (usableSize - 4));
    const localSize = k <= maxLocal ? k : minLocal;
    if (localSize < 0 || localOffset + localSize + 4 > usableSize || pageStart + localOffset + localSize + 4 > bytes.length) {
      throw new Error('Ponteiro de overflow SQLite fora dos limites da página.');
    }
    const out = new Uint8Array(payloadSize);
    out.set(bytes.subarray(pageStart + localOffset, pageStart + localOffset + localSize), 0);

    let written = localSize;
    let overflowPage = headerView.getUint32(pageStart + localOffset + localSize, false);
    const seen = new Set<number>();
    while (overflowPage !== 0 && written < payloadSize) {
      if (seen.has(overflowPage)) throw new Error('Ciclo em páginas de overflow SQLite');
      seen.add(overflowPage);
      const ovStart = pageOffset(overflowPage);
      const nextOv = headerView.getUint32(ovStart, false);
      const chunkLen = Math.min(usableSize - 4, payloadSize - written);
      if (ovStart + 4 + chunkLen > bytes.length) {
        throw new Error('Página de overflow SQLite truncada.');
      }
      out.set(bytes.subarray(ovStart + 4, ovStart + 4 + chunkLen), written);
      written += chunkLen;
      overflowPage = nextOv;
    }
    if (written < payloadSize) {
      throw new Error('Cadeia de overflow SQLite truncada.');
    }
    return out;
  };

  const walkTableBTree = (rootPage: number): SqliteTableRow[] => {
    const rows: SqliteTableRow[] = [];
    const visited = new Set<number>();

    const visit = (pageNo: number, depth: number) => {
      if (depth > MAX_SQLITE_BTREE_DEPTH) {
        throw new Error('Profundidade máxima da árvore B-Tree SQLite excedida.');
      }
      if (visited.has(pageNo)) return;
      visited.add(pageNo);
      const pStart = pageOffset(pageNo);
      const btreeHeader = pStart + (pageNo === 1 ? 100 : 0);
      if (btreeHeader + 8 > pStart + usableSize) {
        throw new Error('Cabeçalho de página B-Tree SQLite inválido.');
      }
      const pageType = bytes[btreeHeader];
      const cellCount = headerView.getUint16(btreeHeader + 3, false);

      if (pageType === 0x0d) {
        // Table B-Tree leaf page
        const ptrArray = btreeHeader + 8;
        if (ptrArray + cellCount * 2 > pStart + usableSize) {
          throw new Error('Contagem de células SQLite fora dos limites da página.');
        }
        for (let i = 0; i < cellCount; i += 1) {
          if (rows.length >= MAX_SQLITE_TABLE_ROWS) {
            throw new Error('Limite máximo de registros SQLite excedido.');
          }
          const cellRel = headerView.getUint16(ptrArray + i * 2, false);
          if (cellRel < btreeHeader - pStart + 8 || cellRel >= usableSize) {
            throw new Error('Ponteiro de célula SQLite fora dos limites.');
          }
          const cellAbs = pStart + cellRel;
          const p1 = readVarint(bytes, cellAbs);
          const p2 = readVarint(bytes, p1.nextOffset);
          const payload = assemblePayload(pStart, p2.nextOffset - pStart, p1.value);
          rows.push({
            rowid: p2.value,
            values: decodeRecord(payload, encoding),
          });
        }
      } else if (pageType === 0x05) {
        // Table B-Tree interior page
        if (btreeHeader + 12 > pStart + usableSize) {
          throw new Error('Cabeçalho interior B-Tree SQLite inválido.');
        }
        const rightChild = headerView.getUint32(btreeHeader + 8, false);
        const ptrArray = btreeHeader + 12;
        if (ptrArray + cellCount * 2 > pStart + usableSize) {
          throw new Error('Contagem de células interiores SQLite fora dos limites.');
        }
        for (let i = 0; i < cellCount; i += 1) {
          const cellRel = headerView.getUint16(ptrArray + i * 2, false);
          if (cellRel + 4 > usableSize) {
            throw new Error('Ponteiro de célula interior SQLite fora dos limites.');
          }
          const leftChild = headerView.getUint32(pStart + cellRel, false);
          visit(leftChild, depth + 1);
        }
        if (rightChild > 0) visit(rightChild, depth + 1);
      }
    };

    visit(rootPage, 0);
    return rows;
  };

  const masterRows = walkTableBTree(1);
  const tables = new Map<string, { rootPage: number; sql: string }>();
  for (const row of masterRows) {
    const [type, name, , rootpage, sql] = row.values;
    if (
      type === 'table' &&
      typeof name === 'string' &&
      typeof rootpage === 'number' &&
      rootpage >= 1
    ) {
      tables.set(name.toLowerCase(), {
        rootPage: rootpage,
        sql: typeof sql === 'string' ? sql : '',
      });
    }
  }

  return {
    pageSize,
    encoding,
    tables,
    readTable(tableName: string): SqliteTableRow[] {
      const meta = tables.get(tableName.toLowerCase());
      if (!meta) return [];
      return walkTableBTree(meta.rootPage);
    },
  };
}

/* ─────────────────────────── SQLite 3 Writer ─────────────────────────── */

export interface SqliteWriteTableSpec {
  name: string;
  sql: string;
  rows: Array<{ rowid: number | bigint; values: SqliteValue[] }>;
}

function encodeRecord(values: SqliteValue[]): Uint8Array {
  const types: Uint8Array[] = [];
  const bodies: Uint8Array[] = [];

  for (const val of values) {
    if (val === null || val === undefined) {
      types.push(encodeVarint(0));
    } else if (typeof val === 'string') {
      const encoded = textEncoder.encode(val);
      types.push(encodeVarint(encoded.length * 2 + 13));
      bodies.push(encoded);
    } else if (val instanceof Uint8Array) {
      types.push(encodeVarint(val.length * 2 + 12));
      bodies.push(val);
    } else if (typeof val === 'number' && !Number.isInteger(val)) {
      types.push(encodeVarint(7));
      const b = new Uint8Array(8);
      new DataView(b.buffer).setFloat64(0, val, false);
      bodies.push(b);
    } else {
      const n = typeof val === 'bigint' ? val : BigInt(val);
      if (n === 0n) {
        types.push(encodeVarint(8));
      } else if (n === 1n) {
        types.push(encodeVarint(9));
      } else if (n >= -128n && n <= 127n) {
        types.push(encodeVarint(1));
        bodies.push(new Uint8Array([Number(n & 0xffn)]));
      } else if (n >= -32768n && n <= 32767n) {
        types.push(encodeVarint(2));
        const b = new Uint8Array(2);
        new DataView(b.buffer).setInt16(0, Number(n), false);
        bodies.push(b);
      } else if (n >= -2147483648n && n <= 2147483647n) {
        types.push(encodeVarint(4));
        const b = new Uint8Array(4);
        new DataView(b.buffer).setInt32(0, Number(n), false);
        bodies.push(b);
      } else {
        types.push(encodeVarint(6));
        const b = new Uint8Array(8);
        new DataView(b.buffer).setBigInt64(0, n, false);
        bodies.push(b);
      }
    }
  }

  let typesLen = 0;
  for (const t of types) typesLen += t.length;
  // Determine header size varint length (self-inclusive).
  let headerSizeVarint = encodeVarint(typesLen + 1);
  if (headerSizeVarint.length > 1) {
    headerSizeVarint = encodeVarint(typesLen + headerSizeVarint.length);
  }
  const headerSize = headerSizeVarint.length + typesLen;
  let bodyLen = 0;
  for (const b of bodies) bodyLen += b.length;

  const out = new Uint8Array(headerSize + bodyLen);
  let pos = 0;
  out.set(headerSizeVarint, pos);
  pos += headerSizeVarint.length;
  for (const t of types) {
    out.set(t, pos);
    pos += t.length;
  }
  for (const b of bodies) {
    out.set(b, pos);
    pos += b.length;
  }
  return out;
}

/**
 * Emits a valid SQLite 3 database file (4096-byte pages, UTF-8, format 4) containing
 * the specified tables and rows. Automatically handles overflow pages and multi-leaf
 * Table B-trees (interior `0x05` nodes) so large Anki decks open directly in Anki Desktop & AnkiDroid.
 */
export function buildSqliteDatabase(tables: SqliteWriteTableSpec[]): Uint8Array {
  const PAGE_SIZE = 4096;
  const MAX_LOCAL = PAGE_SIZE - 35; // 4061
  const MIN_LOCAL = Math.floor(((PAGE_SIZE - 12) * 32) / 255) - 23; // 489
  const OV_PAYLOAD = PAGE_SIZE - 4; // 4092

  // 1-indexed page store: pages[0] is Page 1 (sqlite_master).
  const pages: Uint8Array[] = [new Uint8Array(PAGE_SIZE)];

  const allocPage = (): { pageNo: number; buf: Uint8Array } => {
    const buf = new Uint8Array(PAGE_SIZE);
    pages.push(buf);
    return { pageNo: pages.length, buf };
  };

  const makeLeafCell = (rowid: bigint, payload: Uint8Array): Uint8Array => {
    const pSizeBytes = encodeVarint(payload.length);
    const rowidBytes = encodeVarint(rowid);
    if (payload.length <= MAX_LOCAL) {
      const cell = new Uint8Array(pSizeBytes.length + rowidBytes.length + payload.length);
      cell.set(pSizeBytes, 0);
      cell.set(rowidBytes, pSizeBytes.length);
      cell.set(payload, pSizeBytes.length + rowidBytes.length);
      return cell;
    }

    const k = MIN_LOCAL + ((payload.length - MIN_LOCAL) % OV_PAYLOAD);
    const localSize = k <= MAX_LOCAL ? k : MIN_LOCAL;
    let remaining = payload.length - localSize;
    let offset = localSize;
    let firstOvPage = 0;
    let prevOvBuf: Uint8Array | null = null;

    while (remaining > 0) {
      const { pageNo, buf } = allocPage();
      if (firstOvPage === 0) firstOvPage = pageNo;
      if (prevOvBuf) {
        new DataView(prevOvBuf.buffer).setUint32(0, pageNo, false);
      }
      const chunk = Math.min(OV_PAYLOAD, remaining);
      buf.set(payload.subarray(offset, offset + chunk), 4);
      offset += chunk;
      remaining -= chunk;
      prevOvBuf = buf;
    }

    const cell = new Uint8Array(pSizeBytes.length + rowidBytes.length + localSize + 4);
    let pos = 0;
    cell.set(pSizeBytes, pos);
    pos += pSizeBytes.length;
    cell.set(rowidBytes, pos);
    pos += rowidBytes.length;
    cell.set(payload.subarray(0, localSize), pos);
    pos += localSize;
    new DataView(cell.buffer).setUint32(pos, firstOvPage, false);
    return cell;
  };

  const writeLeafPage = (
    pageNo: number,
    buf: Uint8Array,
    cells: Uint8Array[],
  ): void => {
    const headerOff = pageNo === 1 ? 100 : 0;
    const view = new DataView(buf.buffer);
    buf[headerOff] = 0x0d; // leaf table b-tree
    view.setUint16(headerOff + 1, 0, false);
    view.setUint16(headerOff + 3, cells.length, false);
    buf[headerOff + 7] = 0;

    let contentPtr = PAGE_SIZE;
    const ptrArray = headerOff + 8;
    for (let i = 0; i < cells.length; i += 1) {
      const cell = cells[i];
      contentPtr -= cell.length;
      buf.set(cell, contentPtr);
      view.setUint16(ptrArray + i * 2, contentPtr, false);
    }
    view.setUint16(headerOff + 5, contentPtr === 65536 ? 0 : contentPtr, false);
  };

  const writeInteriorLevel = (
    children: Array<{ pageNo: number; maxRowId: bigint }>,
    targetRootPageNo?: number,
  ): number => {
    if (children.length === 1 && targetRootPageNo === undefined) {
      return children[0].pageNo;
    }
    const parents: Array<{ pageNo: number; maxRowId: bigint }> = [];
    let i = 0;
    while (i < children.length) {
      const isOnlyNode = targetRootPageNo !== undefined && i === 0;
      const alloc = isOnlyNode
        ? { pageNo: targetRootPageNo, buf: pages[targetRootPageNo - 1] }
        : allocPage();
      const headerOff = alloc.pageNo === 1 ? 100 : 0;
      const availStart = headerOff + 12;
      const cells: Uint8Array[] = [];
      let usedBytes = 0;
      let lastIdx = i;

      // Pack children into interior cells; the last child in this node becomes rightChild.
      while (lastIdx < children.length - 1) {
        const child = children[lastIdx];
        const keyBytes = encodeVarint(child.maxRowId);
        const cell = new Uint8Array(4 + keyBytes.length);
        new DataView(cell.buffer).setUint32(0, child.pageNo, false);
        cell.set(keyBytes, 4);
        const needed = usedBytes + cell.length + (cells.length + 1) * 2;
        if (cells.length > 0 && availStart + needed > PAGE_SIZE) {
          break;
        }
        cells.push(cell);
        usedBytes += cell.length;
        lastIdx += 1;
      }

      const rightChild = children[lastIdx];
      const view = new DataView(alloc.buf.buffer);
      alloc.buf[headerOff] = 0x05; // interior table b-tree
      view.setUint16(headerOff + 1, 0, false);
      view.setUint16(headerOff + 3, cells.length, false);
      alloc.buf[headerOff + 7] = 0;
      view.setUint32(headerOff + 8, rightChild.pageNo, false);

      let contentPtr = PAGE_SIZE;
      const ptrArray = headerOff + 12;
      for (let c = 0; c < cells.length; c += 1) {
        contentPtr -= cells[c].length;
        alloc.buf.set(cells[c], contentPtr);
        view.setUint16(ptrArray + c * 2, contentPtr, false);
      }
      view.setUint16(headerOff + 5, contentPtr === 65536 ? 0 : contentPtr, false);

      parents.push({ pageNo: alloc.pageNo, maxRowId: rightChild.maxRowId });
      i = lastIdx + 1;
    }

    if (parents.length === 1) return parents[0].pageNo;
    return writeInteriorLevel(parents, targetRootPageNo);
  };

  const buildTableBTree = (
    rows: Array<{ rowid: number | bigint; values: SqliteValue[] }>,
    fixedPage1 = false,
  ): number => {
    const sorted = rows
      .map((r) => ({ rowid: typeof r.rowid === 'bigint' ? r.rowid : BigInt(r.rowid), values: r.values }))
      .sort((a, b) => (a.rowid < b.rowid ? -1 : a.rowid > b.rowid ? 1 : 0));

    if (sorted.length === 0) {
      const target = fixedPage1 ? { pageNo: 1, buf: pages[0] } : allocPage();
      writeLeafPage(target.pageNo, target.buf, []);
      return target.pageNo;
    }

    // Encode cells first (overflow pages get allocated immediately).
    const encoded = sorted.map((r) => ({
      rowid: r.rowid,
      cell: makeLeafCell(r.rowid, encodeRecord(r.values)),
    }));

    // Check if everything fits on a single leaf page.
    const rootHeaderSize = (fixedPage1 ? 100 : 0) + 8;
    let totalSingle = 0;
    for (const e of encoded) totalSingle += e.cell.length + 2;
    if (rootHeaderSize + totalSingle <= PAGE_SIZE) {
      const target = fixedPage1 ? { pageNo: 1, buf: pages[0] } : allocPage();
      writeLeafPage(
        target.pageNo,
        target.buf,
        encoded.map((e) => e.cell),
      );
      return target.pageNo;
    }

    // Multi-leaf table B-tree.
    const leaves: Array<{ pageNo: number; maxRowId: bigint }> = [];
    let batch: Uint8Array[] = [];
    let batchBytes = 0;
    let batchMaxRowId = encoded[0].rowid;

    const flushLeaf = () => {
      if (batch.length === 0) return;
      const leaf = allocPage();
      writeLeafPage(leaf.pageNo, leaf.buf, batch);
      leaves.push({ pageNo: leaf.pageNo, maxRowId: batchMaxRowId });
      batch = [];
      batchBytes = 0;
    };

    for (const item of encoded) {
      const addBytes = item.cell.length + 2;
      if (batch.length > 0 && 8 + batchBytes + addBytes > PAGE_SIZE) {
        flushLeaf();
      }
      batch.push(item.cell);
      batchBytes += addBytes;
      batchMaxRowId = item.rowid;
    }
    flushLeaf();

    return writeInteriorLevel(leaves, fixedPage1 ? 1 : undefined);
  };

  const masterRows: Array<{ rowid: number; values: SqliteValue[] }> = [];
  let masterRowId = 1;
  for (const spec of tables) {
    const rootPage = buildTableBTree(spec.rows, false);
    masterRows.push({
      rowid: masterRowId++,
      values: ['table', spec.name, spec.name, rootPage, spec.sql],
    });
  }

  // Write sqlite_master on Page 1.
  buildTableBTree(masterRows, true);

  // Fill 100-byte SQLite 3 database header on Page 1.
  const page1 = pages[0];
  for (let i = 0; i < SQLITE_HEADER_MAGIC.length; i += 1) {
    page1[i] = SQLITE_HEADER_MAGIC.charCodeAt(i);
  }
  const h = new DataView(page1.buffer);
  h.setUint16(16, PAGE_SIZE, false);
  page1[18] = 1; // write version
  page1[19] = 1; // read version
  page1[20] = 0; // reserved space
  page1[21] = 64;
  page1[22] = 32;
  page1[23] = 32;
  h.setUint32(24, 1, false); // file change counter
  h.setUint32(28, pages.length, false); // db size in pages
  h.setUint32(32, 0, false);
  h.setUint32(36, 0, false);
  h.setUint32(40, 1, false); // schema cookie
  h.setUint32(44, 4, false); // schema format 4
  h.setUint32(48, 0, false);
  h.setUint32(52, 0, false);
  h.setUint32(56, 1, false); // UTF-8
  h.setUint32(60, 0, false);
  h.setUint32(64, 0, false);
  h.setUint32(68, 0, false);
  h.setUint32(92, 1, false); // version-valid-for
  h.setUint32(96, 3045000, false); // SQLite 3.45.0

  const out = new Uint8Array(pages.length * PAGE_SIZE);
  for (let i = 0; i < pages.length; i += 1) {
    out.set(pages[i], i * PAGE_SIZE);
  }
  return out;
}
