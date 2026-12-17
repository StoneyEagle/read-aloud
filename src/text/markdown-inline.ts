/* Markdown inside one block (links, images, emphasis, code spans) to HTML.
   Raw HTML in the text is dropped (its text stays), never run. */

export function escapeHtml(text: string): string {
	return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function safeUrl(url: string): string {
	const trimmed = url.trim();

	return /^(javascript|data|vbscript):/i.test(trimmed)
		? '#'
		: trimmed;
}

// A link address may hold balanced brackets, like a Wikipedia link.
const URL_PART = '((?:[^()\\s]|\\([^()\\s]*\\))+)(?:\\s+&quot;[^&]*&quot;)?';
const IMAGE = new RegExp(`!\\[([^\\]]*)\\]\\(${URL_PART}\\)`, 'g');
const LINK = new RegExp(`\\[([^\\]]+)\\]\\(${URL_PART}\\)`, 'g');

export function inline(source: string): string {
	const codes: string[] = [];

	const stash = (whole: string, ticks: string, code: string): string => {
		const safe = escapeHtml(code.trim());

		codes.push(`<code>${safe}</code>`);

		return `\u0000${codes.length - 1}\u0000`;
	};

	let text = source.replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, stash);

	// Autolinks first, then raw HTML tags go: their text stays, the tags are neither shown nor read.
	text = text.replace(/<(https?:\/\/[^\s<>]+)>/g, '\u0001$1\u0002');
	text = text.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '').replace(/<\/?[a-zA-Z][^<>]*>/g, '');
	text = escapeHtml(text);

	text = text.replace(/\\([\\`*_{}[\]()#+\-.!|~>])/g, (whole: string, char: string) =>
		`&#${char.charCodeAt(0)};`);

	text = text.replace(IMAGE, (whole: string, alt: string, url: string) =>
		`<img alt="${alt}" src="${safeUrl(url)}" aria-hidden="true">`);

	text = text.replace(LINK, (whole: string, label: string, url: string) =>
		`<a href="${safeUrl(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`);

	text = text.replace(/\u0001([^\u0002]+)\u0002/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>');
	text = text.replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, '<strong>$2</strong>');
	text = text.replace(/(^|[^*\w])\*(?=\S)([^*]*?\S)\*(?!\*)/g, '$1<em>$2</em>');
	text = text.replace(/(^|[^_\w])_(?=\S)([^_]*?\S)_(?![_\w])/g, '$1<em>$2</em>');
	text = text.replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<del>$1</del>');
	text = text.replace(/ {2,}\n|\\\n/g, '<br>');

	return text.replace(/\u0000(\d+)\u0000/g, (whole: string, index: string) =>
		codes[Number(index)] ?? '');
}
