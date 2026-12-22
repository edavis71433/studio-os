import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(__dirname, '..', '..', '..');
/** The signed-in app's pages: the ones that load the shell. Read from the folder, so a new page is walked from the day it's made. */
export const APP_PAGES = (): string[] => readdirSync(ROOT).filter((f) => f.endsWith('.html') && /src="\/shell\.js"/.test(readFileSync(join(ROOT, f), 'utf8')));
