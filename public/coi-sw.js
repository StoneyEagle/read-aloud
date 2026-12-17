/* Cross-origin isolation for a host that cannot send headers (GitHub Pages).
   This service worker adds Cross-Origin-Opener-Policy and Cross-Origin-Embedder-Policy
   to every answer for this site. With both set, the page is cross-origin isolated, and the
   Kokoro voice can use several processor threads. "credentialless" keeps every other site
   (Microsoft voices, the model downloads) working without their help. */

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

function isolated(response) {
	if (response.status === 0) {
		return response;
	}

	const headers = new Headers(response.headers);

	headers.set('Cross-Origin-Opener-Policy', 'same-origin');
	headers.set('Cross-Origin-Embedder-Policy', 'credentialless');

	return new Response(response.body, {
		status: response.status,
		statusText: response.statusText,
		headers,
	});
}

self.addEventListener('fetch', (event) => {
	const { request } = event;

	// Other sites are left alone, and so is a cache-only request that cannot be answered here.
	if (new URL(request.url).origin !== self.location.origin) {
		return;
	}

	if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') {
		return;
	}

	event.respondWith(fetch(request).then(isolated));
});
