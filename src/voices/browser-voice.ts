/* The browser's own voices: the last resort, and the only engine that speaks
   directly instead of making a clip. Natural and neural voices rank first;
   the old robotic ones are never offered. */
import type { VoiceInfo } from './types.ts';

const NATURAL = /natural|neural/i;
const ONLINE = /\bonline\b/i;
const APPLE = /premium|enhanced|siri/i;
const ROBOTIC = /espeak|compact/i;
const NEVER_OFFERED = /\bmicrosoft (david|mark|zira)\b|^google\b/i;
const MAX_CHOICES = 8;

export interface SpeakOptions {
	voiceId: string;
	lang: string;
	rate: number;
	volume: number;
}

export const available = 'speechSynthesis' in window;

const all = (): SpeechSynthesisVoice[] =>
	available
		? window.speechSynthesis.getVoices()
		: [];

function sameLanguage(voice: SpeechSynthesisVoice, lang: string): boolean {
	return voice.lang.replace('_', '-').toLowerCase().startsWith(lang.slice(0, 2).toLowerCase()) &&
		!NEVER_OFFERED.test(voice.name);
}

function rank(voice: SpeechSynthesisVoice, lang: string): number {
	let score = 10;

	if (NATURAL.test(voice.name)) {
		score += 100;
	} else if (ONLINE.test(voice.name)) {
		score += 80;
	} else if (APPLE.test(voice.name)) {
		score += 60;
	}

	if (ROBOTIC.test(voice.name)) {
		score -= 20;
	}

	if (!voice.localService) {
		score += 5;
	}

	const region = voice.lang.replace('_', '-').toLowerCase();

	if (region === lang.toLowerCase()) {
		score += 3;
	} else if (lang.length === 2 && region === `${lang.toLowerCase()}-us`) {
		score += 2;
	}

	return score;
}

// The best voices for a language, best first.
export function choices(lang: string): SpeechSynthesisVoice[] {
	const voices = all();
	let matching = voices.filter((voice) => sameLanguage(voice, lang));

	// A machine with only the voices we never offer still gets a voice.
	if (matching.length === 0) {
		matching = voices.filter((voice) => voice.lang.toLowerCase().startsWith(lang.slice(0, 2)));
	}

	return matching
		.map((voice) => ({ voice, score: rank(voice, lang) }))
		.sort((left, right) => right.score - left.score)
		.slice(0, MAX_CHOICES)
		.map((entry) => entry.voice);
}

export function list(): VoiceInfo[] {
	return all()
		.filter((voice) => !NEVER_OFFERED.test(voice.name))
		.map((voice) => ({
			id: voice.name,
			lang: voice.lang,
			label: voice.name,
		}));
}

// Says one line. `done` runs when it ends; `failed` gets the error name.
// `stillWanted` is asked just before the line is spoken, because a stop may have come in between.
export function speak(
	text: string,
	{ voiceId, lang, rate, volume }: SpeakOptions,
	done: () => void,
	failed: (error: string) => void,
	stillWanted: () => boolean,
): void {
	const utterance = new SpeechSynthesisUtterance(text);

	utterance.lang = lang;
	utterance.rate = rate;
	utterance.volume = volume;
	const voice = all().find((candidate) => candidate.name === voiceId) ?? choices(lang)[0];

	if (voice) {
		utterance.voice = voice;
		utterance.lang = voice.lang;
	}

	utterance.onend = done;

	utterance.onerror = (event) => {
		if (event.error !== 'interrupted' && event.error !== 'canceled') {
			failed(event.error);
		}
	};

	// A speak right after a cancel is sometimes dropped by Chrome; give the cancel a moment.
	window.setTimeout(() => {
		if (stillWanted()) {
			window.speechSynthesis.speak(utterance);
		}
	}, 40);
}

export function cancel(): void {
	if (available) {
		window.speechSynthesis.cancel();
	}
}

export function onChange(callback: () => void): void {
	if (available) {
		window.speechSynthesis.addEventListener('voiceschanged', callback);
	}
}
