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
	{ type: 'ready'; device: Device } |
	{ type: 'failed'; error: string } |
	{
		type: 'done';
		id: number;
		wav?: ArrayBuffer;
		error?: string;
	};

// The small part of kokoro-js that is used here.
interface KokoroAudio {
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

		try {
			tts = await fromDevice(device);
		} catch (error) {
			if (device !== 'webgpu')
				throw error;

			device = 'wasm';
			tts = await fromDevice(device);
		}

		reply({ type: 'ready', device });
	} catch (error) {
		reply({ type: 'failed', error: messageOf(error as Error) });
	}
}

async function speak(request: Extract<WorkerRequest, { type: 'speak' }>): Promise<void> {
	try {
		if (!tts)
			throw new Error('the voice is not loaded');

		const wav = (await tts.generate(request.text, { voice: request.voice })).toWav();

		reply({
			type: 'done',
			id: request.id,
			wav,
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
