// One right value for every setting a site's look may have (lib/devmode.ts ALLOWED_TOKENS), for the suites that copy a
// whole look (builder item 1190). A test says so when the app gains one that has no value here.
import { ALLOWED_TOKENS } from '../../supabase/functions/presence/lib/devmode.ts';

const ONE_OF_EACH = {
  accent: '#7a3b55', accent_soft: '#f6e4df', accent_dark: '#622f44', soft: '#6e5a61', ink: '#2d1e24', bg: '#fffaf7',
  radius: '12px',
  // longer than 60 characters, as the brand kit saves it (lib/brand_kit.ts modern_sans)
  font_display: "system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif", font_body: 'Nunito Sans, system-ui, sans-serif',
  spacing_scale: '1.2', font_scale: '1.08', header_scroll: 'fade', phone_bar: 'dark', motion: 'slide', html_pages: 'inner',
  buttons: 'pill', forms: 'line', header_brand: 'both', logo_height: '48', site_search: 'on', call_button: 'off', open_now: 'on',
  look: 'blush', scheme: 'dark', card: '#ffffff', line: '#e2cfc9', wash: '#f9efec', accent_band: '#7a3b55', heading_case: 'upper', heading_weight: '400',
  button_radius: '24px', button_shadow: 'offset', hero_card: 'today', hero_photo: 'left', hero_band: 'off',
  motion_speed: 'quick', motion_cards: 'on',   // main's (builder item 942): the app on this branch knows them once the two are joined
};
export const EVERY_LOOK_SETTING = Object.fromEntries(Object.entries(ONE_OF_EACH).filter(([k]) => ALLOWED_TOKENS.includes(k)));
