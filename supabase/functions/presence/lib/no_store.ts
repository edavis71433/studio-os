// ── A signed-in answer is kept by no one in between (builder item 405) ──
// The app's reads now reach the server through its own host (_redirects /api/*), and a cache in
// between must never hand one person's answer to another. The host keeps nothing it passes on
// unless the answer says it may, and it would key what it kept by the address alone, not by who
// asked. So a signed-in answer that says nothing about caching says "this browser only, and don't
// keep it". An answer that says something keeps its own word: the studio's name and colours are
// public by design and may be kept (routes/studio_brand.ts).

/** The answer, with Cache-Control: private, no-store when the request was signed in and the
 *  answer set no Cache-Control of its own. Never throws. */
export function noStoreIfSignedIn(req: Request, res: Response): Response {
  if (!req.headers.get('x-dds-user-jwt') || res.headers.has('Cache-Control')) return res;
  try {
    res.headers.set('Cache-Control', 'private, no-store');
    return res;
  } catch {
    // a Response.redirect() or a passed-on fetch answer has headers that can't change
    const headers = new Headers(res.headers);
    headers.set('Cache-Control', 'private, no-store');
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  }
}
