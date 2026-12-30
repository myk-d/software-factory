// How long an item stood on each step, and who it was waiting for.
// Written next to the notes (<notes>/timeline/<note>.json) whenever the CLI changes a note or the dashboard sees it changed.
import fs from 'node:fs';
import path from 'node:path';

const SILENCE = 30 * 6e4; // same limit after which the board calls an item paused

// agent — being worked on; you — an answer, a look or a commit is needed; others — a blocker or a PR waiting for its merge; null — finished
export function waitingOn(n) {
	if (n.status === 'done') return null;
	if (n.status === 'review') return n.pr || n.links?.length ? 'others' : 'you';
	if (n.status === 'blocked') return 'others';
	if (n.status === 'waiting' || n.waiting) return 'you';
	return n.step >= 7 && !n.lock ? 'you' : 'agent';
}

const fileOf = (dir, stem) => path.join(dir, 'timeline', `${stem}.json`);
export function readTimeline(dir, stem) {
	try {
		const s = JSON.parse(fs.readFileSync(fileOf(dir, stem), 'utf8')).segments;
		return Array.isArray(s) ? s : [];
	} catch {
		return [];
	}
}

export function observe(dir, stem, n, now = Date.now()) {
	const segs = readTimeline(dir, stem);
	const who = waitingOn(n);
	const step = n.step || 0;
	const updated = Math.min(n.updated ?? now, now);
	const last = segs.at(-1);
	if (!last || last.end) {
		if (!who) return segs;
		const from = Math.max(updated, last?.end ?? 0);
		segs.push({ step, who, from, seen: from, silent: 0 });
	} else {
		const changed = last.who !== who || last.step !== step;
		// The note's own time says when it changed; not touched since we last looked → it changed just now.
		const t = updated > last.seen ? updated : changed ? Math.max(now, last.seen) : last.seen;
		if (!changed && t === last.seen) return segs;
		if (last.who === 'agent') last.silent += Math.max(0, t - last.seen - SILENCE);
		last.seen = t;
		if (changed) {
			last.end = t;
			if (who) segs.push({ step, who, from: t, seen: t, silent: 0 });
		}
	}
	const file = fileOf(dir, stem);
	fs.mkdirSync(path.dirname(file), { recursive: true });
	const tmp = `${file}.${process.pid}.tmp`;
	fs.writeFileSync(tmp, JSON.stringify({ segments: segs }) + '\n');
	fs.renameSync(tmp, file);
	return segs;
}

// → { total: { agent, you, others, silent }, steps: { <n>: { … } } } in ms
export function durations(segs, now = Date.now()) {
	const zero = () => ({ agent: 0, you: 0, others: 0, silent: 0 });
	const out = { total: zero(), steps: {} };
	for (const s of segs) {
		const all = Math.max(0, (s.end ?? now) - s.from);
		const silent = s.who === 'agent' ? Math.min(all, s.silent + (s.end ? 0 : Math.max(0, now - s.seen - SILENCE))) : 0;
		for (const acc of [out.total, (out.steps[s.step] ??= zero())]) {
			acc[s.who] += all - silent;
			acc.silent += silent;
		}
	}
	return out;
}
