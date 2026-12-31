export async function sha256(bytes: Uint8Array | ArrayBuffer) {
  const hash = await crypto.subtle.digest('SHA-256', bytes instanceof ArrayBuffer ? bytes : bytes.slice().buffer);
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('');
}

export async function verifyArchive(files: Record<string, Uint8Array>): Promise<boolean> {
  if (!files || Object.prototype.hasOwnProperty.call(files, '__proto__')) return false;
  // An object with no prototype has nothing that a file name could change: fflate gives one.
  const prototype = Object.getPrototypeOf(files) as unknown;
  if (prototype !== null && prototype !== Object.prototype) return false;
  const checksum = Object.prototype.hasOwnProperty.call(files, 'checksums.json')
    ? files['checksums.json']
    : undefined;
  if (!checksum) {
    // All project ZIPs include checksums.json.
    if (Object.prototype.hasOwnProperty.call(files, 'project.json')) {
      return false;
    }
    const manifest = Object.prototype.hasOwnProperty.call(files, 'workspace.json')
      ? files['workspace.json']
      : undefined;
    if (manifest) {
      try {
        const parsed = JSON.parse(new TextDecoder().decode(manifest)) as {
          version?: unknown;
          mediaManifest?: unknown;
        };
        if (
          (typeof parsed?.version === 'number' && parsed.version >= 2) ||
          (typeof parsed?.version === 'string' && Number(parsed.version) >= 2) ||
          Array.isArray(parsed?.mediaManifest) ||
          Object.keys(files).some((k) => k.startsWith('media/'))
        ) {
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
  const entries = Object.keys(files).filter((name) => name !== 'checksums.json');
  if (entries.length !== Object.keys(hashes).length) return false;
  for (const name of entries) {
    if (!Object.prototype.hasOwnProperty.call(hashes, name)) return false;
    if (hashes[name] !== (await sha256(files[name]))) return false;
  }
  return true;
}
