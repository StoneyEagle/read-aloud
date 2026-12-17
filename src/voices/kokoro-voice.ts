/* Kokoro-82M, a small neural voice that runs on this computer (Apache-2.0).
   The model downloads once (about 326 MB for the graphics card, 92 MB without one)
   and the browser keeps it. It runs in a worker so the page never stalls.
   The page is served over https, so the worker is a normal module worker. */
import { createPace } from './pace.ts';
import type { ClipEngine, VoiceInfo } from './types.ts';
import type { Device, WorkerReply, WorkerRequest } from './kokoro.worker.ts';

const createWorker = (): Worker =>
	new Worker(new URL('./kokoro.worker.ts', import.meta.url), { type: 'module' });

const MODULE = 'https://cdn.jsdelivr.net/npm/kokoro-js@1.2.0/+esm';
const MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX';

// A line takes seconds, even on a busy processor (measured: 3 to 14 s). Silence for this long
// means the worker is stuck.
const LINE_TIMEOUT_MS = 120_000;

type Accent = 'US' | 'GB';

// id, name, accent, gender, quality grade from the model card.
const VOICES = [
	['af_heart', 'Heart', 'US', 'female', 'A'], ['af_bella', 'Bella', 'US', 'female', 'A-'],
	['af_nicole', 'Nicole', 'US', 'female', 'B-'], ['af_aoede', 'Aoede', 'US', 'female', 'C+'],
	['af_kore', 'Kore', 'US', 'female', 'C+'], ['af_sarah', 'Sarah', 'US', 'female', 'C+'],
	['af_alloy', 'Alloy', 'US', 'female', 'C'], ['af_nova', 'Nova', 'US', 'female', 'C'],
	['af_sky', 'Sky', 'US', 'female', 'C-'], ['af_jessica', 'Jessica', 'US', 'female', 'D'],
	['af_river', 'River', 'US', 'female', 'D'],
	['am_fenrir', 'Fenrir', 'US', 'male', 'C+'], ['am_michael', 'Michael', 'US', 'male', 'C+'],
	['am_puck', 'Puck', 'US', 'male', 'C+'], ['am_echo', 'Echo', 'US', 'male', 'D'],
	['am_eric', 'Eric', 'US', 'male', 'D'], ['am_liam', 'Liam', 'US', 'male', 'D'],
	['am_onyx', 'Onyx', 'US', 'male', 'D'], ['am_santa', 'Santa', 'US', 'male', 'D-'],
	['am_adam', 'Adam', 'US', 'male', 'F+'],
	['bf_emma', 'Emma', 'GB', 'female', 'B-'], ['bf_isabella', 'Isabella', 'GB', 'female', 'C'],
	['bf_alice', 'Alice', 'GB', 'female', 'D'], ['bf_lily', 'Lily', 'GB', 'female', 'D'],
	['bm_fable', 'Fable', 'GB', 'male', 'C'], ['bm_george', 'George', 'GB', 'male', 'C'],
	['bm_lewis', 'Lewis', 'GB', 'male', 'D+'], ['bm_daniel', 'Daniel', 'GB', 'male', 'D'],
] as const satisfies ReadonlyArray<readonly [string, string, Accent, string, string]>;

export type KokoroProgress =
	| { stage: 'download'; percent: number } |
	{
		stage: 'ready';
		device: Device;
		gpuError?: string;
	};

interface Job {
	resolve(wav: ArrayBuffer): void;
	reject(error: Error): void;
}

interface FileProgress {
	loaded: number;
	total: number;
}

let worker: Worker | null = null;
let ready: Promise<Device> | null = null;
let chain = Promise.resolve<Blob | undefined>(undefined);
let nextId = 0;
let onProgress: (progress: KokoroProgress) => void = () => {};
const pace = createPace();
const jobs = new Map<number, Job>();
const files = new Map<string, FileProgress>();

// A graphics card makes it fast; without one it runs on the processor, about three times slower than speech.
async function hasGraphicsCard(): Promise<boolean> {
	try {
		if (!('gpu' in navigator))
			return false;

		return Boolean(await navigator.gpu.requestAdapter());
	} catch {
		return false;
	}
}

const gpu = hasGraphicsCard();

function percent(): number {
	let loaded = 0;
	let total = 0;

	files.forEach((file) => {
		loaded += file.loaded;
		total += file.total;
	});

	return total > 0
		? Math.floor((loaded / total) * 100)
		: 0;
}

function handle(reply: WorkerReply): void {
	if (reply.type === 'progress') {
		const { status, file, loaded, total } = reply.progress;

		if (status === 'progress' && file && loaded !== undefined && total) {
			files.set(file, { loaded, total });
			onProgress({ stage: 'download', percent: percent() });
		}

		return;
	}

	if (reply.type !== 'done') return; // ready and failed are handled by load()

	const job = jobs.get(reply.id);

	jobs.delete(reply.id);

	if (reply.error !== undefined) {
		job?.reject(new Error(reply.error));
	} else if (reply.wav) {
		pace.record(reply.ms ?? 0, reply.seconds ?? 0);
		job?.resolve(reply.wav);
	}
}

const post = (target: Worker, request: WorkerRequest): void => target.postMessage(request);

// Ends a worker that crashed or stopped answering. Every waiting line fails now, so the reader
// can move on, and the next line starts a fresh worker.
function stopWorker(error: Error): void {
	const waiting = [...jobs.values()];

	worker?.terminate();
	worker = null;
	ready = null;
	jobs.clear();
	files.clear();

	for (const job of waiting) {
		job.reject(error);
	}
}

function load(): Promise<Device> {
	if (ready)
		return ready;

	const starting = gpu.then((hasGpu) => new Promise<Device>((resolve, reject) => {
		const created = createWorker();

		worker = created;

		created.addEventListener('message', (event: MessageEvent<WorkerReply>) => {
			handle(event.data);

			if (event.data.type === 'ready') {
				onProgress({
					stage: 'ready',
					device: event.data.device,
					gpuError: event.data.gpuError,
				});

				resolve(event.data.device);
			} else if (event.data.type === 'failed') {
				reject(new Error(event.data.error));
			}
		});

		// Before it is ready this fails the start; after it, a crash fails every waiting line.
		created.addEventListener('error', () => {
			reject(new Error('the voice worker did not start'));

			if (created === worker) {
				stopWorker(new Error('the voice worker stopped'));
			}
		});

		created.addEventListener('messageerror', () => {
			if (created === worker) {
				stopWorker(new Error('the voice worker sent an unreadable answer'));
			}
		});

		onProgress({ stage: 'download', percent: 0 });

		post(created, {
			type: 'load',
			module: MODULE,
			model: MODEL,
			device: hasGpu
				? 'webgpu'
				: 'wasm',
		});
	}));

	// A failed start may be tried again on the next line.
	starting.catch(() => {
		ready = null;
	});

	ready = starting;

	return starting;
}

function generate(text: string, voice: string): Promise<ArrayBuffer> {
	return new Promise<ArrayBuffer>((resolve, reject) => {
		if (!worker) {
			reject(new Error('the voice worker is not running'));

			return;
		}

		nextId += 1;
		const id = nextId;
		const target = worker;

		const timer = window.setTimeout(() => {
			if (target === worker) {
				stopWorker(new Error('the voice stopped answering'));
			}
		}, LINE_TIMEOUT_MS);

		jobs.set(id, {
			resolve: (wav) => {
				window.clearTimeout(timer);
				resolve(wav);
			},
			reject: (error) => {
				window.clearTimeout(timer);
				reject(error);
			},
		});

		post(target, {
			type: 'speak',
			id,
			text,
			voice,
		});
	});
}

// One line at a time: the model is one engine. A line dropped while it waits is never made.
function synthesize(text: string, voice: string, signal: AbortSignal): Promise<Blob> {
	const work = chain.then(async () => {
		if (signal.aborted)
			throw new Error('aborted');

		await load();

		if (signal.aborted)
			throw new Error('aborted');

		return new Blob([await generate(text, voice)], { type: 'audio/wav' });
	});

	chain = work.catch(() => undefined);

	return work;
}

async function list(): Promise<VoiceInfo[]> {
	return VOICES.map(([id, name, accent, gender, grade]) => ({
		id,
		lang: accent === 'US'
			? 'en-US'
			: 'en-GB',
		label: `${name} (${accent}, ${gender}, grade ${grade})`,
	}));
}

export const KokoroVoice = {
	name: 'kokoro',
	parallel: 1,
	available: true,
	pace,
	list,
	synthesize,
	gpu,
	listen: (callback) => {
		onProgress = callback;
	},
} as const satisfies ClipEngine & {
	readonly gpu: Promise<boolean>;
	listen(callback: (progress: KokoroProgress) => void): void;
};
