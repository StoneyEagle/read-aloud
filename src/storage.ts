/* Everything the reader remembers lives in this browser's local storage:
   your choices, the open file, and the sentence you are on in each file. */
const FILE = 'read-aloud-file';

export interface KeptFile {
	name: string;
	markdown: string;
}

export interface Place {
	block: number;
	sentence: number;
}

const START = { block: 0, sentence: 0 } as const satisfies Place;

export function get(key: string, fallback: string): string {
	try {
		return localStorage.getItem(key) ?? fallback;
	} catch {
		return fallback;
	}
}

export function set(key: string, value: string): void {
	try {
		localStorage.setItem(key, value);
	} catch {
		/* the choice still holds for this visit */
	}
}

// Returns false when the file is too large to keep.
export function keepFile(name: string, markdown: string): boolean {
	try {
		localStorage.setItem(FILE, JSON.stringify({ name, markdown }));

		return true;
	} catch {
		try {
			localStorage.removeItem(FILE);
		} catch {
			/* nothing kept */
		}

		return false;
	}
}

function isKeptFile(value: Partial<KeptFile> | null): value is KeptFile {
	return value !== null && typeof value.name === 'string' && typeof value.markdown === 'string';
}

export function keptFile(): KeptFile | null {
	try {
		const kept = JSON.parse(get(FILE, 'null')) as Partial<KeptFile> | null;

		return isKeptFile(kept)
			? kept
			: null;
	} catch {
		return null;
	}
}

const placeKey = (fileKey: string): string => `read-aloud-place:${fileKey}`;

export function place(fileKey: string): Place {
	try {
		const raw = get(placeKey(fileKey), 'null');
		const saved = JSON.parse(raw) as number | Partial<Place> | null;

		if (typeof saved === 'number')
			return { block: saved, sentence: 0 }; // saved by the oldest version

		if (saved && Number.isInteger(saved.block))
			return { block: saved.block ?? 0, sentence: saved.sentence ?? 0 };

		return START;
	} catch {
		return START;
	}
}

export function savePlace(fileKey: string, block: number, sentence: number): void {
	if (fileKey) {
		set(placeKey(fileKey), JSON.stringify({ block, sentence }));
	}
}
