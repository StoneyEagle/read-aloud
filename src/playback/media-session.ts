/* The phone's lock screen, notification and headset buttons: they show the line being read
   and control the reader, so it can be used with the screen off. */
import MediaSession from '@nomercy-entertainment/media-session';

export interface Controls {
	play: () => void;
	pause: () => void;
	stop: () => void;
	previous: () => void;
	next: () => void;
}

export interface NowReading {
	state: 'idle' | 'playing' | 'paused';
	line: string;
	place: string;
	file: string;
}

const session = new MediaSession();
const ARTWORK_SIZES = [192, 512];
const MAX_TITLE = 120;
let shown = '';

function artwork(): MediaImage[] {
	return ARTWORK_SIZES.map((size) => ({
		src: new URL(`icon-${size}.png`, document.baseURI).href,
		sizes: `${size}x${size}`,
		type: 'image/png',
	}));
}

export function connect(controls: Controls): void {
	session.setActionHandler(controls);
}

export function show(now: NowReading): void {
	session.setPlaybackState(now.state === 'idle'
		? 'none'
		: now.state);

	const key = `${now.state === 'idle'}|${now.line}|${now.place}|${now.file}`;

	// The same text again would make the notification flicker.
	if (key === shown) {
		return;
	}

	if (now.state === 'idle') {
		shown = key;
		navigator.mediaSession.metadata = null;

		return;
	}

	shown = key;

	session.setMetadata({
		title: now.line.slice(0, MAX_TITLE),
		artist: now.place,
		album: now.file,
		artwork: artwork(),
	});
}
