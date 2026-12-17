/* The language and voice menus at the top of the page, filled from the voice catalog. */
import { currentLang, currentVoiceKey, engineLine, langSelect, voiceSelect } from './dom.ts';
import * as Storage from './storage.ts';
import * as Catalog from './voices/catalog.ts';

const ENGINE_LINES = {
	kokoro: 'Voice: Kokoro, a neural voice that runs on this computer.',
	edge: 'Voice: Microsoft neural voices, loaded ahead while you listen.',
} as const satisfies Readonly<Record<Catalog.EngineName, string>>;

function languageName(code: string): string {
	try {
		return new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? code;
	} catch {
		return code;
	}
}

// The language of the open file, kept in the menu even when no voice here speaks it.
let fileLanguage = '';

export function showLanguage(code: string): void {
	fileLanguage = code;
	fillLanguages();
}

function fillLanguages(): void {
	const codes = [...new Set([...Catalog.languages(), fileLanguage])].filter(Boolean).sort();
	// A refill (a voice engine failed) keeps the language shown, which may be the file's own.
	const wanted = langSelect.value || Storage.get('read-aloud-lang', 'en');
	const options = codes.map((code) => new Option(languageName(code), code));

	langSelect.replaceChildren(...options);

	langSelect.value = codes.includes(wanted)
		? wanted
		: 'en';

	document.documentElement.lang = langSelect.value;
}

function groupNode(group: Catalog.VoiceGroup): HTMLOptGroupElement {
	const node = document.createElement('optgroup');
	const options = group.choices.map((choice) => new Option(choice.label, choice.key));

	node.label = group.label;
	node.append(...options);

	return node;
}

export const NO_VOICE = 'No natural voice reads this language in this browser. ' +
	'Open this page in Microsoft Edge, on a computer or on Android, for the Microsoft voices.';

export function describeEngine(): void {
	engineLine.textContent = currentVoiceKey() === ''
		? NO_VOICE
		: ENGINE_LINES[Catalog.engineOf(currentVoiceKey())];
}

export function fillVoices(): void {
	const lang = currentLang();

	voiceSelect.replaceChildren(...Catalog.groups(lang).map(groupNode));
	voiceSelect.value = Catalog.chosenKey(lang);
	describeEngine();
}

// Both menus again, after the catalog changed (an engine failed).
export function refreshMenus(): void {
	fillLanguages();
	fillVoices();
}

export async function loadMenus(): Promise<void> {
	await Catalog.load();
	refreshMenus();
}
