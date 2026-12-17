/* Wires the page: the buttons, the keys, dropping and pasting files, and the first load. */
import './styles/reader.css';
import {
	bar,
	currentLang,
	currentVoiceKey,
	doc,
	drop,
	fileInput,
	langSelect,
	openButton,
	readButton,
	say,
	voiceSelect,
	volumeSlider,
} from './dom.ts';
import { revealHeaderOnScrollUp } from './header-reveal.ts';
import { ensureIsolation } from './isolation.ts';
import * as MediaSession from './playback/media-session.ts';
import * as Reader from './playback/reader.ts';
import * as Storage from './storage.ts';
import { detectLanguage } from './text/language.ts';
import { renderMarkdown } from './text/markdown-blocks.ts';
import { describeEngine, fillVoices, loadMenus, showLanguage } from './voice-menu.ts';
import * as Catalog from './voices/catalog.ts';
import { type KokoroProgress, KokoroVoice } from './voices/kokoro-voice.ts';

const MAX_FILE_BYTES = 5 * 1024 * 1024;

function startOrToggle(): void {
	if (Reader.getState() === 'idle') {
		Reader.startWhereLooking();
	} else {
		Reader.toggle();
	}
}

function prepareBlocks(blocks: Element[]): void {
	for (const block of blocks) {
		block.setAttribute('data-block', '');
		block.setAttribute('title', 'Select to read from here');
	}
}

function resumeNote(place: Storage.Place, count: number): string {
	const resumes = (place.block > 0 || place.sentence > 0) && place.block < count;

	return resumes
		? ` Read continues at paragraph ${place.block + 1}.`
		: '';
}

function showPlace(blocks: Element[], place: Storage.Place): void {
	const saved = blocks[place.block];

	if (saved && resumeNote(place, blocks.length) !== '') {
		saved.scrollIntoView({ block: 'center' }); // at once, so Read sees it on screen
		Reader.mark(saved);
	}
}

function applyLanguage(): void {
	document.documentElement.lang = langSelect.value;
	fillVoices();
	Reader.voiceChanged();
}

// Only a language picked by hand is kept; a detected one belongs to its file.
function onLanguageChange(): void {
	Storage.set('read-aloud-lang', langSelect.value);
	applyLanguage();
}

// The language of the prose, not of the code blocks. English when it cannot be told for sure.
async function languageOf(blocks: Element[]): Promise<string> {
	const prose = blocks.filter((block) => !block.matches('pre')).map((block) => block.textContent);
	const detected = await detectLanguage(prose.join('\n')).catch(() => '');

	return detected || 'en';
}

// Each file is read in its own language, not in the one the menu last showed. A language no
// voice here speaks still shows, with no voice, so an English voice never reads it.
function useLanguage(lang: string): void {
	const shown = langSelect.value;

	showLanguage(lang);
	langSelect.value = lang;

	if (lang !== shown) {
		applyLanguage();
	}
}

let shownCount = 0;

// Returns true when the file has text to read.
async function show(markdown: string, name: string): Promise<boolean> {
	shownCount += 1;

	const showing = shownCount;

	Reader.loadDocument(`${name}:${markdown.length}`);
	doc.innerHTML = renderMarkdown(markdown);
	doc.hidden = false;
	drop.hidden = true;

	const blocks = Reader.collect();
	const place = Reader.currentPlace();
	const kept = Storage.keepFile(name, markdown);
	const tooLarge = kept
		? ''
		: ' This file is too large to reopen after a reload.';

	prepareBlocks(blocks);
	// Read waits for the language, or the first lines would play in the old one.
	readButton.disabled = true;
	document.title = `${name} · Read aloud`;
	window.scrollTo({ top: 0 });
	showPlace(blocks, place);

	say(blocks.length === 0
		? `${name} has no text to read.`
		: `${name}: ${blocks.length} paragraphs.${resumeNote(place, blocks.length)}${tooLarge}`);

	const lang = await languageOf(blocks);

	// Another file opened while this one was being looked at: that one wins.
	if (showing !== shownCount) {
		return false;
	}

	useLanguage(lang);
	readButton.disabled = blocks.length === 0;

	return blocks.length > 0;
}

async function reopenKeptFile(): Promise<void> {
	const kept = Storage.keptFile();

	if (kept && await show(kept.markdown, kept.name)) {
		Reader.startWhereLooking();
	}
}

async function openFile(file: File | undefined): Promise<void> {
	if (!file) {
		return;
	}

	if (file.size > MAX_FILE_BYTES) {
		say(`${file.name} is larger than 5 MB. Choose a smaller Markdown file.`, true);

		return;
	}

	try {
		await show(await file.text(), file.name);
	} catch {
		say(`${file.name} could not be read.`, true);
	}
}

const BAR_ACTIONS: ReadonlyMap<string, () => void> = new Map([
	['toggle', Reader.toggle],
	['stop', Reader.stop],
	['rate', Reader.cycleRate],
	['prevSection', () => Reader.step(-1, 'section')],
	['nextSection', () => Reader.step(1, 'section')],
	['prevParagraph', () => Reader.step(-1, 'paragraph')],
	['nextParagraph', () => Reader.step(1, 'paragraph')],
]);

// The lock screen, notification and headset: play and pause only act when they change something.
const LOCK_SCREEN_CONTROLS = {
	play: () => {
		if (Reader.getState() !== 'playing' && !readButton.disabled) {
			startOrToggle();
		}
	},
	pause: () => {
		if (Reader.getState() === 'playing') {
			Reader.toggle();
		}
	},
	stop: Reader.stop,
	previous: () => Reader.step(-1, 'paragraph'),
	next: () => Reader.step(1, 'paragraph'),
} as const satisfies MediaSession.Controls;

function onBarClick(event: MouseEvent): void {
	const target = event.target instanceof Element
		? event.target
		: null;
	const action = target?.closest('button')?.dataset.act ?? '';

	BAR_ACTIONS.get(action)?.();
}

// Select any paragraph to read from there. A link still opens as a link.
function onDocClick(event: MouseEvent): void {
	const target = event.target instanceof Element
		? event.target
		: null;
	const block = target?.closest('[data-block]');
	const index = block
		? Reader.collect().indexOf(block)
		: -1;

	if (target?.closest('a') || index < 0 || readButton.disabled) {
		return;
	}

	Reader.readFrom(index);
}

function onVoiceChange(): void {
	Catalog.remember(currentLang(), currentVoiceKey());
	describeEngine();
	Reader.voiceChanged();
}

function focusIsOnPage(): boolean {
	const active = document.activeElement;

	return active === document.body || active === null;
}

function onKeyDown(event: KeyboardEvent): void {
	const active = document.activeElement;
	const inControls = focusIsOnPage() || active === readButton || bar.contains(active);

	if (event.key === 'Escape' && Reader.getState() !== 'idle' && inControls) {
		Reader.stop();
	}

	// Space starts, pauses and resumes when focus is on the page itself.
	if (event.key === ' ' && focusIsOnPage() && !readButton.disabled) {
		event.preventDefault();
		startOrToggle();
	}
}

function onDragLeave(event: DragEvent): void {
	if (event.relatedTarget === null) {
		document.body.classList.remove('dragging');
	}
}

function onDrop(event: DragEvent): void {
	event.preventDefault();
	document.body.classList.remove('dragging');
	void openFile(event.dataTransfer?.files[0]);
}

function onPaste(event: ClipboardEvent): void {
	const inField = event.target instanceof Element && event.target.closest('input, select, textarea');
	const text = event.clipboardData?.getData('text/plain') ?? '';

	if (!inField && text.trim() !== '') {
		void show(text, 'Pasted text');
	}
}

function onFileChosen(): void {
	void openFile(fileInput.files?.[0]);
	fileInput.value = '';
}

function onVolume(): void {
	Reader.setVolume(Number(volumeSlider.value));
}

// Kokoro on the processor is slower than speech: say why the graphics card is not used.
function processorNote(gpuError: string | undefined): string {
	const reason = gpuError === undefined
		? 'this browser found no graphics card'
		: `the graphics card failed (${gpuError})`;

	return `Kokoro runs on the processor because ${reason}, so it stops now and then to get ahead.`;
}

function onKokoroProgress(progress: KokoroProgress): void {
	if (progress.stage === 'download') {
		say(`Downloading the Kokoro voice: ${progress.percent}% (first time only)`);
	} else if (progress.device === 'wasm') {
		say(processorNote(progress.gpuError));
	} else {
		say('');
	}
}

function listen(): void {
	openButton.addEventListener('click', () =>
		fileInput.click());

	fileInput.addEventListener('change', onFileChosen);
	readButton.addEventListener('click', startOrToggle);
	bar.addEventListener('click', onBarClick);
	doc.addEventListener('click', onDocClick);
	langSelect.addEventListener('change', onLanguageChange);
	voiceSelect.addEventListener('change', onVoiceChange);
	volumeSlider.addEventListener('input', onVolume);
	window.addEventListener('keydown', onKeyDown);

	window.addEventListener('dragover', (event) => {
		event.preventDefault();
		document.body.classList.add('dragging');
	});

	window.addEventListener('dragleave', onDragLeave);
	window.addEventListener('drop', onDrop);
	window.addEventListener('paste', onPaste);
	window.addEventListener('pagehide', Reader.stop);
	MediaSession.connect(LOCK_SCREEN_CONTROLS);
	KokoroVoice.listen(onKokoroProgress);
}

const savedVolume = Math.round(Reader.getVolume() * 100);

void ensureIsolation();

volumeSlider.value = String(savedVolume);
listen();
revealHeaderOnScrollUp();
Reader.render();
// The voice menu must be filled before reading starts, or the first line uses no chosen voice.
void loadMenus().then(reopenKeptFile);
