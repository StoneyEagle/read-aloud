import { defineConfig } from 'vite';

// The page is hosted on GitHub Pages under a sub-path, so every address is relative.
export default defineConfig({
	base: './',
	worker: { format: 'es' },
});
