// An update's subject and words, made safe to keep, and how a photo's line reads. Apart from lib/broadcast.ts and
// lib/update_media.ts (which pass them on), so an update kept as a template (lib/update_templates.ts) doesn't load the
// whole sender with it. Pure; imports nothing.
// a blog post's photo line may carry a caption in quotes after the id (lib/blog.ts); an email shows the photo alone
export const IMAGE_LINE_RE = /^!\[([^\]\n]{0,200})\]\(media:([0-9a-f-]{36})(?:\s+"[^"\n]{0,200}")?\)$/i;
export function cleanBody(s: unknown): string {
  return String(s ?? '').replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, '').slice(0, 20000);
}
export function cleanSubject(s: unknown): string {
  return String(s ?? '').replace(/[\r\n\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
}
