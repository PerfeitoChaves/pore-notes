import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';

const WEBVIEW2_NUPKG_URL =
  'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.4370.26/microsoft.web.webview2.1.0.4370.26.nupkg';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBytes = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcPayload = Buffer.concat([typeBytes, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(crcPayload), 0);
  return Buffer.concat([len, typeBytes, data, crc]);
}

function renderMonochromeLogoPng(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const radius = size * 0.22;
  const dotRadius = size * 0.145;
  const cx = size / 2;
  const cy = size / 2;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const idx = (y * size + x) * 4;
      const dxCorner = Math.max(0, Math.max(radius - x, x - (size - 1 - radius)));
      const dyCorner = Math.max(0, Math.max(radius - y, y - (size - 1 - radius)));
      const cornerDist = Math.hypot(dxCorner, dyCorner);

      let alpha = 255;
      if (cornerDist > radius + 0.75) {
        alpha = 0;
      } else if (cornerDist > radius - 0.75) {
        alpha = Math.round(255 * Math.max(0, Math.min(1, radius + 0.75 - cornerDist)));
      }

      const distCenter = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      let fg = 10;
      if (distCenter <= dotRadius) {
        fg = 250;
      } else if (distCenter <= dotRadius + 1.1) {
        const t = (distCenter - dotRadius) / 1.1;
        fg = Math.round(250 * (1 - t) + 10 * t);
      }

      rgba[idx] = fg;
      rgba[idx + 1] = fg;
      rgba[idx + 2] = fg;
      rgba[idx + 3] = alpha;
    }
  }

  const rawRows = Buffer.alloc(size * (1 + size * 4));
  for (let y = 0; y < size; y += 1) {
    const rowStart = y * (1 + size * 4);
    rawRows[rowStart] = 0;
    rgba.copy(rawRows, rowStart + 1, y * size * 4, (y + 1) * size * 4);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(rawRows, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function buildIcoFromPngs(entries) {
  const count = entries.length;
  const header = Buffer.alloc(6 + count * 16);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(count, 4);

  let offset = header.length;
  entries.forEach((entry, idx) => {
    const dirOffset = 6 + idx * 16;
    header[dirOffset] = entry.size >= 256 ? 0 : entry.size;
    header[dirOffset + 1] = entry.size >= 256 ? 0 : entry.size;
    header[dirOffset + 2] = 0;
    header[dirOffset + 3] = 0;
    header.writeUInt16LE(1, dirOffset + 4);
    header.writeUInt16LE(32, dirOffset + 6);
    header.writeUInt32LE(entry.png.length, dirOffset + 8);
    header.writeUInt32LE(offset, dirOffset + 12);
    offset += entry.png.length;
  });

  return Buffer.concat([header, ...entries.map((e) => e.png)]);
}

function findCscCompiler() {
  const x64Csc = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe';
  return fs.existsSync(x64Csc) ? x64Csc : null;
}

function findEntryBytes(entries, candidates) {
  for (const key of candidates) {
    if (entries[key]) return entries[key];
  }
  const lowerMap = new Map(Object.keys(entries).map((k) => [k.toLowerCase(), entries[k]]));
  for (const key of candidates) {
    const hit = lowerMap.get(key.toLowerCase());
    if (hit) return hit;
  }
  return null;
}

async function ensureWebView2Libraries(libDir) {
  const coreDll = path.join(libDir, 'Microsoft.Web.WebView2.Core.dll');
  const winformsDll = path.join(libDir, 'Microsoft.Web.WebView2.WinForms.dll');
  const loaderDll = path.join(libDir, 'WebView2Loader.dll');

  if (fs.existsSync(coreDll) && fs.existsSync(winformsDll) && fs.existsSync(loaderDll)) {
    return { coreDll, winformsDll, loaderDll };
  }

  fs.mkdirSync(libDir, { recursive: true });
  console.log('Downloading Microsoft.Web.WebView2 1.0.4370.26 NuGet package...');
  const res = await fetch(WEBVIEW2_NUPKG_URL);
  if (!res.ok) {
    throw new Error(`Failed to download WebView2 package: HTTP ${res.status}`);
  }
  const nupkgBytes = new Uint8Array(await res.arrayBuffer());
  const entries = unzipSync(nupkgBytes);

  const coreBytes = findEntryBytes(entries, [
    'lib/net462/Microsoft.Web.WebView2.Core.dll',
    'lib/net45/Microsoft.Web.WebView2.Core.dll',
  ]);
  const winformsBytes = findEntryBytes(entries, [
    'lib/net462/Microsoft.Web.WebView2.WinForms.dll',
    'lib/net45/Microsoft.Web.WebView2.WinForms.dll',
  ]);
  const loaderBytes = findEntryBytes(entries, [
    'runtimes/win-x64/native/WebView2Loader.dll',
  ]);

  if (!coreBytes || !winformsBytes || !loaderBytes) {
    throw new Error('WebView2 NuGet package missing required net462/net45 or win-x64 DLLs.');
  }

  const writeFileAtomic = (dest, data) => {
    const tmp = `${dest}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, dest);
  };
  writeFileAtomic(coreDll, coreBytes);
  writeFileAtomic(winformsDll, winformsBytes);
  writeFileAtomic(loaderDll, loaderBytes);
  console.log(`Extracted WebView2 libraries to ${libDir}`);
  return { coreDll, winformsDll, loaderDll };
}

async function main() {
  const png32 = renderMonochromeLogoPng(32);
  const png256 = renderMonochromeLogoPng(256);
  const icoBytes = buildIcoFromPngs([
    { size: 32, png: png32 },
    { size: 256, png: png256 },
  ]);

  const icoPath = path.join(__dirname, 'pore.ico');
  fs.writeFileSync(icoPath, icoBytes);

  const cscPath = findCscCompiler();
  if (!cscPath) {
    console.error('64-bit csc.exe (.NET Framework 4 x64) not found; skipping Pore.exe compilation.');
    process.exit(1);
  }

  const libDir = path.join(__dirname, 'lib');
  const { coreDll, winformsDll } = await ensureWebView2Libraries(libDir);

  const csPath = path.join(__dirname, 'PoreDesktop.cs');
  const outExe = path.join(ROOT_DIR, 'Pore.exe');
  const stagingExe = path.join(__dirname, '.Pore.staging.exe');
  const oldExe = path.join(__dirname, '.Pore.old.exe');
  const nextExe = path.join(ROOT_DIR, 'Pore.next.exe');

  try {
    if (fs.existsSync(stagingExe)) fs.unlinkSync(stagingExe);
  } catch {
    // ignore cleanup
  }

  execFileSync(
    cscPath,
    [
      '/nologo',
      '/codepage:65001',
      '/target:winexe',
      '/platform:x64',
      '/optimize+',
      '/r:System.dll',
      '/r:System.Core.dll',
      '/r:System.Drawing.dll',
      '/r:System.Windows.Forms.dll',
      '/r:System.Web.Extensions.dll',
      '/r:System.Security.dll',
      `/r:${coreDll}`,
      `/r:${winformsDll}`,
      `/win32icon:${icoPath}`,
      `/out:${stagingExe}`,
      csPath,
      path.join(__dirname, 'ClipboardHistory.cs'),
      path.join(__dirname, 'ClipboardPicker.cs'),
    ],
    { stdio: 'inherit' },
  );

  try {
    fs.copyFileSync(stagingExe, outExe);
    try {
      fs.unlinkSync(stagingExe);
    } catch {
      // ignore cleanup
    }
    console.log(`Built native desktop launcher: ${outExe}`);
  } catch {
    try {
      if (fs.existsSync(oldExe)) fs.unlinkSync(oldExe);
    } catch {
      // still locked by an older process, continue
    }
    try {
      if (fs.existsSync(outExe)) fs.renameSync(outExe, oldExe);
      fs.renameSync(stagingExe, outExe);
      console.log(`Updated running desktop launcher in-place: ${outExe}`);
    } catch {
      try {
        if (fs.existsSync(nextExe)) fs.unlinkSync(nextExe);
      } catch {
        // ignore
      }
      fs.renameSync(stagingExe, nextExe);
      console.log('Built native desktop launcher (staged at Pore.next.exe while Pore.exe is running)');
    }
  }
}

await main();
