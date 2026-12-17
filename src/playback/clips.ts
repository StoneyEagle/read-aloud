/* Clips are the audio files an engine makes for the lines of text. This keeps them:
   a queue that makes a few at a time, ahead of the line being read, and a cache so a
   line is made once. A clip is a blob address, or null when the engine failed. */
import type { ClipEngine } from '../voices/types.ts';

const MAX_KEPT = 300;
const WAV_HEADER_BYTES = 44;
const WAV_BYTE_RATE_AT = 28;

interface Entry {
	promise: Promise<string | null>;
	url: string | null;
}

interface Job {
	key: string;
	engine: ClipEngine;
	text: string;
	voiceId: string;
	resolve(url: string | null): void;
}

const cache = new Map<string, Entry>();
const queue: Job[] = [];
const active = new Map<string, number>();
const secondsOfUrl = new Map<string, number>();
let controller = new AbortController();

const keyOf = (engine: ClipEngine, voiceId: string, text: string): string =>
	`${engine.name}\u0000${voiceId}\u0000${text}`;

function activeCount(engine: ClipEngine): number {
	return active.get(engine.name) ?? 0;
}

function changeActive(engine: ClipEngine, change: number): void {
	active.set(engine.name, activeCount(engine) + change);
}

const nextStartable = (): number =>
	queue.findIndex((job) => activeCount(job.engine) < job.engine.parallel);

// How long a wav clip plays at normal speed, from its header. Other formats are not measured.
async function wavSeconds(blob: Blob): Promise<number> {
	if (blob.type !== 'audio/wav') {
		return 0;
	}

	const view = new DataView(await blob.slice(0, WAV_HEADER_BYTES).arrayBuffer());
	const bytesPerSecond = view.getUint32(WAV_BYTE_RATE_AT, true);

	return bytesPerSecond > 0
		? (blob.size - WAV_HEADER_BYTES) / bytesPerSecond
		: 0;
}

async function finishJob(job: Job, blob: Blob, signal: AbortSignal): Promise<void> {
	const seconds = await wavSeconds(blob);
	const entry = cache.get(job.key);

	if (signal.aborted || !entry) {
		job.resolve(null);

		return;
	}

	entry.url = URL.createObjectURL(blob);
	secondsOfUrl.set(entry.url, seconds);
	job.resolve(entry.url);
}

function failJob(job: Job, error: Error, signal: AbortSignal): void {
	cache.delete(job.key); // a failed line may be asked for again
	job.resolve(null);

	if (!signal.aborted) {
		console.warn(`${job.engine.name} voice:`, error.message);
	}
}

function run(job: Job): void {
	const { signal } = controller;

	changeActive(job.engine, 1);

	job.engine
		.synthesize(job.text, job.voiceId, signal)
		.then(
			(blob) => finishJob(job, blob, signal),
			(error: Error) => failJob(job, error, signal),
		)
		.finally(() => {
			changeActive(job.engine, -1);
			pump();
		});
}

function pump(): void {
	let at = nextStartable();

	while (at >= 0) {
		const [job] = queue.splice(at, 1);

		if (job) {
			run(job);
		}

		at = nextStartable();
	}
}

function trim(): void {
	while (cache.size > MAX_KEPT) {
		const oldest = cache.entries().next().value;

		if (!oldest) {
			return;
		}

		const [key, entry] = oldest;

		if (entry.url) {
			URL.revokeObjectURL(entry.url);
			secondsOfUrl.delete(entry.url);
		}

		cache.delete(key);
	}
}

// A line still waiting moves to the front when it is the one being read.
function moveToFront(key: string): void {
	const at = queue.findIndex((job) => job.key === key);
	const [waiting] = at > 0
		? queue.splice(at, 1)
		: [];

	if (waiting) {
		queue.unshift(waiting);
	}
}

// Resolves with a blob address, or null when the voice failed.
export function clip(
	engine: ClipEngine,
	text: string,
	voiceId: string,
	front = false,
): Promise<string | null> {
	const key = keyOf(engine, voiceId, text);
	const cached = cache.get(key);

	if (cached) {
		if (front) {
			moveToFront(key);
		}

		return cached.promise;
	}

	const entry: Entry = { promise: Promise.resolve(null), url: null };
	const promise = new Promise<string | null>((resolve) => {
		const job = {
			key,
			engine,
			text,
			voiceId,
			resolve,
		} as const satisfies Job;

		if (front) {
			queue.unshift(job);
		} else {
			queue.push(job);
		}
	});

	entry.promise = promise;
	cache.set(key, entry);
	trim();
	pump();

	return promise;
}

// Lines queued for an earlier reading position are no longer wanted.
export function dropQueued(): void {
	for (const job of queue.splice(0)) {
		cache.delete(job.key);
		job.resolve(null);
	}
}

export function reset(): void {
	controller.abort();
	controller = new AbortController();
	dropQueued();

	for (const entry of cache.values()) {
		if (entry.url) {
			URL.revokeObjectURL(entry.url);
		}
	}

	cache.clear();
	secondsOfUrl.clear();
}

// The clip's address when it is already made, else null.
export const readyClip = (engine: ClipEngine, voiceId: string, text: string): string | null =>
	cache.get(keyOf(engine, voiceId, text))?.url ?? null;

// How long a made clip plays at normal speed.
export const secondsOf = (url: string): number => secondsOfUrl.get(url) ?? 0;

// Resolves once `count` of the promises settled, or after `maxMs`, whichever comes first.
export function whenBuffered(
	promises: Promise<string | null>[],
	count: number,
	maxMs: number,
): Promise<void> {
	return new Promise<void>((resolve) => {
		let settled = 0;
		const need = Math.min(count, promises.length);
		const timer = window.setTimeout(resolve, maxMs);

		if (need === 0) {
			resolve();
		}

		for (const promise of promises) {
			void promise.finally(() => {
				settled += 1;

				if (settled >= need) {
					window.clearTimeout(timer);
					resolve();
				}
			});
		}
	});
}
