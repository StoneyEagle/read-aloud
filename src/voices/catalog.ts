/* One voice menu for every engine. An option key is "engine:id", for example
   "kokoro:af_heart", "edge:en-US-AriaNeural" or "browser:" (the browser's best voice). */
import { merge } from '@nomercy-entertainment/strict-typescript/array';
import * as Storage from '../storage.ts';
import * as BrowserVoice from './browser-voice.ts';
import { EdgeVoice } from './edge-voice.ts';
import { KokoroVoice } from './kokoro-voice.ts';
import type { ClipEngine, ClipEngineName, VoiceInfo } from './types.ts';

export type EngineName = ClipEngineName | 'browser';

export interface VoiceChoice {
	key: string;
	label: string;
}

export interface VoiceGroup {
	label: string;
	choices: VoiceChoice[];
}

const DEFAULT_KOKORO = 'af_heart';
const DEFAULT_EDGE = 'en-US-AriaNeural';
const FALLBACK_EDGE_LIST: VoiceInfo[] = [
	{
		id: DEFAULT_EDGE,
		lang: 'en-US',
		label: 'Aria (en-US, Female)',
	},
];
const CLIP_ENGINES = {
	kokoro: KokoroVoice,
	edge: EdgeVoice,
} as const satisfies Readonly<Record<ClipEngineName, ClipEngine>>;
const ENGINE_LABELS = {
	kokoro: 'Kokoro',
	edge: 'Microsoft',
	browser: 'browser',
} as const satisfies Readonly<Record<EngineName, string>>;

let edgeVoices: VoiceInfo[] = [];
let kokoroVoices: VoiceInfo[] = [];
let hasGpu = false;
const failed = new Set<EngineName>();

export const engineLabel = (engine: EngineName): string => ENGINE_LABELS[engine];

export const shortLang = (lang: string): string => lang.replace('_', '-').slice(0, 2).toLowerCase();

export const keyOf = (engine: EngineName, id: string): string => `${engine}:${id}`;

export function engineOf(key: string): EngineName {
	const engine = key.slice(0, key.indexOf(':'));

	return engine === 'kokoro' || engine === 'edge'
		? engine
		: 'browser';
}

export const voiceIdOf = (key: string): string => key.slice(key.indexOf(':') + 1);

// The clip engine behind an option key, or null when the browser speaks it directly.
export function clipEngineOf(key: string): ClipEngine | null {
	const engine = engineOf(key);

	return engine === 'browser'
		? null
		: CLIP_ENGINES[engine];
}

const showsKokoro = (): boolean => KokoroVoice.available && !failed.has('kokoro');

const showsEdge = (): boolean => EdgeVoice.available && !failed.has('edge');

// The browser's own voices are the last resort: for a browser that is not Edge, or once another engine failed.
const showsBrowser = (): boolean =>
	BrowserVoice.available && (!EdgeVoice.available || failed.size > 0);

async function loadEdgeVoices(): Promise<VoiceInfo[]> {
	try {
		return await EdgeVoice.list();
	} catch {
		// The list is only the menu; reading still tries the Edge voice.
		return FALLBACK_EDGE_LIST;
	}
}

export async function load(): Promise<void> {
	hasGpu = await KokoroVoice.gpu;
	kokoroVoices = await KokoroVoice.list();

	if (showsEdge() && edgeVoices.length === 0) {
		edgeVoices = await loadEdgeVoices();
	}
}

export function languages(): string[] {
	const codes = new Set<string>(['en']);

	if (showsEdge()) {
		for (const voice of edgeVoices) {
			codes.add(shortLang(voice.lang));
		}
	}

	if (showsBrowser()) {
		for (const voice of BrowserVoice.list()) {
			codes.add(shortLang(voice.lang));
		}
	}

	return [...codes].sort();
}

const byLabel = (left: VoiceInfo, right: VoiceInfo): number =>
	left.label.localeCompare(right.label);

const toChoice = (engine: EngineName, voice: VoiceInfo) => ({
	key: keyOf(engine, voice.id),
	label: voice.label,
}) as const satisfies VoiceChoice;

function kokoroGroups(lang: string): VoiceGroup[] {
	if (lang !== 'en' || !showsKokoro()) {
		return [];
	}

	const slow = hasGpu
		? ''
		: ' (slow without a graphics card)';

	return [
		{
			label: `Kokoro, on this computer${slow}`,
			choices: kokoroVoices.map((voice) => toChoice('kokoro', voice)),
		},
	];
}

function edgeGroups(lang: string): VoiceGroup[] {
	if (!showsEdge()) {
		return [];
	}

	const matching = edgeVoices.filter((voice) => shortLang(voice.lang) === lang).sort(byLabel);

	return matching.length === 0
		? []
		: [{ label: 'Microsoft', choices: matching.map((voice) => toChoice('edge', voice)) }];
}

function browserGroups(lang: string): VoiceGroup[] {
	if (!showsBrowser()) {
		return [];
	}

	const own = BrowserVoice.choices(lang).map((voice) => toChoice('browser', {
		id: voice.name,
		lang: voice.lang,
		label: voice.name,
	}));
	const automatic = { key: keyOf('browser', ''), label: 'Automatic (best voice)' };

	return [{ label: 'This browser', choices: [automatic, ...own] }];
}

export const groups = (lang: string): readonly VoiceGroup[] =>
	merge(kokoroGroups(lang), edgeGroups(lang), browserGroups(lang));

function browserBestKey(lang: string): string {
	const best = BrowserVoice.choices(lang)[0];

	return keyOf('browser', best?.name ?? '');
}

// Kokoro with a graphics card, else Microsoft, else the best browser voice.
export function defaultKey(lang: string): string {
	if (lang === 'en' && hasGpu && showsKokoro()) {
		return keyOf('kokoro', DEFAULT_KOKORO);
	}

	const edge = edgeGroups(lang)[0]?.choices ?? [];
	const aria = edge.find((choice) => choice.key === keyOf('edge', DEFAULT_EDGE));
	const first = aria ?? edge[0];

	return first?.key ?? browserBestKey(lang);
}

const storedKey = (lang: string): string => `read-aloud-voice-${lang}`;

export function chosenKey(lang: string): string {
	const wanted = Storage.get(storedKey(lang), '');
	const keys = groups(lang).flatMap((group) => group.choices.map((choice) => choice.key));
	const known = keys.includes(wanted);

	return known
		? wanted
		: defaultKey(lang);
}

export const remember = (lang: string, key: string): void => {
	Storage.set(storedKey(lang), key);
};

export const markFailed = (engine: EngineName): void => {
	failed.add(engine);
};

// The voice to read with once an engine stopped answering: Microsoft after Kokoro, else the browser.
export function fallbackKey(lang: string, from: EngineName): string {
	const edge = from === 'kokoro'
		? edgeGroups(lang)[0]?.choices[0]
		: undefined;

	return edge?.key ?? browserBestKey(lang);
}
