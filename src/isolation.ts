/* Makes the page cross-origin isolated, so the Kokoro voice can use several threads.
   GitHub Pages cannot send the two headers, so a service worker (public/coi-sw.js) adds them.
   The first visit registers it and reloads once; later visits are isolated from the start. */

const RELOADED_KEY = 'read-aloud-isolation-reload';

export async function ensureIsolation(): Promise<void> {
	if (window.crossOriginIsolated || !window.isSecureContext || !('serviceWorker' in navigator)) {
		return;
	}

	// One reload at most: if the headers still do not apply, go on without threads.
	if (sessionStorage.getItem(RELOADED_KEY) !== null) {
		return;
	}

	try {
		const registration = await navigator.serviceWorker.register(new URL('coi-sw.js', document.baseURI));

		await navigator.serviceWorker.ready;

		if (registration.active) {
			sessionStorage.setItem(RELOADED_KEY, '1');
			window.location.reload();
		}
	} catch {
		// No service worker here (a private window, a blocked setting): the voice runs on one thread.
	}
}
