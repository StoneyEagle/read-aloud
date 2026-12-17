/* The reading state machine: which sentence is read, with which voice, and what comes next.
   Ported from the docs site reader. The place is saved on every line, so a crash or a
   reload continues at the same sentence. */
import {
	bar,
	currentLang,
	currentVoiceKey,
	doc,
	rateLabel,
	readButton,
	say,
	toggleButton,
} from '../dom.ts';
import * as Storage from '../storage.ts';
import { blocksOf, isSection, speechesOf } from '../text/reading-text.ts';
import { NO_VOICE, refreshMenus } from '../voice-menu.ts';
import * as Catalog from '../voices/catalog.ts';
import type { ClipEngine } from '../voices/types.ts';
import * as AudioFocus from './audio-focus.ts';
import * as Clips from './clips.ts';
import * as MediaSession from './media-session.ts';
import * as Prebuffer from './prebuffer.ts';

type State = 'idle' | 'playing' | 'paused';
type Unit = 'paragraph' | 'section';

const RATES = [0.75, 1, 1.25, 1.5, 1.75, 2];
// Keep this many lines fetched ahead, and wait for a few before the first one plays.
const BUFFER_AHEAD = 10;
const START_BUFFER = 3;
// A slow voice keeps more lines in the queue, so it works on the next ones while paused too.
const PACED_AHEAD = 16;
const START_BUFFER_MAX_WAIT_MS = 8000;
const FAILURES_BEFORE_FALLBACK = 3;
const TOP_MARGIN = 96;
const BAR_MARGIN = 112;

const ICON_PLAY = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 4.5v11l8.5-5.5z" ' +
	'fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>';
const ICON_PAUSE = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 5v10M13 5v10" ' +
	'fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
const ICON_SPIN = '<svg viewBox="0 0 20 20" aria-hidden="true" class="spin">' +
	'<circle cx="10" cy="10" r="7" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.25"/>' +
	'<path d="M10 3a7 7 0 0 1 7 7" fill="none" stroke="currentColor" stroke-width="1.5" ' +
	'stroke-linecap="round"/></svg>';

function initialRate(): number {
	const saved = Number(Storage.get('read-aloud-rate', '1'));

	return RATES.find((candidate) => candidate === saved) ?? 1;
}

function initialVolume(): number {
	const saved = Number(Storage.get('read-aloud-volume', '100'));

	return Number.isFinite(saved)
		? Math.max(0, Math.min(saved, 100)) / 100
		: 1;
}

let state: State = 'idle';
let blocks: Element[] = [];
let sentences: string[] = [];
let blockIndex = 0;
let sentenceIndex = 0;
let runId = 0;
let loading = false; // waiting for a clip
// One audio element for every clip: a phone with the screen off lets it play line after line.
const clipAudio = new Audio();
let player: HTMLAudioElement | null = null; // clipAudio while a clip is playing
let failures = 0; // lines in a row an engine could not deliver
let rate = initialRate();
let volume = initialVolume();
let fileKey = '';

export const getState = (): State => state;

export const getVolume = (): number => volume;

export const collect = (): Element[] => blocksOf(doc);

export const currentPlace = (): Storage.Place => Storage.place(fileKey);

const speechesFor = (block: Element): string[] => speechesOf(block, currentLang());

export function mark(element: Element | undefined): void {
	for (const node of doc.querySelectorAll('[data-reading]')) {
		node.removeAttribute('data-reading');
	}

	if (!element) {
		return;
	}

	element.setAttribute('data-reading', '');
	const rect = element.getBoundingClientRect();

	if (rect.top < 80 || rect.bottom > window.innerHeight - BAR_MARGIN) {
		const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		const offset = Math.max(TOP_MARGIN, (window.innerHeight - rect.height) / 2);

		window.scrollTo({
			top: window.scrollY + rect.top - offset,
			behavior: reduced
				? 'auto'
				: 'smooth',
		});
	}
}

function savePlace(block = blockIndex, sentence = sentenceIndex): void {
	Storage.savePlace(fileKey, block, sentence);
}

function playLabel(): string {
	if (state === 'playing') {
		return loading
			? 'Loading the voice. Select to pause'
			: 'Pause';
	}

	return 'Play';
}

function playIcon(): string {
	if (state !== 'playing') {
		return ICON_PLAY;
	}

	return loading
		? ICON_SPIN
		: ICON_PAUSE;
}

function readButtonText(): string {
	if (state === 'idle') {
		return 'Read';
	}

	return state === 'playing'
		? 'Pause'
		: 'Resume';
}

export function render(): void {
	bar.hidden = state === 'idle';
	toggleButton.innerHTML = playIcon();
	toggleButton.setAttribute('aria-label', playLabel());
	toggleButton.title = playLabel();
	rateLabel.textContent = `${rate}×`;
	bar.querySelector('[data-act="rate"]')?.setAttribute('aria-label', `Speed ${rate}×`);
	readButton.textContent = readButtonText();
	showOnLockScreen();
}

function showOnLockScreen(): void {
	MediaSession.show({
		state,
		line: sentences[sentenceIndex] ?? '',
		place: `Paragraph ${blockIndex + 1} of ${blocks.length}`,
		file: document.title,
	});
}

// While a line loads, the same audio element loops silence: the phone keeps the session and its
// lock-screen controls, and there is never a second sound stream next to the voice.
function fillGap(): void {
	if (state !== 'playing' || player) {
		return;
	}

	clipAudio.loop = true;
	clipAudio.src = AudioFocus.silentUrl();
	clipAudio.play().catch(() => undefined);
}

function setLoading(value: boolean): void {
	loading = value;

	if (value) {
		fillGap();
	}

	render();
}

function silence(): void {
	clipAudio.onended = null;
	clipAudio.onerror = null;
	clipAudio.pause();
	player = null;
}

function finished(id: number): void {
	if (id !== runId) {
		return;
	}

	if (sentenceIndex + 1 < sentences.length) {
		sentenceIndex += 1;
	} else {
		blockIndex += 1;
		sentenceIndex = 0;
		sentences = [];
	}

	speak();
}

// After a reload the browser may hold back sound until you press a key or click once.
function waitForGesture(id: number): void {
	if (id !== runId) {
		return;
	}

	state = 'paused';
	render();
	say('Press Space, or select Resume, to continue reading.');
}

// No voice is left that can read: pause at this line, so Resume tries again from here.
function pauseWithoutVoice(id: number, from: string): void {
	if (id !== runId) {
		return;
	}

	state = 'paused';
	loading = false;
	render();
	say(`The ${from} voice is not answering. Check the internet connection, then select Resume.`, true);
}

// An engine stopped answering: the next engine reads, and the menu shows it.
function fallBackFrom(engine: ClipEngine, id: number): void {
	const lang = currentLang();
	const next = Catalog.fallbackKey(lang, engine.name);
	const from = Catalog.engineLabel(engine.name);

	failures = 0;

	if (next === '') {
		pauseWithoutVoice(id, from);

		return;
	}

	Catalog.markFailed(engine.name);
	Catalog.remember(lang, next);
	Clips.reset();
	refreshMenus();
	const to = Catalog.engineLabel(Catalog.engineOf(next));

	say(
		`The ${from} voice is not answering, so the ${to} voice reads now. ` +
		`Reload the page to try the ${from} voice again.`,
		true,
	);

	speak(true);
}

// A line could not be made or played: try it again, and after a few misses use another voice.
function lineFailed(engine: ClipEngine, id: number): void {
	if (id !== runId) {
		return;
	}

	failures += 1;

	if (failures >= FAILURES_BEFORE_FALLBACK) {
		fallBackFrom(engine, id);
	} else {
		speak(true);
	}
}

function playClip(url: string, engine: ClipEngine, id: number): void {
	const audio = clipAudio;
	let gaveUp = false;

	audio.loop = false;
	audio.src = url;

	const fallback = (): void => {
		if (id !== runId || gaveUp) {
			return;
		}

		gaveUp = true;

		if (player === audio) {
			player = null;
		}

		lineFailed(engine, id);
	};

	audio.playbackRate = rate;
	audio.volume = volume;
	audio.preservesPitch = true;
	audio.onended = () => finished(id);
	audio.onerror = fallback;
	player = audio;

	audio.play().catch((error: Error) => {
		// A pause before the sound started cancels play(): that is no failure.
		if (error.name === 'AbortError') {
			return;
		}

		if (error.name === 'NotAllowedError') {
			waitForGesture(id);
		} else {
			fallback();
		}
	});
}

// The lines after the current one, across blocks, so their clips load while this one plays.
function upcomingTexts(limit: number): string[] {
	const texts = sentences.slice(sentenceIndex + 1, sentenceIndex + 1 + limit);

	for (let index = blockIndex + 1; index < blocks.length; index += 1) {
		if (texts.length >= limit) {
			break;
		}

		const block = blocks[index];
		const room = limit - texts.length;

		if (block) {
			texts.push(...speechesFor(block).slice(0, room));
		}
	}

	return texts;
}

function afterClip(url: string | null, engine: ClipEngine, id: number): void {
	if (url) {
		failures = 0;
		playClip(url, engine, id);
	} else {
		lineFailed(engine, id);
	}
}

async function speakWithClips(
	engine: ClipEngine,
	voiceId: string,
	text: string,
	id: number,
	fillBuffer: boolean,
): Promise<void> {
	const { pace } = engine;
	const stalled = Clips.readyClip(engine, voiceId, text) === null;

	Clips.dropQueued();
	const current = Clips.clip(engine, text, voiceId, true);
	const limit = pace
		? PACED_AHEAD
		: BUFFER_AHEAD;
	const ahead = upcomingTexts(limit).map((upcoming) => Clips.clip(engine, upcoming, voiceId));

	setLoading(true);

	if (pace) {
		// A slow voice is buffered by seconds of speech, on a cold start and whenever it ran dry.
		if (fillBuffer || stalled) {
			const isCurrent = (): boolean => id === runId;

			await Prebuffer.fill([current, ...ahead], pace, rate, isCurrent);
		}
	} else if (fillBuffer) {
		// From a cold start, wait for a few lines so the next ones are ready when this one ends.
		await Clips.whenBuffered([current, ...ahead], START_BUFFER, START_BUFFER_MAX_WAIT_MS);
	}

	const url = await current;

	if (id !== runId) {
		return;
	}

	setLoading(false);
	afterClip(url, engine, id);
}

// `fillBuffer` is true after a start or a jump, when no clips are loaded yet.
function speak(fillBuffer = false): void {
	runId += 1;
	const id = runId;
	const block = blocks[blockIndex];

	silence();

	if (!block) {
		stop();
		say('Finished reading.');
		savePlace(0, 0);

		return;
	}

	if (sentences.length === 0) {
		sentences = speechesFor(block);
	}

	sentenceIndex = Math.max(0, Math.min(sentenceIndex, sentences.length - 1));
	mark(block);
	savePlace();
	showOnLockScreen();
	const text = sentences[sentenceIndex] ?? '';
	const key = currentVoiceKey();

	void speakWithClips(Catalog.clipEngineOf(key), Catalog.voiceIdOf(key), text, id, fillBuffer);
}

export function start(place: Storage.Place): void {
	if (currentVoiceKey() === '') {
		say(NO_VOICE, true);

		return;
	}

	blocks = collect();
	const first = blocks[Math.max(0, Math.min(place.block, blocks.length - 1))];

	if (!first) {
		say('There is no text to read in this file.', true);

		return;
	}

	blockIndex = blocks.indexOf(first);
	sentences = speechesFor(first);
	sentenceIndex = place.sentence;
	state = 'playing';
	say('');
	render();
	speak(true);
	window.setTimeout(() => toggleButton.focus({ preventScroll: true }), 50);
}

function isOnScreen(element: Element): boolean {
	const rect = element.getBoundingClientRect();

	return rect.bottom > 0 && rect.top < window.innerHeight;
}

// Read: continue at the saved sentence, or start at the first paragraph on screen.
export function startWhereLooking(): void {
	const all = collect();
	const saved = currentPlace();
	const savedBlock = all[saved.block];
	const moved = saved.block > 0 || saved.sentence > 0;

	if (savedBlock && isOnScreen(savedBlock) && moved) {
		start(saved);
		say(`Continuing where you stopped, at paragraph ${saved.block + 1} of ${all.length}.`);

		return;
	}

	const first = all.findIndex((block) => block.getBoundingClientRect().bottom > TOP_MARGIN);

	start({ block: Math.max(first, 0), sentence: 0 });
}

function pause(): void {
	state = 'paused';
	loading = false;

	if (player) {
		player.pause(); // a clip pauses mid-sentence and goes on from there
	} else {
		runId += 1;
		silence();
	}
}

function resume(): void {
	state = 'playing';

	if (player && player.currentTime > 0 && !player.ended) {
		player.playbackRate = rate;

		player.play().catch((error: Error) => {
			// A quick pause again cancels play(); only a real failure starts the line anew.
			if (error.name !== 'AbortError' && state === 'playing') {
				speak(true);
			}
		});
	} else {
		speak(true);
	}
}

export function toggle(): void {
	if (state === 'playing') {
		pause();
	} else if (state === 'paused') {
		resume();
	}

	render();
}

export function stop(): void {
	runId += 1;
	silence();
	// Empty, so the phone drops the last line from its notification.
	clipAudio.removeAttribute('src');
	clipAudio.load();
	Clips.dropQueued();
	mark(undefined);
	blocks = [];
	sentences = [];
	state = 'idle';
	loading = false;
	render();
}

function jumpTo(index: number): void {
	const target = blocks[Math.max(0, Math.min(index, blocks.length - 1))];

	if (!target) {
		return;
	}

	blockIndex = blocks.indexOf(target);
	sentenceIndex = 0;
	sentences = speechesFor(target);

	if (state === 'playing') {
		speak(true);

		return;
	}

	runId += 1;
	silence();
	mark(target);
	savePlace();
}

function isSectionAt(index: number): boolean {
	const block = blocks[index];

	return block !== undefined && isSection(block);
}

export function step(delta: number, unit: Unit): void {
	if (unit === 'paragraph') {
		jumpTo(blockIndex + delta);

		return;
	}

	let index = blockIndex + delta;

	while (index > 0 && index < blocks.length && !isSectionAt(index)) {
		index += delta;
	}

	jumpTo(index);
}

// Select any paragraph to read from there.
export function readFrom(index: number): void {
	if (state === 'idle') {
		start({ block: index, sentence: 0 });

		return;
	}

	blocks = collect();

	if (state === 'paused') {
		state = 'playing';
	}

	render();
	jumpTo(index);
}

export function cycleRate(): void {
	rate = RATES[(RATES.indexOf(rate) + 1) % RATES.length] ?? 1;
	Storage.set('read-aloud-rate', String(rate));
	render();

	// A clip changes speed as it plays.
	if (player) {
		player.playbackRate = rate;
	}
}

// A clip changes volume as it plays.
export function setVolume(percent: number): void {
	volume = percent / 100;
	Storage.set('read-aloud-volume', String(percent));

	if (player) {
		player.volume = volume;
	}
}

// The voice or the language changed: lines made with the old one are no use.
export function voiceChanged(): void {
	Clips.reset();

	if (state === 'playing') {
		speak(true);
	}
}

// A new document: stop, forget the clips, and keep its place under its own key.
export function loadDocument(key: string): void {
	stop();
	Clips.reset();
	fileKey = key;
}
