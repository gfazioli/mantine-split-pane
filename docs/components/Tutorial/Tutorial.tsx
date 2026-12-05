import { TutorialPlayer } from './TutorialPlayer';
import {
  clock,
  embedOf,
  isoDuration,
  posterOf,
  TUTORIALS_PAGE,
  twoDigits,
  watchOf,
  webpPosterOf,
} from './tutorials';
import classes from './Tutorial.module.css';

interface TutorialProps {
  /** The film's number in the Mantine Extensions Tutorials series. */
  n: number;

  /** The YouTube video id. */
  id: string;

  /** The film's title on YouTube, without the "| Mantine Extensions Tutorial NN" suffix. */
  title: string;

  /** What the film does, in a sentence: shown under the title and in the VideoObject. */
  summary: string;

  /** The package version the film was recorded with. */
  version: string;

  /** The film's length in seconds, to a tenth. */
  seconds: number;

  /** The day the film went public, `YYYY-MM-DD`. */
  published: string;

  /**
   * The film's words are in the picture (01-05): the player turns YouTube's own captions off, or
   * the same line shows twice. From 06 the words are only the caption track, left as it is.
   */
  captionsBurnedIn?: boolean;
}

/**
 * The package's Mantine Extensions Tutorial, under the page's `## Video tutorial`: its title, what
 * it does, its player and a link to every tutorial on the hub.
 *
 * The heading, the summary, the links and the VideoObject are in the exported HTML, for a crawler
 * and for a reader without scripts; the player loads nothing from YouTube but the poster until the
 * reader asks for the film (`TutorialPlayer`). Ported from the hub's `components/tutorials`.
 */
export function Tutorial({
  n,
  id,
  title,
  summary,
  version,
  seconds,
  published,
  captionsBurnedIn,
}: TutorialProps) {
  const number = twoDigits(n);
  const label = `Mantine Extensions Tutorial ${number}`;

  // https://developers.google.com/search/docs/appearance/structured-data/video
  const videoObject = {
    '@context': 'https://schema.org',
    '@type': 'VideoObject',
    name: `${title} | ${label}`,
    description: summary,
    thumbnailUrl: posterOf(id),
    uploadDate: published,
    duration: isoDuration(seconds),
    embedUrl: embedOf(id),
    url: watchOf(id),
    inLanguage: 'en',
  };

  return (
    <section className={classes.tutorial} aria-labelledby={`tutorial-${number}`}>
      <h3 id={`tutorial-${number}`} className={classes.title}>
        {`${number} · ${title}`}
      </h3>
      <p className={classes.summary}>{summary}</p>
      <figure className={classes.figure}>
        <TutorialPlayer
          id={id}
          poster={webpPosterOf(id)}
          name={`${label}: ${title} (${clock(seconds)})`}
          captionsBurnedIn={captionsBurnedIn}
        />
        <figcaption className={classes.caption}>
          {`${label} · ${clock(seconds)} · v${version} · `}
          <a href={TUTORIALS_PAGE}>All the tutorials</a>
        </figcaption>
      </figure>
      <script
        type="application/ld+json"
        // JSON.stringify output, with "<" escaped so the payload cannot close the tag
        dangerouslySetInnerHTML={{ __html: JSON.stringify(videoObject).replace(/</g, '\\u003c') }}
      />
    </section>
  );
}
