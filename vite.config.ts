import { defineConfig } from 'vite';

// Cross-origin isolation lets the Kokoro voice use several threads. The dev and preview
// servers send the headers; on GitHub Pages public/coi-sw.js adds them.
const isolation = {
	'Cross-Origin-Opener-Policy': 'same-origin',
	'Cross-Origin-Embedder-Policy': 'credentialless',
};

// The page is hosted on GitHub Pages under a sub-path, so every address is relative.
export default defineConfig({
	base: './',
	worker: { format: 'es' },
	server: { headers: isolation },
	preview: { headers: isolation },
});
