/* Microsoft's neural voices (the Edge read-aloud service), straight from the browser.
   A port of rany2/edge-tts 7.3.1, by way of NomNomzBot's EdgeTtsProvider.
   Microsoft accepts the connection only from a browser that says it is Edge. */
import { token, TRUSTED_CLIENT_TOKEN } from './edge-token.ts';
import type { ClipEngine, VoiceInfo } from './types.ts';

const SERVICE = 'https://speech.platform.bing.com/consumer/speech/synthesize/readaloud';
const WS_URL = 'wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1';
const VOICES_URL = `${SERVICE}/voices/list?trustedclienttoken=${TRUSTED_CLIENT_TOKEN}`;
// Edge on a computer says "Edg/", Edge for Android "EdgA/"; Microsoft accepts both (tested 2026-12-17).
const EDGE_VERSION = navigator.userAgent.match(/EdgA?\/([\d.]+)/)?.[1];
const GEC_VERSION = `2-${EDGE_VERSION ?? '143.0.3650.75'}`;
const CONNECT_TRIES = 3;
const CLIP_TIMEOUT_MS = 20000;
const RETRY_PAUSE_MS = 250;
const SSML_NAMESPACE = 'http://www.w3.org/2001/10/synthesis';
const AUDIO_FORMAT = 'audio-24khz-48kbitrate-mono-mp3';

const toHex = (byte: number): string => byte.toString(16).padStart(2, '0');
const randomBytes = (): Uint8Array => crypto.getRandomValues(new Uint8Array(16));
const newId = (): string => Array.from(randomBytes(), toHex).join('');
const stamp = (): string =>
	new Date().toUTCString().replace('GMT', 'GMT+0000 (Coordinated Universal Time)');
const escapeXml = (text: string): string => text
	.replace(/&/g, '&amp;')
	.replace(/</g, '&lt;')
	.replace(/>/g, '&gt;')
	.replace(/"/g, '&quot;')
	.replace(/'/g, '&apos;');

function configMessage(): string {
	const headers = `X-Timestamp:${stamp()}\r\nContent-Type:application/json; charset=utf-8\r\n` +
		'Path:speech.config\r\n\r\n';
	const options = '"metadataoptions":{"sentenceBoundaryEnabled":false,"wordBoundaryEnabled":false}';

	return `${headers}{"context":{"synthesis":{"audio":{${options},"outputFormat":"${AUDIO_FORMAT}"}}}}`;
}

// A Microsoft voice id starts with its locale: "nl-NL-ColetteNeural" speaks nl-NL.
const localeOf = (voice: string): string =>
	voice.split('-').slice(0, 2).join('-');

function ssmlMessage(text: string, voice: string): string {
	const prosody = `<prosody rate='+0%' pitch='+0Hz'>${escapeXml(text)}</prosody>`;
	const ssml = `<speak version='1.0' xmlns='${SSML_NAMESPACE}' xml:lang='${localeOf(voice)}'>` +
		`<voice name='${escapeXml(voice)}'>${prosody}</voice></speak>`;
	const headers = `X-RequestId:${newId()}\r\nContent-Type:application/ssml+xml\r\n` +
		`X-Timestamp:${stamp()}\r\nPath:ssml\r\n\r\n`;

	return `${headers}${ssml}`;
}

// An audio frame: two bytes of header length, a header that names Path:audio, then the audio.
function audioOf(buffer: ArrayBuffer): Uint8Array<ArrayBuffer> | null {
	const bytes = new Uint8Array(buffer);

	if (bytes.length < 2)
		return null;

	const headerLength = ((bytes[0] ?? 0) << 8) | (bytes[1] ?? 0);

	if (2 + headerLength > bytes.length)
		return null;

	const header = new TextDecoder().decode(bytes.subarray(2, 2 + headerLength));

	return header.includes('Path:audio')
		? bytes.slice(2 + headerLength)
		: null;
}

function socketUrl(): string {
	return `${WS_URL}?TrustedClientToken=${TRUSTED_CLIENT_TOKEN}&Sec-MS-GEC=${token()}` +
		`&Sec-MS-GEC-Version=${GEC_VERSION}&ConnectionId=${newId()}`;
}

// Resolves with an mp3 Blob, or rejects.
function synthesizeOnce(text: string, voice: string, signal: AbortSignal): Promise<Blob> {
	return new Promise<Blob>((resolve, reject) => {
		const socket = new WebSocket(socketUrl());
		const parts: Uint8Array<ArrayBuffer>[] = [];
		let opened = false;
		let done = false;

		const finish = (error: string | null, blob?: Blob): void => {
			if (done) return;

			done = true;
			window.clearTimeout(timer);
			signal.removeEventListener('abort', onAbort);

			try {
				socket.close();
			} catch {
				/* already closed */
			}

			if (error !== null || !blob) {
				reject(new Error(error ?? 'no audio'));
			} else {
				resolve(blob);
			}
		};

		const onAbort = (): void => finish('aborted');
		const timer = window.setTimeout(() => finish('timed out'), CLIP_TIMEOUT_MS);

		const finishTurn = (): void => {
			const blob = new Blob(parts, { type: 'audio/mpeg' });

			if (blob.size === 0) {
				finish('no audio');
			} else {
				finish(null, blob);
			}
		};

		const onMessage = (event: MessageEvent<string | ArrayBuffer>): void => {
			if (typeof event.data === 'string') {
				if (event.data.includes('Path:turn.end')) {
					finishTurn();
				}

				return;
			}

			const audio = audioOf(event.data);

			if (audio && audio.length > 0) {
				parts.push(audio);
			}
		};

		socket.binaryType = 'arraybuffer';
		signal.addEventListener('abort', onAbort);

		socket.onopen = () => {
			opened = true;
			socket.send(configMessage());
			socket.send(ssmlMessage(text, voice));
		};

		socket.onmessage = onMessage;

		socket.onerror = () => finish(opened
			? 'connection lost'
			: 'refused');

		socket.onclose = () => finish(opened
			? 'closed early'
			: 'refused');
	});
}

const pause = (ms: number): Promise<void> =>
	new Promise<void>((resolve) => window.setTimeout(resolve, ms));

// Microsoft refuses a handshake now and then even when all is right; a fresh socket usually works.
async function synthesize(text: string, voice: string, signal: AbortSignal): Promise<Blob> {
	let last = new Error('no attempt made');

	for (let attempt = 1; attempt <= CONNECT_TRIES; attempt += 1) {
		try {
			return await synthesizeOnce(text, voice, signal);
		} catch (error) {
			last = error instanceof Error
				? error
				: new Error(String(error));

			if (signal.aborted)
				throw last;

			await pause(RETRY_PAUSE_MS * attempt);
		}
	}

	throw last;
}

interface EdgeVoiceEntry {
	ShortName: string;
	Locale: string;
	Gender: string;
}

function labelOf(voice: EdgeVoiceEntry): string {
	const name = voice.ShortName.split('-').slice(2).join('-').replace(/Neural$/, '');

	return `${name} (${voice.Locale}, ${voice.Gender})`;
}

async function list(): Promise<VoiceInfo[]> {
	const response = await fetch(VOICES_URL);

	if (!response.ok)
		throw new Error(`voice list answered ${response.status}`);

	const voices = await response.json() as EdgeVoiceEntry[];

	return voices.map((voice) => ({
		id: voice.ShortName,
		lang: voice.Locale,
		label: labelOf(voice),
	}));
}

export const EdgeVoice = {
	name: 'edge',
	parallel: 2,
	available: Boolean(EDGE_VERSION),
	list,
	synthesize,
} as const satisfies ClipEngine;
