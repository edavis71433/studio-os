// ── What every reader of a file asks, in a small file of its own (Dec 26 2026) ──
// The name of the store, what a photo is, and which files still open for something that went out. The 15-minute job asks
// for these every time, and loaded all of the media library (lib/media.ts, 70 kB with what it loads) to get them.
// lib/media.ts still answers to the same names. Constants and one pure function; no reads.
export const BUCKET = 'presence-media';
export const IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
export const isImageMime = (m: string) => IMAGE_MIME.has(m);

/** The files that open for something that went out: the ones in Files, and the ones Replace or its Undo put away. A
 *  message, a sent email or a sent proposal keeps the file it went out with (builder item 1010), so the doors that open a
 *  file for one read with this in place of deleted_at=is.null. One in the Trash, or put away for any other reason, stays shut. */
export const STILL_OPENS = 'or=(deleted_at.is.null,metadata->>replaced_by.not.is.null,metadata->>rolled_back_to.not.is.null)';
