/* What gets read, and in which pieces. Ported from the docs site reader:
   the same blocks, sentence split, table rules and chunk sizes. */
import { pronounce } from './pronounce.ts';

// Some voices stop on a long utterance and never fire its end event,
// so a long sentence is cut at a comma, or at a space.
const MAX_UTTERANCE = 160;
const MAX_ROW = 320;
const BLOCKS = 'h1, h2, h3, h4, h5, h6, p, li, dt, dd, tr, figcaption';
const INNER = 'p, h1, h2, h3, h4, h5, h6, dt, dd, figcaption';
const SKIP = 'pre, [aria-hidden="true"], .sr-only';
const STRIP = 'pre, ul, ol, table, svg, button, kbd, img, .sr-only, [aria-hidden="true"]';
const WORDS_OF_REAL_TEXT = 3;

function cutPoint(text: string, max: number): number {
	const window = text.slice(0, max + 1);
	const comma = Math.max(window.lastIndexOf(', '), window.lastIndexOf('; '), window.lastIndexOf(': '));

	if (comma > 0)
		return comma + 1;

	const space = window.lastIndexOf(' ');

	return space > 0
		? space
		: max;
}

function chunkSentence(sentence: string, max: number = MAX_UTTERANCE): string[] {
	const chunks: string[] = [];
	let rest = sentence.trim();

	while (rest.length > max) {
		const at = cutPoint(rest, max);

		chunks.push(rest.slice(0, at).trim());
		rest = rest.slice(at).trim();
	}

	if (rest) {
		chunks.push(rest);
	}

	return chunks;
}

// "such as !uptime" must not split into "such as !" and "uptime".
function joinCommandBangs(parts: string[]): string[] {
	const joined: string[] = [];

	for (const part of parts) {
		const last = joined.at(-1);

		if (last !== undefined && /\s!$/.test(last)) {
			joined[joined.length - 1] = `${last}${part}`;
		} else {
			joined.push(part);
		}
	}

	return joined;
}

// A table of one or two words per cell is reference data and is not read.
function tableIsRead(cellTexts: string[]): boolean {
	return cellTexts.some((text) => text.trim().split(/\s+/).filter(Boolean).length >= WORDS_OF_REAL_TEXT);
}

const endsInStop = (text: string): boolean => /[.!?…]$/.test(text);

// A row is one speech: "First cell: the other cells."
function rowText(cellTexts: string[]): string {
	const [first, ...rest] = cellTexts.map((text) => text.trim()).filter(Boolean);

	if (first === undefined)
		return '';

	if (rest.length === 0)
		return first;

	const spoken = rest.reduce((text, cell) => `${text}${endsInStop(text)
		? ' '
		: '. '}${cell}`);

	return `${first}${endsInStop(first)
		? ' '
		: ': '}${spoken}`;
}

export function textOf(element: Element): string {
	if (element.tagName === 'TR')
		return rowText([...element.children].map((cell) => textOf(cell)));

	const copy = element.cloneNode(true) as Element;

	copy.querySelectorAll(STRIP).forEach((node) => node.remove());
	copy.querySelectorAll('br').forEach((node) => node.replaceWith(' '));

	return (copy.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function isSkippedInTable(element: Element): boolean {
	const row = element.closest('tr');
	const table = row?.closest('table');

	if (!row || !table)
		return false;

	const texts = [...table.querySelectorAll('th, td')].map((cell) => cell.textContent ?? '');

	if (!tableIsRead(texts))
		return true;

	return element === row && row.querySelector('td') === null;
}

// The readable blocks of a rendered document, in reading order.
export function blocksOf(root: ParentNode): Element[] {
	return [...root.querySelectorAll(BLOCKS)].filter((element) => !element.closest(SKIP) &&
		!isSkippedInTable(element) &&
		!element.querySelector(INNER) &&
		textOf(element) !== '');
}

function sentences(text: string, lang: string): string[] {
	const parts = 'Segmenter' in Intl
		? [...new Intl.Segmenter(lang, { granularity: 'sentence' }).segment(text)].map((part) => part.segment.trim()).filter(Boolean)
		: (text.match(/[^.!?]+[.!?]*/g) ?? [text]).map((part) => part.trim());

	return joinCommandBangs(parts).flatMap((sentence) => chunkSentence(sentence));
}

// The lines a voice says for one block. English gets the technical words spelled for the ear.
export function speechesOf(block: Element, lang: string): string[] {
	const text = textOf(block);
	const speeches = block.tagName === 'TR'
		? chunkSentence(text, MAX_ROW)
		: sentences(text, lang);

	return lang === 'en'
		? speeches.map(pronounce)
		: speeches;
}

export const isSection = (element: Element): boolean => /^H[12]$/.test(element.tagName);
