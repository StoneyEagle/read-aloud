/* While reading, a silent sound loops under the voice. A phone with the screen off then keeps
   the reader awake and its lock-screen controls between lines. Chrome treats sound shorter
   than 5 seconds as a short beep without controls, and most lines are shorter, so the silence
   is 10 seconds long. */

const SAMPLE_RATE = 8000;
const SECONDS = 10;
const HEADER_BYTES = 44;
const SILENT_SAMPLE = 128; // 8-bit audio is silent at its middle value

function silentWav(): string {
	const dataBytes = SAMPLE_RATE * SECONDS;
	const bytes = new Uint8Array(HEADER_BYTES + dataBytes).fill(SILENT_SAMPLE);
	const view = new DataView(bytes.buffer);

	const text = (offset: number, value: string): void => {
		for (const [index, char] of [...value].entries()) {
			view.setUint8(offset + index, char.charCodeAt(0));
		}
	};

	text(0, 'RIFF');
	view.setUint32(4, bytes.length - 8, true);
	text(8, 'WAVEfmt ');
	view.setUint32(16, 16, true); // format block size
	view.setUint16(20, 1, true); // plain samples
	view.setUint16(22, 1, true); // one channel
	view.setUint32(24, SAMPLE_RATE, true);
	view.setUint32(28, SAMPLE_RATE, true); // bytes per second
	view.setUint16(32, 1, true); // bytes per sample
	view.setUint16(34, 8, true); // bits per sample
	text(36, 'data');
	view.setUint32(40, dataBytes, true);

	return URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
}

let silence: HTMLAudioElement | null = null;

export function hold(): void {
	if (!silence) {
		silence = new Audio(silentWav());
		silence.loop = true;
	}

	// Without a tap first the browser may refuse; reading then goes on without it.
	silence.play().catch(() => undefined);
}

export function release(): void {
	silence?.pause();
}
