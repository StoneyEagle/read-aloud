/* Markdown to HTML, block by block: front matter, headings, paragraphs, nested lists,
   block quotes, fenced and indented code, tables and rules. */
import { escapeHtml, inline } from './markdown-inline.ts';

interface Parsed {
	html: string;
	next: number;
}

interface Taken extends Parsed {
	taken: string[];
}

interface ListItem {
	indent: number;
	marker: string;
	text: string;
}

interface ItemRead extends Parsed {
	body: string[];
}

const LIST_ITEM = /^( *)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const HEADING = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^ {0,3}([-*_])( *\1){2,} *$/;
const TABLE_DIVIDER = /^ *\|? *:?-{2,}:? *(\| *:?-{2,}:? *)*\|? *$/;
const BLANK = /^\s*$/;
const CODE_INDENT = /^( {4}|\t)/;
const QUOTE = /^ {0,3}>/;
const SETEXT = /^ {0,3}(=+|-+) *$/;

const indentOf = (line: string): number => line.length - line.trimStart().length;
const isBlank = (line: string | undefined): boolean => line === undefined || BLANK.test(line);
const codeHtml = (text: string): string => `<pre><code>${escapeHtml(text)}</code></pre>`;

function cells(line: string): string[] {
	const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');

	return trimmed.split(/(?<!\\)\|/).map((cell) => cell.trim());
}

function startsTable(line: string, next: string | undefined): boolean {
	return line.includes('|') && next !== undefined && TABLE_DIVIDER.test(next);
}

function startsBlock(line: string, next: string | undefined): boolean {
	return FENCE.test(line) ||
		HEADING.test(line) ||
		RULE.test(line) ||
		QUOTE.test(line) ||
		LIST_ITEM.test(line) ||
		startsTable(line, next);
}

// The lines from start on that pass the test, and where the next block begins.
function takeLines(lines: string[], start: number, keep: (line: string) => boolean): Taken {
	const taken: string[] = [];
	let index = start;

	for (let line = lines[index]; line !== undefined && keep(line); line = lines[index]) {
		taken.push(line);
		index += 1;
	}

	return {
		html: '',
		next: index,
		taken,
	};
}

function listItem(line: string | undefined): ListItem | null {
	const match = line?.match(LIST_ITEM);

	if (!match)
		return null;

	return {
		indent: match[1]?.length ?? 0,
		marker: match[2] ?? '-',
		text: match[3] ?? '',
	};
}

// A blank line stays in the item only when indented text follows it.
function blankContinues(lines: string[], index: number, contentIndent: number): boolean {
	const next = lines[index + 1];

	return next !== undefined && !isBlank(next) && indentOf(next) >= contentIndent;
}

function endsItem(lines: string[], index: number, first: ListItem, contentIndent: number): boolean {
	const line = lines[index] ?? '';
	const nested = listItem(line);

	if (nested)
		return nested.indent <= first.indent;

	return indentOf(line) < contentIndent && startsBlock(line, lines[index + 1]);
}

function itemLine(line: string, contentIndent: number): string {
	if (isBlank(line))
		return '';

	const cut = Math.min(contentIndent, indentOf(line));

	return line.slice(cut);
}

function readItem(lines: string[], start: number, first: ListItem, item: ListItem): ItemRead {
	const body = [item.text];
	const contentIndent = first.indent + item.marker.length + 1;
	let index = start + 1;

	for (let line = lines[index]; line !== undefined; line = lines[index]) {
		if (isBlank(line) && !blankContinues(lines, index, contentIndent)) break;

		if (!isBlank(line) && endsItem(lines, index, first, contentIndent)) break;

		body.push(itemLine(line, contentIndent));

		index += 1;
	}

	return {
		html: '',
		next: index,
		body,
	};
}

function itemHtml(body: string[]): string {
	const inner = blocks(body);
	const tight = inner.replace(/^<p>([\s\S]*?)<\/p>/, '$1');

	return `<li>${body.includes('')
		? inner
		: tight}</li>`;
}

function parseList(lines: string[], start: number): Parsed {
	const first = listItem(lines[start]);

	if (!first)
		return { html: '', next: start + 1 };

	const ordered = /\d/.test(first.marker);
	const items: string[][] = [];
	let index = start;

	for (let item = listItem(lines[index]); item; item = listItem(lines[index])) {
		if (item.indent !== first.indent || /\d/.test(item.marker) !== ordered) break;

		const read = readItem(lines, index, first, item);

		items.push(read.body);
		index = read.next;
	}

	const tag = ordered
		? 'ol'
		: 'ul';
	const startAt = Number.parseInt(first.marker, 10);
	const attrs = ordered && startAt !== 1
		? ` start="${startAt}"`
		: '';
	const html = items.map(itemHtml).join('');

	return { html: `<${tag}${attrs}>${html}</${tag}>`, next: index };
}

function parseFence(lines: string[], start: number, fence: string) {
	const code = takeLines(lines, start + 1, (line) =>
		!line.trim().startsWith(fence));

	return { html: codeHtml(code.taken.join('\n')), next: code.next + 1 } as const satisfies Parsed;
}

function parseIndentedCode(lines: string[], start: number) {
	const code = takeLines(lines, start, (line) =>
		CODE_INDENT.test(line) || isBlank(line));
	const text = code.taken.map((line) => line.replace(CODE_INDENT, '')).join('\n');

	return { html: codeHtml(text.replace(/\n+$/, '')), next: code.next } as const satisfies Parsed;
}

function parseHeading(match: RegExpMatchArray, start: number) {
	const level = match[1]?.length ?? 1;

	return { html: `<h${level}>${inline(match[2] ?? '')}</h${level}>`, next: start + 1 } as const satisfies Parsed;
}

function parseQuote(lines: string[], start: number) {
	const quote = takeLines(lines, start, (line) =>
		!isBlank(line));
	const inner = quote.taken.map((line) => line.replace(/^ {0,3}> ?/, ''));

	return { html: `<blockquote>${blocks(inner)}</blockquote>`, next: quote.next } as const satisfies Parsed;
}

const cellHtml = (tag: string, cell: string): string => `<${tag}>${inline(cell)}</${tag}>`;

function rowHtml(tag: string, row: string[]): string {
	const items = row.map((cell) => cellHtml(tag, cell));

	return `<tr>${items.join('')}</tr>`;
}

function parseTable(lines: string[], start: number) {
	const head = cells(lines[start] ?? '');
	const body = takeLines(lines, start + 2, (line) =>
		line.includes('|') && !isBlank(line));
	const headHtml = rowHtml('th', head);
	const bodyHtml = body.taken.map((line) => rowHtml('td', cells(line))).join('');

	return {
		html: `<table><thead>${headHtml}</thead><tbody>${bodyHtml}</tbody></table>`,
		next: body.next,
	} as const satisfies Parsed;
}

function headingFromSetext(marks: string, paragraph: string[], next: number) {
	const level = marks.startsWith('=')
		? 1
		: 2;
	const text = inline(paragraph.join(' ').trim());

	return { html: `<h${level}>${text}</h${level}>`, next } as const satisfies Parsed;
}

function parseParagraph(lines: string[], start: number) {
	const paragraph = [lines[start] ?? ''];
	let index = start + 1;

	for (let line = lines[index]; line !== undefined && !isBlank(line); line = lines[index]) {
		const setext = line.match(SETEXT)?.[1];

		if (setext)
			return headingFromSetext(setext, paragraph, index + 1);

		if (startsBlock(line, lines[index + 1])) break;

		paragraph.push(line);
		index += 1;
	}

	const html = inline(paragraph.join('\n').trim());

	return {
		html: html.trim() === ''
			? ''
			: `<p>${html}</p>`,
		next: index,
	} as const satisfies Parsed;
}

function parseBlock(lines: string[], start: number, line: string): Parsed {
	const fence = line.match(FENCE)?.[1];
	const heading = line.match(HEADING);

	if (fence)
		return parseFence(lines, start, fence);

	if (CODE_INDENT.test(line))
		return parseIndentedCode(lines, start);

	if (heading)
		return parseHeading(heading, start);

	if (RULE.test(line))
		return { html: '<hr>', next: start + 1 };

	if (QUOTE.test(line))
		return parseQuote(lines, start);

	if (LIST_ITEM.test(line))
		return parseList(lines, start);

	if (startsTable(line, lines[start + 1]))
		return parseTable(lines, start);

	return parseParagraph(lines, start);
}

function blocks(lines: string[]): string {
	const out: string[] = [];
	let index = 0;

	for (let line = lines[index]; line !== undefined; line = lines[index]) {
		const parsed = isBlank(line)
			? { html: '', next: index + 1 }
			: parseBlock(lines, index, line);

		if (parsed.html !== '') {
			out.push(parsed.html);
		}

		index = parsed.next;
	}

	return out.join('\n');
}

export function renderMarkdown(source: string): string {
	let text = source.replace(/\r\n?/g, '\n').replace(/^﻿/, '');

	text = text.replace(/^---\n[\s\S]*?\n---\n/, '');
	// MDX import and export lines are code, not prose.
	text = text.replace(/^(import|export) .*$/gm, '');

	return blocks(text.split('\n'));
}
