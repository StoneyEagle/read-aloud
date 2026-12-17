/* Finds the language a text is written in, so it is read with a voice that speaks it. */
import { francAll } from 'franc-min';

interface LanguageGuess {
	readonly detectedLanguage: string;
	readonly confidence: number;
}

interface Detector {
	detect: (text: string) => Promise<readonly LanguageGuess[]>;
}

interface DetectorFactory {
	availability: () => Promise<string>;
	create: () => Promise<Detector>;
}

declare global {
	interface Window {
		// The browser's own language detector (Chrome 138 and later); missing elsewhere.
		LanguageDetector?: DetectorFactory;
	}
}

const SAMPLE_CHARS = 4000;
const MIN_CONFIDENCE = 0.6;
const UNKNOWN = 'und';

// Below this much prose franc guesses ("Hello world" comes out Dutch). Above it, its best pick
// was right on every real file tried, even with close relatives (German for Dutch) right behind.
const MIN_LIBRARY_CHARS = 40;

let detector: Detector | null = null;

// Only a detector that is ready now: a model download needs a click and would hold up reading.
async function readyDetector(): Promise<Detector | null> {
	const factory = window.LanguageDetector;

	if (detector || !factory || await factory.availability() !== 'available') {
		return detector;
	}

	detector = await factory.create();

	return detector;
}

async function browserGuess(text: string): Promise<string> {
	const best = (await (await readyDetector())?.detect(text))?.[0];
	const known = best !== undefined && best.detectedLanguage !== UNKNOWN;
	const sure = known && best.confidence >= MIN_CONFIDENCE;

	return sure
		? best.detectedLanguage
		: '';
}

// franc names languages with three letters ("eng"); Intl turns them into the two the menus use ("en").
function libraryGuess(text: string): string {
	const [best] = francAll(text, { minLength: MIN_LIBRARY_CHARS });

	return best !== undefined && best[0] !== UNKNOWN
		? Intl.getCanonicalLocales(best[0])[0] ?? ''
		: '';
}

// The two-letter language of the text, or '' when it cannot be told for sure.
export async function detectLanguage(text: string): Promise<string> {
	const sample = text.slice(0, SAMPLE_CHARS);
	const fromBrowser = await browserGuess(sample).catch(() => '');
	const guess = fromBrowser || libraryGuess(sample);

	return guess.split('-')[0] ?? '';
}
