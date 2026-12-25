export async function sha256(bytes: Uint8Array | ArrayBuffer) {
  const hash = await crypto.subtle.digest('SHA-256', bytes instanceof ArrayBuffer ? bytes : bytes.slice().buffer);
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('');
}

export async function verifyArchive(files: Record<string, Uint8Array>): Promise<boolean> {
  const checksum = files['checksums.json'];
  if (!checksum) {
    const manifest = files['workspace.json'];
    if (manifest) {
      try {
        const parsed = JSON.parse(new TextDecoder().decode(manifest)) as { version?: unknown };
        if (typeof parsed?.version === 'number' && parsed.version >= 2) {
          return false;
        }
      } catch {
        // Non-JSON fixture or pre-v2 archive without checksums.
      }
    }
    return true; // Legacy v1 archives have no checksums.
  }
  let hashes: Record<string, unknown>;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(checksum)) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
    hashes = parsed as Record<string, unknown>;
  } catch {
    return false;
  }
  const entries = Object.keys(files).filter(name => name !== 'checksums.json');
  if (entries.length !== Object.keys(hashes).length) return false;
  for (const name of entries) {
    if (!Object.prototype.hasOwnProperty.call(hashes, name)) return false;
    if (hashes[name] !== await sha256(files[name])) return false;
  }
  return true;
}
