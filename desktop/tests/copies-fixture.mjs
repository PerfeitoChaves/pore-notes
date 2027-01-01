// The keeper of the automatic copies behind a page, as the app's local server puts it.
const readJson = async (req) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
};
const sendJson = (res, status, said) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(said));

/** `make` gives the keeper, made once at the first request. */
export const copiesBehind = (make) => {
  let keeper = null;
  return (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (!url.pathname.startsWith('/__pore_copies/')) return false;
    keeper ??= make();
    if (!keeper) return false;
    keeper.handle(req, res, url, readJson, sendJson).catch(() => (res.headersSent ? res.destroy() : res.writeHead(500).end()));
    return true;
  };
};
