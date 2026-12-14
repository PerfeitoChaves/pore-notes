export async function sha256(bytes: Uint8Array) {
  const hash = await crypto.subtle.digest('SHA-256', bytes.slice().buffer);
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('');
}

export async function verifyArchive(files: Record<string, Uint8Array>): Promise<boolean> {
  const checksum = files['checksums.json'];
  if (!checksum) return true; // Legacy archives have no checksums.
  const hashes = JSON.parse(new TextDecoder().decode(checksum));
  const entries = Object.keys(files).filter(name => name !== 'checksums.json');
  if (entries.length !== Object.keys(hashes).length) return false;
  for (const name of entries) {
    if (hashes[name] !== await sha256(files[name])) return false;
  }
  return true;
}
