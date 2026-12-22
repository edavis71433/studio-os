// An update's subject and words, made safe to keep. Apart from lib/broadcast.ts (which passes them on), so an update kept
// as a template (lib/update_templates.ts) doesn't load the whole sender at every wake. Pure; imports nothing.
export function cleanBody(s: unknown): string {
  return String(s ?? '').replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, '').slice(0, 20000);
}
export function cleanSubject(s: unknown): string {
  return String(s ?? '').replace(/[\r\n\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
}
