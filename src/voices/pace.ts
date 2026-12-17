/* How fast an engine makes speech, compared with how fast the speech plays.
   The factor is time spent making per time of speech: 3 means a 3 second line takes 9 seconds,
   so reading cannot keep up; 0.5 means it is made twice as fast as it plays. Only the last
   few lines count, so the factor follows the machine when it gets busy or free. */

const WINDOW = 6;

interface Sample {
	ms: number;
	seconds: number;
}

export interface Pace {
	record(ms: number, seconds: number): void;
	// Null until a line has been made.
	factor(): number | null;
}

export function createPace(): Pace {
	const samples: Sample[] = [];

	const pace = {
		record: (ms: number, seconds: number): void => {
			if (seconds <= 0) {
				return;
			}

			samples.push({ ms, seconds });

			if (samples.length > WINDOW) {
				samples.shift();
			}
		},
		factor: (): number | null => {
			const made = samples.reduce((sum, sample) => sum + sample.ms, 0);
			const played = samples.reduce((sum, sample) => sum + sample.seconds * 1000, 0);

			return played > 0
				? made / played
				: null;
		},
	} as const satisfies Pace;

	return pace;
}
