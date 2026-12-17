/* On a phone the header is large, so it tucks away while you scroll down and comes back as soon
   as you scroll up: the menus are always one small scroll away. The CSS applies it only to the
   phone layout; on a wider screen the header stays in view anyway. */
import { header } from './dom.ts';

const MIN_MOVE = 8; // ignore the small jitter of a finger at rest

let lastY = window.scrollY;

function onScroll(): void {
	const y = window.scrollY;
	const moved = y - lastY;

	if (Math.abs(moved) < MIN_MOVE) {
		return;
	}

	lastY = y;
	// Near the top, or while the keyboard is in it, it always shows. A tap leaves focus on a menu,
	// so only keyboard focus (focus-visible) counts, or it would never tuck after a menu was used.
	const nearTop = y < header.offsetHeight;
	const inUse = header.querySelector(':focus-visible') !== null;

	header.classList.toggle('tucked', moved > 0 && !nearTop && !inUse);
}

export function revealHeaderOnScrollUp(): void {
	window.addEventListener('scroll', onScroll, { passive: true });

	header.addEventListener('focusin', () =>
		header.classList.remove('tucked'));
}
