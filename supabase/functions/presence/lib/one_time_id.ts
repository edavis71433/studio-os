// ── A row's number made from what it is about (sales item 479) ──
// Something done one time only (the email about a late fee, its line in a deal's history) is written under this number. Whoever
// does it again, a second run or one that couldn't hear the first answer, meets its own row there and adds nothing.
export async function idFrom(about: string): Promise<string> {
  const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(about)))].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
