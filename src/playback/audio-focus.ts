/* The silence that fills the gap while the next line loads, so a phone with the screen off keeps
   the reader awake and its lock-screen controls. It plays on the reader's one audio element,
   never next to the voice: two streams at once can make a phone drop all sound to call quality.
   Chrome treats sound shorter than 5 seconds as a short beep without controls, so it is
   10 seconds long, at full media quality (48 kHz, 16-bit). */

const SAMPLE_RATE = 48000;
const BYTES_PER_SAMPLE = 2;
const SECONDS = 10;
const HEADER_BYTES = 44;

function silentWav(): string {
	const dataBytes = SAMPLE_RATE * BYTES_PER_SAMPLE * SECONDS;
	const bytes = new Uint8Array(HEADER_BYTES + dataBytes); // 16-bit audio is silent at zero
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
	view.setUint32(28, SAMPLE_RATE * BYTES_PER_SAMPLE, true); // bytes per second
	view.setUint16(32, BYTES_PER_SAMPLE, true);
	view.setUint16(34, BYTES_PER_SAMPLE * 8, true); // bits per sample
	text(36, 'data');
	view.setUint32(40, dataBytes, true);

	return URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
}

let url = '';

// The reader loops this on its one audio element while a line loads, never on a second one.
export function silentUrl(): string {
	url ||= silentWav();

	return url;
}
