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
	list(): Promise<VoiceInfo[]>;
	synthesize(text: string, voiceId: string, signal: AbortSignal): Promise<Blob>;
}
