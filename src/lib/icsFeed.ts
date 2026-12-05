/** Downloads an iCal feed through the local pore. server (browsers block cross-site .ics fetches). */
export async function fetchIcsFeed(url: string, signal?: AbortSignal): Promise<string> {
  let res: Response;
  try {
    res = await fetch('/__pore_web/ics', {
      method: 'POST',
      headers: { 'X-Pore-Client': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
      signal,
    });
  } catch {
    throw new Error('O servidor local do pore. não respondeu.');
  }
  if (res.status === 404) throw new Error('Assinar por link precisa do servidor local do pore. (modo porta ou app instalado).');
  const body = (await res.json().catch(() => null)) as { ok?: boolean; text?: string; error?: string } | null;
  if (!body?.ok || typeof body.text !== 'string') throw new Error(body?.error || 'Falha ao baixar a agenda.');
  return body.text;
}
