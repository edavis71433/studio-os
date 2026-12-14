// ── Phase T · Stock Library (FD-T10) — the provider CONTRACT ─────────────────
// The Stock Library is NOT a second app or a second DAM. It is a browse-and-import
// surface: a customer searches a curated royalty-free source, selects an image, and
// it is IMPORTED into their OWN Files (presence_media) via the existing upload
// pipeline. From then on it is an ordinary asset — same storage, variants, usage
// tracking, tagging, search, approvals, and publishing. Nothing external is ever
// referenced on the published site (constitution Part 4: zero external origins) —
// the image is self-hosted the moment it's imported.
//
// Providers sit behind this contract so the DEFAULT can be swapped (Pexels →
// Unsplash → a paid source) WITHOUT changing the customer experience.

export interface StockImage {
  id: string;           // provider-native id (opaque to us)
  thumb: string;        // a browse-thumbnail URL (shown only in the picker, never on the site)
  alt: string;          // a description (becomes the imported asset's alt text)
  width?: number;
  height?: number;
  credit?: string;      // photographer/source — stored as provenance metadata
}

export interface StockDownload {
  bytes: Uint8Array;
  mime: string;
  width?: number;
  height?: number;
}

export interface StockLicense {
  name: string;
  url: string;
  commercial: boolean;            // may be used on a customer's commercial site
  attribution_required: boolean;  // must the site credit the source
  self_host: boolean;             // may the image be downloaded + self-hosted (required for Part 4)
}

export interface StockProvider {
  key: string;
  name: string;
  license: StockLicense;
  /** true only when the provider's API key is configured (owner-gated, like GSC). */
  available(): boolean;
  /** browse: a page of results for a query (read-only; no import). Throws StockProviderError
   *  when the provider refuses or fails, so a refusal never reads as "no matches". */
  search(query: string, page: number): Promise<StockImage[]>;
  /** fetch the full image bytes for one result, to import into the customer's storage. */
  download(id: string): Promise<StockDownload | null>;
}

/** A provider that answered with an error instead of photos: its HTTP status. On Nov 9 2026
 *  every Pexels refusal became an empty list, and the page said "No photos match that
 *  search" even for "coffee". */
/** Builder item 585: a library's description is partly catalogue talk ("Person planting lettuce seedlings in
 *  a garden. Ideal for gardening themes."), and it became the photo's words for screen readers on the live
 *  site. Only the sentences that say what the photo shows are kept; one that sells it ("Ideal for…",
 *  "Perfect for…", "Great for…", "Suitable for…", "Use it for…") goes. Nothing left: '' (the caller's own
 *  fallback stands). Pure. */
export function whatItShows(words: unknown): string {
  const sales = /^(ideal|perfect|great|suitable|useful|good|best|excellent)\s+(for|to)\b|^(use|great to use|use it|use this)\b|^(this|the) (image|photo|picture) (is )?(ideal|perfect|great|suitable)\b/i;
  // builder item 772 (review Dec 13, 11 #14): the photographer's caption names where it was taken ("Traditional
  // barber pole in Proença-a-Nova, Portugal"), and a Burbank barber's gallery told screen readers and Google it
  // was in Portugal. A closing "in", "at", "near" or "from" a named place goes; "in a garden" stays.
  const place = /\s+(?:in|at|near|from)\s+(?:the\s+)?\p{Lu}[\p{L}\p{M}'’.-]*(?:(?:\s+|,\s*|\s*-\s*)(?:\p{Lu}[\p{L}\p{M}'’.-]*|of|de|da|do|del|la|le))*\s*([.!?]?)$/u;
  return String(words ?? '').replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+/).filter((s) => s && !sales.test(s))
    .map((s) => { let cut = s.replace(place, '$1').trim(); if (/[.!?]$/.test(s) && !/[.!?]$/.test(cut)) cut += s.slice(-1); return cut.split(/\s+/).length >= 2 ? cut : s; }).join(' ').trim();
}

export class StockProviderError extends Error {
  constructor(public status: number) { super(`HTTP ${status}`); }
}

/** What a failed search says. Pure. A key that's refused won't come right by trying again. */
export function stockFailWords(provider: string, status: number): string {
  if (status === 401 || status === 403) return `The stock library’s key for ${provider} isn’t being accepted, so no photos came back. Your studio can renew it.`;
  if (status === 429) return `${provider} is limiting searches just now, so no photos came back. Try again in a few minutes.`;
  return `The stock library can’t reach ${provider} just now, so no photos came back. Try again in a little while.`;
}
