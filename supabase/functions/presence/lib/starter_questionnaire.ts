// ── Builder list item 179: the questionnaire every website project starts with ──
// The checklist's "Send back your project questionnaire" step used to point at a
// form the studio emailed by hand. A new project now gets these five questions as
// a survey, so the client's to-do opens the questions themselves. The studio can
// replace it with its own; any survey whose title says questionnaire counts.
//
// Builder item 483: the questionnaire never fed the first draft, so the studio typed the
// client's three services, their town and the tone again in + New site. A new project now
// starts with the ready "New website questionnaire" instead: the five questions, plus the
// four the first draft writes from (what they offer, where, what makes them different, how
// the site should sound), each answer read back by lib/website_answers.ts. The five stay
// here as they were: migration 0213 gave every project of the time those five.
// Pure data, no imports.
import type { Question } from './intake.ts';

export const STARTER_QUESTIONNAIRE_TITLE = 'Project questionnaire';

/** Does this survey title name a project questionnaire? The portal uses the same test. */
export function isQuestionnaireTitle(title: unknown): boolean {
  return /questionnaire|intake|brief/i.test(String(title ?? ''));
}

export function starterQuestions(): Question[] {
  return [
    { key: 'what_you_do', label: 'What does your business do, in a sentence or two?', type: 'text' },
    { key: 'customers', label: 'Who are your customers?', type: 'text' },
    { key: 'first_action', label: 'What should a visitor do first on your site? Call, book, buy, write to you?', type: 'text' },
    { key: 'sites_you_like', label: 'Any websites you like? Tell us which, and what you like about them.', type: 'text' },
    { key: 'must_have', label: 'Anything the site must have, or must avoid?', type: 'text' },
  ];
}

/** Builder item 483: the ready "New website questionnaire", the one a new project starts with. */
export const NEW_WEBSITE_TITLE = 'New website questionnaire';

/** The five voices of Business details' How you sound, as the client reads them (lib/design_gallery.ts
 *  DRAFT_TONES, word for word: the test holds them together). */
export const SOUND_CHOICES: readonly string[] = ['Warm and friendly', 'Calm and professional', 'Upbeat and fun', 'Simple and to the point', 'Polished and upscale'];

/** Its questions: what the business does, then the four the first draft writes from, then the rest of
 *  item 179's five. The keys are what lib/website_answers.ts reads. */
export function newWebsiteQuestions(): Question[] {
  const five = starterQuestions();
  return [
    five[0],
    { key: 'services', label: 'What are the three main things you offer? One on each line.', type: 'text' },
    { key: 'area', label: 'Which town or area do you serve?', type: 'text' },
    { key: 'different', label: 'What makes you different from others who do the same work? Your own words are best.', type: 'text' },
    { key: 'sound', label: 'How should your website sound?', type: 'choice', choices: [...SOUND_CHOICES] },
    ...five.slice(1),
  ];
}
