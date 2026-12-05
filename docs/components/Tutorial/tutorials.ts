/**
 * The rules a Mantine Extensions Tutorial is shown by, the same as the hub's
 * `components/tutorials/tutorials.ts` (gfazioli/mantine-extensions), so a film reads the same on
 * this page and there. The film itself is described where it is shown: `<Tutorial />` in
 * `docs.mdx`.
 */

/** Every tutorial, on the hub. */
export const TUTORIALS_PAGE = 'https://mantine-extensions.vercel.app/docs/tutorials';

/** `01`, as the films are numbered in their titles. */
export const twoDigits = (n: number) => String(n).padStart(2, '0');

/** `1:04` for 63.4 s, as YouTube's player writes a length: rounded up. */
export const clock = (seconds: number) => {
  const whole = Math.ceil(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};

/** `PT1M3S` for 63.4 s, as schema.org wants a length and YouTube's data gives it: rounded down. */
export const isoDuration = (seconds: number) => {
  const whole = Math.floor(seconds);
  return `PT${Math.floor(whole / 60)}M${whole % 60}S`;
};

/** The film on YouTube, and the player the page embeds once the reader asks for it. */
export const watchOf = (id: string) => `https://www.youtube.com/watch?v=${id}`;
export const embedOf = (id: string) => `https://www.youtube-nocookie.com/embed/${id}`;

/** The film's thumbnail on YouTube, 1280x720: its custom thumbnail is the poster. */
export const posterOf = (id: string) => `https://i.ytimg.com/vi/${id}/maxresdefault.jpg`;

/**
 * The same thumbnail as WebP, for the page's player: 35 KiB against the JPEG's 102 KiB for 05
 * (2026-12-05). The poster is lazy, yet Chrome fetches it at load, being near enough to the
 * viewport. The VideoObject keeps the JPEG.
 */
export const webpPosterOf = (id: string) => `https://i.ytimg.com/vi_webp/${id}/maxresdefault.webp`;
