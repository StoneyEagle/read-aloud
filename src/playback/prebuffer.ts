/* Waits, before a slow voice starts, until enough speech is ready to play without stopping.
   A fast voice needs a line or two. A voice that is slower than speech can never stay ahead
   for ever, so it gets a head start sized by how fast it really works (its pace) and by the
   reading speed: enough to bridge a minute or so, and then it prepares the next stretch. */
import { say } from '../dom.ts';
import type { Pace } from '../voices/pace.ts';
import * as Clips from './clips.ts';

// Seconds of speech to have ready: at least this much, at most that much.
const MIN_SECONDS = 6;
const MAX_SECONDS = 30;
// The stretch of reading the head start should bridge, in seconds.
const BRIDGE_SECONDS = 45;
const SLOW_NOTICE = 'The Kokoro voice makes speech slower than it plays on this computer, ' +
	'so it stops now and then to get ahead. The Microsoft voice, or a computer with a graphics card, ' +
	'reads without stops.';

let slowNoticeShown = false;

// Each second of reading uses `rate` seconds of speech; each second of work makes 1 / factor.
export function targetSeconds(factor: number | null, rate: number): number {
	if (factor === null) {
		return MIN_SECONDS;
	}

	const drain = rate - 1 / factor;

	return Math.min(MAX_SECONDS, Math.max(MIN_SECONDS, BRIDGE_SECONDS * drain));
}

function preparing(ready: number, seconds: number, target: number, available: number): string {
	const estimate = Math.max(ready + 1, Math.ceil(target / (seconds / ready)));
	const needed = Math.min(available, estimate);

	return `Preparing the Kokoro voice: ${ready} of ${needed} lines ready`;
}

// `clips` are the line being read and the lines after it, in order. Resolves when enough is
// ready, when a clip failed, or when `isCurrent` says this reading moved on.
export async function fill(
	clips: Promise<string | null>[],
	pace: Pace,
	rate: number,
	isCurrent: () => boolean,
): Promise<void> {
	let ready = 0;
	let seconds = 0;
	let target = MIN_SECONDS;
	let shown = false;

	for (const clip of clips) {
		const url = await clip;

		if (!isCurrent() || url === null) {
			break;
		}

		ready += 1;
		seconds += Clips.secondsOf(url);
		target = targetSeconds(pace.factor(), rate);

		if (seconds >= target) {
			break;
		}

		say(preparing(ready, seconds, target, clips.length));
		shown = true;
	}

	if (!isCurrent()) {
		return;
	}

	if (shown) {
		say('');
	}

	if ((pace.factor() ?? 0) > 1 && !slowNoticeShown) {
		slowNoticeShown = true;
		say(SLOW_NOTICE);
	}
}
