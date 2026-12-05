import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { embedOf, watchOf } from './tutorials';
import classes from './Tutorial.module.css';

/** The player's state for "playing", in its messages. */
const PLAYING = 1;

/**
 * How long after the film starts a captions module still counts as loaded by
 * the player itself. In Dia it was there before the film played (2026-11-11);
 * this covers a slower load, and a module that comes later is the viewer's.
 */
const CAPTIONS_GRACE_MS = 3000;

/** The handshake gives up after this many knocks (10 s): a player that never answers is not there. */
const MAX_KNOCKS = 40;

interface TutorialPlayerProps {
  /** The YouTube video id. */
  id: string;
  /** The film's thumbnail: a URL on YouTube's image host. */
  poster: string;
  /** The film's number, title and length: the player's title, and the poster link says Play it. */
  name: string;
  /** The film's words are in the picture: YouTube's own captions are turned off once it plays. */
  captionsBurnedIn?: boolean;
}

/**
 * The film's frame: its poster with a Play control until the reader asks for it, then YouTube's
 * player in its place, already playing. Nothing from YouTube loads before that click but the
 * poster (YouTube's thumbnail of the film, as WebP): no script, no cookie. The poster is lazy,
 * though Chrome still fetches it at load when the section is near the viewport.
 *
 * The poster is a link to the film on YouTube, so without scripts, or with a modifier held, the
 * reader gets the film there. Its `alt` is the link's name.
 *
 * With `captionsBurnedIn` its captions start off. Tutorials 01-05 carry their words in the
 * picture, and YouTube turns its own track on for some viewers, so the same line showed twice.
 * From 06 the words are only the caption track, so the page leaves it to the viewer's preference.
 * No embed parameter turns captions off (`cc_load_policy` only forces them on), so once the film
 * plays and the player says its captions module is loaded, the page asks the player to unload it,
 * once, over the player's own message channel (`enablejsapi=1`; the handshake is the `listening`
 * message, repeated until the player answers). The viewer's CC button still brings them back.
 * Only this frame's messages are read.
 *
 * `referrerPolicy` keeps the origin YouTube requires of an embed (it refuses one without, "Error
 * 153"); focus moves into the player so the keyboard reader is not left on a control that is gone.
 */
export function TutorialPlayer({ id, poster, name, captionsBurnedIn }: TutorialPlayerProps) {
  const [playing, setPlaying] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    const player = frame.current;
    if (!playing || !player) {
      return;
    }
    player.focus();
    if (!captionsBurnedIn) {
      return; // the caption track is the film's words: the viewer's preference stands
    }

    const say = (message: object) =>
      player.contentWindow?.postMessage(
        JSON.stringify({ ...message, id: 1, channel: 'widget' }),
        '*'
      );
    let captionsLoaded = false;
    let playingSince: number | undefined;
    let knocks = 0;
    const knock = window.setInterval(() => {
      if (++knocks > MAX_KNOCKS) {
        window.clearInterval(knock);
      } else {
        say({ event: 'listening' });
      }
    }, 250);
    const hear = (event: MessageEvent) => {
      if (event.source !== player.contentWindow || typeof event.data !== 'string') {
        return;
      }
      let data: {
        event?: string;
        info?: { playerState?: number; namespaces?: string[] } | null;
      };
      try {
        data = JSON.parse(event.data);
      } catch {
        return;
      }
      window.clearInterval(knock);
      if (
        data.event === 'infoDelivery' &&
        data.info?.playerState === PLAYING &&
        playingSince === undefined
      ) {
        playingSince = performance.now();
      }
      if (data.event === 'apiInfoDelivery' && data.info?.namespaces?.includes('captions')) {
        // Loaded on its own, before the film plays or just after it starts: a
        // module that arrives later is the viewer pressing CC, and stays.
        captionsLoaded =
          playingSince === undefined || performance.now() - playingSince < CAPTIONS_GRACE_MS;
      }
      if (captionsLoaded && playingSince !== undefined) {
        say({ event: 'command', func: 'unloadModule', args: ['captions'] });
        window.removeEventListener('message', hear); // once: nothing more to do
      }
    };
    window.addEventListener('message', hear);
    return () => {
      window.clearInterval(knock);
      window.removeEventListener('message', hear);
    };
  }, [playing, captionsBurnedIn]);

  const play = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return; // the browser opens YouTube, as the reader asked
    }
    event.preventDefault();
    setPlaying(true);
  };

  return (
    <div className={classes.frame}>
      {playing ? (
        <iframe
          ref={frame}
          src={`${embedOf(id)}?autoplay=1&rel=0&enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}`}
          title={name}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      ) : (
        <a className={classes.poster} href={watchOf(id)} onClick={play}>
          <img src={poster} alt={`Play ${name}`} width={1280} height={720} loading="lazy" />
          <span className={classes.play} aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" focusable="false">
              <path d="M8 5.5v13l11-6.5z" fill="currentColor" />
            </svg>
            Play
          </span>
        </a>
      )}
    </div>
  );
}
