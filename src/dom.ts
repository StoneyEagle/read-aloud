/* The page elements, found once. index.html owns them: a missing one is a bug, so it throws. */

type ElementType<T extends HTMLElement> = new () => T;

export function element<T extends HTMLElement>(id: string, type: ElementType<T>): T {
	const found = document.getElementById(id);

	if (!(found instanceof type)) {
		throw new Error(`#${id} is missing from index.html`);
	}

	return found;
}

export const header = element('top', HTMLElement);
export const doc = element('doc', HTMLElement);
export const drop = element('drop', HTMLElement);
export const status = element('status', HTMLElement);
export const engineLine = element('engine', HTMLElement);
export const bar = element('bar', HTMLElement);
export const toggleButton = element('toggle', HTMLButtonElement);
export const readButton = element('read', HTMLButtonElement);
export const openButton = element('open', HTMLButtonElement);
export const fileInput = element('file', HTMLInputElement);
export const langSelect = element('lang', HTMLSelectElement);
export const voiceSelect = element('voice', HTMLSelectElement);
export const rateLabel = element('rate', HTMLElement);
export const volumeSlider = element('volume', HTMLInputElement);

export function say(message: string, isError = false): void {
	status.textContent = message;
	status.classList.toggle('error', isError);
}

// English unless you pick another language; the browser's own language is not a hint.
export const currentLang = (): string => langSelect.value || 'en';

export const currentVoiceKey = (): string => voiceSelect.value;
