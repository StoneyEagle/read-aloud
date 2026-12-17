import type { Pace } from './pace.ts';

export interface VoiceInfo {
	id: string;
	lang: string;
	label: string;
}

export type ClipEngineName = 'kokoro' | 'edge';

// An engine that makes a clip (an audio file) for one line of text.
export interface ClipEngine {
	readonly name: ClipEngineName;
	// How many clips may be made at the same time.
	readonly parallel: number;
	readonly available: boolean;
	// Present for an engine that can be slower than speech: the reader then buffers by seconds of audio.
	readonly pace?: Pace;
	list(): Promise<VoiceInfo[]>;
	synthesize(text: string, voiceId: string, signal: AbortSignal): Promise<Blob>;
}
