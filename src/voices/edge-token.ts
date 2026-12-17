/* The Sec-MS-GEC v2 token Microsoft wants on the connection: a seeded SHA-256
   plus a CS64 checksum, ported from rany2/edge-tts 7.3.1. The numbers are fixed by the
   service, so they stay exactly as they are; only the names say what they do. */

export const TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const WINDOWS_EPOCH_SECONDS = 11644473600;
const WINDOW_SECONDS = 300;
const TICKS_PER_SECOND = 10000000n;

const INITIAL_HASH = [
	0x6A09E667, 0xBB67AE85, 0x3C6EF372, 0xA54FF53A, 0x510E527F, 0x9B05688C, 0x1F83D9AB, 0x5BE0CD19,
];
const SEED_STATE = [
	0xFD9FBEA2, 0x91243CE7, 0xBE499094, 0xCD2E1E0A, 0x6C006F49, 0x04BD35AB, 0xFEB0A7E4, 0x03EFFBD2,
];
const SEED_SCHEDULE = [
	0xEB24BF9E, 0x1558691F, 0xA0C09EE2, 0x0CFA32BA, 0xA622EE8C, 0xD1DD9491, 0xC0DD25A0,
	0xF9E70AB6, 0xF0C31573, 0x7058CE4E, 0x7188E606, 0x00E5AB33, 0xD258B060, 0x72766564,
];
const ROUND_CONSTANTS = [
	0x428A2F98, 0x71374491, 0xB5C0FBCF, 0xE9B5DBA5, 0x3956C25B, 0x59F111F1, 0x923F82A4, 0xAB1C5ED5,
	0xD807AA98, 0x12835B01, 0x243185BE, 0x550C7DC3, 0x72BE5D74, 0x80DEB1FE, 0x9BDC06A7, 0xC19BF174,
	0xE49B69C1, 0xEFBE4786, 0x0FC19DC6, 0x240CA1CC, 0x2DE92C6F, 0x4A7484AA, 0x5CB0A9DC, 0x76F988DA,
	0x983E5152, 0xA831C66D, 0xB00327C8, 0xBF597FC7, 0xC6E00BF3, 0xD5A79147, 0x06CA6351, 0x14292967,
	0x27B70A85, 0x2E1B2138, 0x4D2C6DFC, 0x53380D13, 0x650A7354, 0x766A0ABB, 0x81C2C92E, 0x92722C85,
	0xA2BFE8A1, 0xA81A664B, 0xC24B8B70, 0xC76C51A3, 0xD192E819, 0xD6990624, 0xF40E3585, 0x106AA070,
	0x19A4C116, 0x1E376C08, 0x2748774C, 0x34B0BCB5, 0x391C0CB3, 0x4ED8AA4A, 0x5B9CCA4F, 0x682E6FF3,
	0x748F82EE, 0x78A5636F, 0x84C87814, 0x8CC70208, 0x90BEFFFA, 0xA4506CEB, 0xBEF9A3F7, 0xC67178F2,
];
const SEEDED_ROUND = 14;
const SEEDED_CONSTANT = 0xC9DC06A7;
const SIGMA0_ADJUST = 0x059C0B80;
const SIGMA1_ADJUST = 0x000B92C0;
const SEEDED_CONSTANTS = ROUND_CONSTANTS.map((constant, index) =>
	index === SEEDED_ROUND
		? SEEDED_CONSTANT
		: constant);

const CS64_TERMS = [
	[0xE82E91B1, 0xB32700D0], [0x44DE24C6, 0x88DFF51D], [0x3BEB65BC, 0x29514038],
	[0xC89C5933, 0xB328CBDF], [0x8D1EC211, 0xD405B4D5], [0x314EF5D5, 0x26E55F3C],
	[0xE92491B1, 0x607801C6], [0xF0A5B9D5, 0x82B2C1FB], [0x06064CF3, 0xFA51A3DA],
	[0xDA79FA60, 0x207CC464], [0xBED20560, 0x3C3C74F3], [0x89F9C9F8, 0xD2D14B61],
	[0x35FA38C6, 0xBB04A2C1], [0xCB49E3C6, 0xC5626167],
] as const satisfies ReadonlyArray<readonly [number, number]>;
const CS64_FACTOR = 0x82893933;
const CS64_FIRST_TERM = 0xF2F90B1A;
const CS64_FIRST_OFFSET = 0x0B1A0000;

type Eight = readonly [number, number, number, number, number, number, number, number];

// One number out of a list; the lists here are always long enough.
const pick = (values: ArrayLike<number>, at: number): number => values[at] ?? 0;
const unsigned = (value: number): number => value >>> 0;
const mul = (left: number, right: number): number => Math.imul(left, right) >>> 0;
const add = (...values: number[]): number => values.reduce((sum, value) => (sum + value) >>> 0, 0);
const rol16 = (value: number): number => unsigned((value << 16) | (value >>> 16));
const rotr = (value: number, bits: number): number =>
	unsigned((value >>> bits) | (value << (32 - bits)));
const spin = (value: number, factor: number): number => mul(rol16(value), factor);
const small0 = (value: number): number =>
	unsigned(rotr(value, 7) ^ rotr(value, 18) ^ (value >>> 3));
const small1 = (value: number): number =>
	unsigned(rotr(value, 17) ^ rotr(value, 19) ^ (value >>> 10));
const big0 = (value: number): number =>
	unsigned(rotr(value, 2) ^ rotr(value, 13) ^ rotr(value, 22));
const big1 = (value: number): number =>
	unsigned(rotr(value, 6) ^ rotr(value, 11) ^ rotr(value, 25));
const choose = (first: number, second: number, third: number): number =>
	unsigned(third ^ (first & (second ^ third)));
const majority = (first: number, second: number, third: number): number =>
	unsigned((first & second) | (third & (first | second)));

function be32(bytes: ArrayLike<number>, at: number): number {
	const top = pick(bytes, at) << 24;
	const upper = pick(bytes, at + 1) << 16;
	const lower = pick(bytes, at + 2) << 8;

	return unsigned(top | upper | lower | pick(bytes, at + 3));
}

function le32(bytes: ArrayLike<number>, at: number): number {
	const bottom = pick(bytes, at);
	const lower = pick(bytes, at + 1) << 8;
	const upper = pick(bytes, at + 2) << 16;

	return unsigned(bottom | lower | upper | (pick(bytes, at + 3) << 24));
}

function eight(values: number[]) {
	return [
		pick(values, 0),
		pick(values, 1),
		pick(values, 2),
		pick(values, 3),
		pick(values, 4),
		pick(values, 5),
		pick(values, 6),
		pick(values, 7),
	] as const satisfies Eight;
}

const addStates = (left: number[], right: number[]): number[] =>
	left.map((value, index) => add(value, pick(right, index)));

function expand(words: number[], first: number): void {
	for (let i = first; i < 64; i += 1) {
		const back2 = small1(pick(words, i - 2));
		const back15 = small0(pick(words, i - 15));

		words[i] = add(back2, pick(words, i - 7), back15, pick(words, i - 16));
	}
}

function rounds(state: number[], words: number[], first: number, constants: number[]): number[] {
	let working = state;

	for (let i = first; i < 64; i += 1) {
		const [aa, bb, cc, dd, ee, ff, gg, hh] = eight(working);
		const constant = pick(constants, i);
		const left = add(hh, big1(ee), choose(ee, ff, gg), constant, pick(words, i));
		const right = add(big0(aa), majority(aa, bb, cc));

		working = [add(left, right), aa, bb, cc, add(dd, left), ee, ff, gg];
	}

	return working;
}

function seededWord(words: number[], i: number): number {
	let value = pick(SEED_SCHEDULE, i - 16);

	if (i - 2 >= 14) {
		const sigma1 = small1(pick(words, i - 2));

		value = add(value, i === 16
			? unsigned(sigma1 ^ SIGMA1_ADJUST)
			: sigma1);
	}

	if (i - 7 >= 14) {
		value = add(value, pick(words, i - 7));
	}

	if (i - 15 >= 14) {
		const sigma0 = small0(pick(words, i - 15));

		value = add(value, i === 29
			? unsigned(sigma0 ^ SIGMA0_ADJUST)
			: sigma0);
	}

	return value;
}

function initialState(first7: Uint8Array): number[] {
	const words = new Array<number>(64).fill(0);

	words[14] = unsigned((pick(first7, 0) << 16) | (pick(first7, 1) << 8) | pick(first7, 2));
	words[15] = be32(first7, 3);

	for (let i = 16; i < 30; i += 1) {
		words[i] = seededWord(words, i);
	}

	const back2 = small1(pick(words, 28));
	const back15 = small0(pick(words, 15));
	const sum = add(back2, pick(words, 23), back15);
	const seeded = add(sum, pick(words, 14), SEEDED_CONSTANT);

	words[30] = unsigned(seeded - pick(ROUND_CONSTANTS, SEEDED_ROUND));
	expand(words, 31);

	return addStates(INITIAL_HASH, rounds(SEED_STATE, words, SEEDED_ROUND, SEEDED_CONSTANTS));
}

function sha256(data: Uint8Array): Uint8Array {
	const length = 57 + data.length;
	const zeros = (((55 - length) % 64) + 64) % 64;
	const padded = new Uint8Array(data.length - 7 + 1 + zeros + 8);
	const bits = length * 8;
	const view = new DataView(padded.buffer);

	padded.set(data.subarray(7));
	padded[data.length - 7] = 0x80;
	view.setUint32(padded.length - 8, Math.floor(bits / 2 ** 32));
	view.setUint32(padded.length - 4, bits >>> 0);

	let state = initialState(data.subarray(0, 7));

	for (let offset = 0; offset < padded.length; offset += 64) {
		const words = new Array<number>(64).fill(0);

		for (let i = 0; i < 16; i += 1) {
			words[i] = be32(padded, offset + i * 4);
		}

		expand(words, 16);
		state = addStates(state, rounds(state, words, 0, ROUND_CONSTANTS));
	}

	const digest = new Uint8Array(32);
	const out = new DataView(digest.buffer);

	state.forEach((value, i) => out.setUint32(i * 4, value));

	return digest;
}

// One term and one offset per word: the checksum folds them in pairs.
function checksumInputs(data: Uint8Array, keyA: number, keyB: number) {
	const factors = [mul(keyA, CS64_FACTOR), mul(keyB, CS64_FACTOR)];
	const terms = CS64_TERMS.map<number>(([coefficient], i) =>
		mul(coefficient, pick(factors, i % 2)));
	const offsets = CS64_TERMS.map<number>(([, offset]) => offset);
	const prefixed = new Uint8Array(data.length + 1);

	prefixed.set(data, 1);

	const wordCount = Math.ceil(prefixed.length / 4);
	const even = wordCount + (wordCount % 2);
	const bytes = new Uint8Array(even * 4);

	bytes.set(prefixed);

	for (let i = 0; i < even; i += 1) {
		const word = le32(bytes, i * 4);
		const isEven = i % 2 === 0;
		const key = isEven
			? keyA
			: keyB;
		const offsetFactor = isEven
			? 0xEF0569FB
			: 0xC31713DB;
		const first = i === 0;
		const extraTerm = first
			? mul(CS64_FIRST_TERM, pick(factors, 0))
			: 0;
		const extraOffset = first
			? CS64_FIRST_OFFSET
			: 0;

		const term = mul(word, key);
		const offset = spin(word, offsetFactor);

		terms.push(add(term, extraTerm));
		offsets.push(add(offset, extraOffset));
	}

	return [terms, offsets] as const satisfies readonly [number[], number[]];
}

function cs64(data: Uint8Array, digest: Uint8Array) {
	const keyA = unsigned(le32(digest, 0) | 1);
	const keyB = unsigned(le32(digest, 4) | 1);
	const [terms, offsets] = checksumInputs(data, keyA, keyB);
	let swapAcc = 0;
	let swapLast = 0;
	let state = 0;
	let acc = 0;

	for (let i = 0; i < terms.length; i += 2) {
		const x = pick(terms, i);
		const y = pick(terms, i + 1);
		const firstSum = add(pick(offsets, i), x);
		const secondSum = add(pick(offsets, i + 1), y);
		const first = spin(firstSum, 0x76F50F34);
		const second = spin(secondSum, 0x1881CE3C);

		swapAcc = add(swapAcc, spin(first, 0xC3EFEA97), first);
		swapLast = add(spin(second, 0x35BD1EC9), second);
		swapAcc = add(swapAcc, swapLast);
		state = add(mul(state, keyA), x);
		state = spin(state, 0xCF98B111);
		state = spin(state, 0x87085B9F);
		state = spin(state, 0x12CEB96D);
		state = spin(state, 0x257E1D83);
		acc = add(acc, state);

		const tail = add(mul(state, keyB), y);
		const folded = spin(tail, 0xA27416F5);
		const mixed = spin(folded, 0xD38396FF);

		state = spin(spin(mixed, 0x7C932B89), 0xBFA49F69);
		acc = add(acc, state);
	}

	const low = unsigned(swapLast ^ state);
	const high = unsigned(swapAcc ^ acc);

	return { low, high };
}

const hex = (bytes: Uint8Array): string => Array.from(bytes, (byte) =>
	byte.toString(16).padStart(2, '0')).join('').toUpperCase();

export function token(nowMs: number = Date.now()): string {
	const seconds = Math.floor(nowMs / 1000) + WINDOWS_EPOCH_SECONDS;
	const windowStart = BigInt(seconds - (seconds % WINDOW_SECONDS));
	const ticks = (windowStart * TICKS_PER_SECOND).toString();
	const data = new TextEncoder().encode(`${ticks}${TRUSTED_CLIENT_TOKEN}`);
	const digest = sha256(data);
	const checksum = cs64(data, digest);
	const head = new Uint8Array(8);
	const view = new DataView(head.buffer);

	view.setUint32(0, checksum.low, true);
	view.setUint32(4, checksum.high, true);

	return `${hex(head)}-${hex(digest)}`;
}
