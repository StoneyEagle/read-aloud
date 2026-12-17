import { lookup } from '@nomercy-entertainment/strict-typescript/array';

/* Technical words, said the way a developer says them. English only; the page
   shows the text as written, only the voice hears these. Add a word when you
   hear one come out wrong: the written form on the left, the spoken form on the right. */
const SPOKEN = {
	JSON: 'Jason',
	YAML: 'yammel',
	TOML: 'tommel',
	OAuth: 'oh auth',
	OAuth2: 'oh auth 2',
	nginx: 'engine X',
	kubectl: 'cube control',
	k8s: 'kubernetes',
	sudo: 'sue doo',
	npm: 'N P M',
	npx: 'N P X',
	pnpm: 'P N P M',
	SQLite: 'S Q lite',
	PostgreSQL: 'post gress',
	Postgres: 'post gress',
	MySQL: 'my S Q L',
	GitHub: 'git hub',
	GitLab: 'git lab',
	WebSocket: 'web socket',
	WebSockets: 'web sockets',
	WebGPU: 'web G P U',
	WebRTC: 'web R T C',
	JavaScript: 'java script',
	TypeScript: 'type script',
	PowerShell: 'power shell',
	localhost: 'local host',
	README: 'read me',
	TODO: 'to do',
	regex: 'rej ex',
	async: 'a sink',
	stdin: 'standard in',
	stdout: 'standard out',
	stderr: 'standard error',
	Vue: 'view',
	Vite: 'veet',
	Vitest: 'vee test',
	GUID: 'goo id',
	UUID: 'you you I D',
	URL: 'U R L',
	URLs: 'U R Ls',
	SaaS: 'sass',
	EventSub: 'event sub',
	OBS: 'O B S',
	'e.g.': 'for example',
	'i.e.': 'that is',
	'etc.': 'etcetera.',
	'vs.': 'versus',
	'.NET': 'dot net',
	'C#': 'C sharp',
	'F#': 'F sharp',
	'C++': 'C plus plus',
	'->': ' to ',
	'=>': ' to ',
	'&&': ' and ',
	'||': ' or ',
	'!=': ' not equal ',
	'==': ' equals ',
} as const satisfies Readonly<Record<string, string>>;

// Short capitals that are said as a word, not letter by letter.
const SAID_AS_WORD: ReadonlySet<string> = new Set([
	'OK', 'NASA', 'RAM', 'ROM', 'GIF', 'JPEG', 'PNG', 'SCSS', 'CORS', 'CRUD', 'REST', 'SOLID', 'DRY', 'YAGNI', 'MIT',
]);

const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Longest first, so "OAuth2" wins over "OAuth". A word edge only where the term starts or ends with a letter or digit.
const PATTERN = new RegExp(
	Object.keys(SPOKEN)
		.sort((left, right) => right.length - left.length)
		.map((term) => {
			const start = /^\w/.test(term)
				? '(?<![\\w.])'
				: '';
			const end = /\w$/.test(term)
				? '(?![\\w])'
				: '';

			return `${start}${escapeRegex(term)}${end}`;
		})
		.join('|'),
	'g',
);

export function pronounce(text: string): string {
	return text
		.replace(PATTERN, (term) =>
			lookup(SPOKEN, term) ?? term)
		.replace(/etcetera\.(?=\s+\S)/g, 'etcetera') // "etc." mid-sentence is no full stop
		.replace(/([a-z])(?=[A-Z])/g, '$1 ') // camelCase: "readAloudPlace" -> "read Aloud Place"
		.replace(/([A-Za-z])_(?=[A-Za-z])/g, '$1 ') // snake_case
		.replace(/([A-Za-z0-9])\.([A-Za-z]{2,})\b/g, '$1 dot $2') // read-aloud.html, nomnomz.bot
		.replace(/([A-Za-z0-9])\/(?=[A-Za-z0-9])/g, '$1 slash ') // src/lib
		.replace(/\b([A-Z]{2,5})(s?)\b/g, (word: string, letters: string, plural: string) => // API -> "A P I", APIs -> "A P Is"
			SAID_AS_WORD.has(letters)
				? word
				: `${letters.split('').join(' ')}${plural}`)
		.replace(/ {2,}/g, ' ')
		.trim();
}
