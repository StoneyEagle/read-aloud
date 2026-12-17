/* The language and voice menus at the top of the page, filled from the voice catalog. */
import { currentLang, currentVoiceKey, engineLine, langSelect, voiceSelect } from './dom.ts';
import * as Storage from './storage.ts';
import * as Catalog from './voices/catalog.ts';

const ENGINE_LINES = {
	kokoro: 'Voice: Kokoro, a neural voice that runs on this computer.',
	edge: 'Voice: Microsoft neural voices, loaded ahead while you listen.',
	browser: 'Voice: the browser\'s own voices. Open this page in Microsoft Edge for the natural Microsoft voices.',
} as const satisfies Readonly<Record<Catalog.EngineName, string>>;

function languageName(code: string): string {
	try {
		return new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? code;
	} catch {
		return code;
	}
}

function fillLanguages(): void {
	const codes = Catalog.languages();
	// A refill (the browser found more voices) keeps the language shown, which may be the file's own.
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

export function describeEngine(): void {
	engineLine.textContent = ENGINE_LINES[Catalog.engineOf(currentVoiceKey())];
}

export function fillVoices(): void {
	const lang = currentLang();

	voiceSelect.replaceChildren(...Catalog.groups(lang).map(groupNode));
	voiceSelect.value = Catalog.chosenKey(lang);
	describeEngine();
}

// Both menus again, after the catalog changed (an engine failed, or the browser found voices).
export function refreshMenus(): void {
	fillLanguages();
	fillVoices();
}

export async function loadMenus(): Promise<void> {
	await Catalog.load();
	refreshMenus();
}
