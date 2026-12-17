/* Runs the Kokoro model away from the page, so the page never stalls.
   kokoro-js is loaded from the network when the worker starts (import(), not installed),
   so the built page stays one small file and the model code downloads once. */

export type Device = 'webgpu' | 'wasm';

export interface ProgressInfo {
	status: string;
	file?: string;
	loaded?: number;
	total?: number;
}

export type WorkerRequest =
	| {
		type: 'load';
		module: string;
		model: string;
		device: Device;
	} |
	{
		type: 'speak';
		id: number;
		text: string;
		voice: string;
	};

export type WorkerReply =
	| { type: 'progress'; progress: ProgressInfo } |
	// gpuError: why the graphics card could not run the voice, when it fell back to the processor.
	{
		type: 'ready';
		device: Device;
		gpuError?: string;
	} |
	{ type: 'failed'; error: string } |
	{
		type: 'done';
		id: number;
		wav?: ArrayBuffer;
		// How long the line took to make, and how long it plays at normal speed.
		ms?: number;
		seconds?: number;
		error?: string;
	};

// The small part of kokoro-js that is used here.
interface KokoroAudio {
	audio: Float32Array;
	sampling_rate: number;
	toWav(): ArrayBuffer;
}

interface KokoroVoiceModel {
	generate(text: string, options: { voice: string }): Promise<KokoroAudio>;
}

interface KokoroModule {
	KokoroTTS: {
		from_pretrained(
			model: string,
			options: {
				device: Device;
				dtype: 'fp32' | 'q8';
				progress_callback: (progress: ProgressInfo) => void;
			},
		): Promise<KokoroVoiceModel>;
	};
}

let tts: KokoroVoiceModel | null = null;

const reply = (message: WorkerReply, transfer: Transferable[] = []): void => {
	self.postMessage(message, { transfer });
};

const messageOf = (error: Error | string): string =>
	error instanceof Error
		? error.message
		: String(error);

async function load(request: Extract<WorkerRequest, { type: 'load' }>): Promise<void> {
	try {
		// kokoro-js keeps its runtime settings inside its own bundle. On a cross-origin isolated page
		// the runtime picks half the processor threads, at most 4; measured on this PC, 8 threads
		// made speech no faster than 4, so that default stays.
		const { KokoroTTS } = await import(/* @vite-ignore */ request.module) as KokoroModule;
		const fromDevice = (device: Device): Promise<KokoroVoiceModel> =>
			KokoroTTS.from_pretrained(request.model, {
				device,
				dtype: device === 'webgpu'
					? 'fp32'
					: 'q8',
				progress_callback: (progress) => reply({ type: 'progress', progress }),
			});
		let device = request.device;
		let gpuError: string | undefined;

		try {
			tts = await fromDevice(device);
		} catch (error) {
			if (device !== 'webgpu')
				throw error;

			gpuError = messageOf(error as Error);
			device = 'wasm';
			tts = await fromDevice(device);
		}

		reply({
			type: 'ready',
			device,
			gpuError,
		});
	} catch (error) {
		reply({ type: 'failed', error: messageOf(error as Error) });
	}
}

async function speak(request: Extract<WorkerRequest, { type: 'speak' }>): Promise<void> {
	try {
		if (!tts)
			throw new Error('the voice is not loaded');

		const started = performance.now();
		const audio = await tts.generate(request.text, { voice: request.voice });
		const ms = performance.now() - started;
		const wav = audio.toWav();

		reply({
			type: 'done',
			id: request.id,
			wav,
			ms,
			seconds: audio.audio.length / audio.sampling_rate,
		}, [wav]);
	} catch (error) {
		reply({
			type: 'done',
			id: request.id,
			error: messageOf(error as Error),
		});
	}
}

self.addEventListener('message', (event: MessageEvent<WorkerRequest>) => {
	if (event.data.type === 'load') {
		void load(event.data);
	} else {
		void speak(event.data);
	}
});
