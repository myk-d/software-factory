// swf dashboard — a local board of software-factory task notes across projects, plus Claude Code token usage.
// No dependencies. Binds to 127.0.0.1 only; reads local files; writes only to progress notes and their timeline.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { observe, durations } from './timeline.mjs';
import { execFile, execFileSync, spawn } from 'node:child_process';

export const STATE_DIR = process.env.SWF_STATE_DIR || path.join(os.homedir(), '.swf');
const REGISTRY = path.join(STATE_DIR, 'projects.json');
const TRANSCRIPTS = process.env.CLAUDE_PROJECTS_DIR || path.join(os.homedir(), '.claude', 'projects');
const STALE_LOCK_MIN = 30;
const VERSION = (() => { try { return JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8')).version; } catch { return '?'; } })();
const DONE_DAYS = 14;
const USAGE_DAYS = 7;

// ---------- registry (filled by `swf update`) ----------
export function readRegistry() {
	try {
		return JSON.parse(fs.readFileSync(REGISTRY, 'utf8'));
	} catch {
		return { projects: {} };
	}
}

export function registerProject(entry) {
	const reg = readRegistry();
	reg.projects[entry.root] = { ...entry, registered: new Date().toISOString() };
	fs.mkdirSync(STATE_DIR, { recursive: true });
	fs.writeFileSync(REGISTRY, JSON.stringify(reg, null, '\t') + '\n');
}

// ---------- notes ----------
const SIBLING = /\.(brief|check|questions|qa|item|review-[\w-]+)\.md$/;
// Header fields share lines; the next field starts after 2+ spaces, or after one space when it is a known key.
const HEADER_KEYS = 'Run|Status|Step|Updated|Agent|Branch|Worktree|Base|PR|Lock|Track|Session|Parent';
const NEXT_FIELD = `(?=\\s{2,}\\w[\\w ]*:|\\s+(?:${HEADER_KEYS}):\\s|$)`;
const field = (line, key) => line.match(new RegExp(`(?:^|\\s)${key}:\\s*(.+?)${NEXT_FIELD}`))?.[1]?.trim();
const parseTime = (s) => {
	const m = s?.match(/(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/);
	return m ? new Date(`${m[1]}T${m[2]}:00`).getTime() : null;
};

function section(text, name) {
	const m = text.match(new RegExp(`^##\\s+${name}[^\\n]*\\n([\\s\\S]*?)(?=^##\\s|(?![\\s\\S]))`, 'm'));
	return m ? m[1].trim() : '';
}

export function parseNote(text) {
	const lines = text.replace(/\r/g, '').split('\n');
	const head = lines.slice(0, 16).join('\n');
	const title = lines[0].match(/^#\s+(\S+)\s+[—–-]+\s+(.*)$/);
	const pick = (key) => {
		for (const l of lines.slice(1, 16)) {
			const v = field(l, key);
			if (v) return v;
		}
		return undefined;
	};
	const stepRaw = pick('Step');
	const step = stepRaw?.match(/^(\d+)\s*[—–-]?\s*(.*)$/);
	const stepDone = /^done\b/i.test(stepRaw ?? '');
	const lock = pick('Lock') ?? 'free';
	const next = section(text, 'Next');
	const clean = (t) => t.split('\n').map((l) => l.trim()).filter((l) => l && !/^\(.*\)$/.test(l) && !l.startsWith('<!--'));
	const blockers = clean(section(text, 'Open questions')).map((l) => l.replace(/^[-*]\s*|^\d+[.)]\s*/, '')).filter((l) => l && !/^(none|—|-|немає)\.?$/i.test(l));
	// Older notes have no Summary: fall back to the first line of Context.
	const summary = (clean(section(text, 'Summary')).join(' ') || clean(section(text, 'Context'))[0] || '').replace(/^[-*]\s+/, '');
	const log = section(text, 'Log').split('\n').filter((l) => l.startsWith('- '));
	return {
		id: title?.[1] ?? null,
		title: title?.[2] ?? lines[0].replace(/^#\s*/, ''),
		run: pick('Run') ?? 'task',
		status: (pick('Status') ?? (stepDone ? 'done' : 'in-progress')).toLowerCase(),
		isNote: !!(title || pick('Status') || stepRaw),
		step: step ? Number(step[1]) : 0,
		stepName: step?.[2] ?? '',
		updated: parseTime(pick('Updated')),
		agent: pick('Agent') ?? '',
		branch: pick('Branch') ?? '',
		worktree: pick('Worktree') ?? '',
		base: pick('Base') ?? '',
		track: pick('Track')?.toLowerCase() ?? '',
		session: pick('Session')?.match(/^[\w-]+/)?.[0] ?? '',
		lock: /^free/i.test(lock) ? null : { tool: lock.split(/\s+/)[0], at: parseTime(lock) },
		next,
		summary: summary.slice(0, 400),
		blockers: blockers.slice(0, 8),
		reviewFirst: clean(section(text, 'Review first')).map((l) => l.replace(/^[-*]\s*/, '')).slice(0, 8),
		rejected: clean(section(text, 'Rejected')).length,
		answered: /^ANSWER \(/m.test(next),
		waiting: next.match(/WAITING:\s*([\s\S]*?)(?:\n|$)/)?.[1]?.trim() ?? null,
		lastLog: log.at(-1)?.slice(2) ?? '',
		pr: pick('PR')?.match(/https?:\/\/\S+/)?.[0] ?? null,
		links: [...new Set(head.concat('\n', text).match(/https?:\/\/[^\s)>\]]+\/(?:pull|pullrequest|merge_requests)\/\d+/g) ?? [])],
	};
}

function readNotes(dir) {
	let names;
	try {
		names = fs.readdirSync(dir);
	} catch {
		return [];
	}
	const out = [];
	for (const f of names) {
		if (!f.endsWith('.md') || SIBLING.test(f) || f === 'plan.md' || f.startsWith('.')) continue;
		const abs = path.join(dir, f);
		try {
			const note = parseNote(fs.readFileSync(abs, 'utf8'));
			if (!note.isNote) continue; // a report or other file kept next to the notes, not a task
			const stem = f.slice(0, -3);
			note.id ??= stem;
			note.file = f;
			note.mtime = fs.statSync(abs).mtimeMs;
			note.updated ??= note.mtime;
			note.files = [f, ...names.filter((n) => n.startsWith(`${stem}.`) && SIBLING.test(n)).sort()];
			// Multi-run notes point at their brief ("See ALM-29.brief.md"): take the real title and a summary from it.
			if (names.includes(`${stem}.brief.md`) && (note.run === 'multi' || !note.summary || /^See /.test(note.summary) || /\b(task|item)$/i.test(note.title))) {
				try {
					const brief = fs.readFileSync(path.join(dir, `${stem}.brief.md`), 'utf8');
					const t = brief.match(/^#\s+\S+\s+[—–-]+\s+(.+)$/m)?.[1];
					if (t && (note.run === 'multi' || /\b(task|item)$/i.test(note.title) || note.title === note.id)) note.title = t.trim();
					const desc = (brief.match(/^## Description\n([\s\S]*?)(?=^## |(?![\s\S]))/m)?.[1] ?? '').split('\n').map((l) => l.trim()).filter((l) => l && !/^(Spec|Test scenarios):?/.test(l) && !l.startsWith('- T'));
					const ac = brief.match(/^## Acceptance criteria\n1\.\s+(.+)$/m)?.[1];
					if (!note.summary || /^See /.test(note.summary)) note.summary = [desc[0], ac && `AC 1: ${ac}`].filter(Boolean).join(' · ').slice(0, 400);
					note.parent = brief.match(/^Parent:\s*([A-Za-z][\w-]*-\d+)/m)?.[1] ?? null;
					const blocked = brief.match(/^## Blocked by[^\n]*\n([\s\S]*?)(?=^## |(?![\s\S]))/m)?.[1];
					if (blocked) for (const l of blocked.split('\n')) if (/^- /.test(l) && !/\bdone\b/i.test(l)) note.blockers.push(l.slice(2).trim());
				} catch {}
			}
			if (note.run === 'multi' && names.includes('plan.md')) note.files.push('plan.md');
			out.push(note);
		} catch {
			/* unreadable note: skip */
		}
	}
	return out;
}

// ---------- Claude Code usage (transcripts) ----------
// ~/.claude/projects/<encoded cwd>/<session>.jsonl (+ subagent transcripts in nested dirs).
// Each assistant line carries message.usage; a message can be written several times, so dedupe by message.id.
const usageCache = new Map(); // file -> { size, offset, rest, events: [], markers: [] }
// Sessions usually run in the main checkout (cwd and branch say nothing about the task), so a task command typed
// in a session (`/task ALM-22`, `/task-continue ALM-22`, `/pr`…) marks the messages after it as that task's.
const TASK_CMD = /<command-name>\/(task|task-continue|task-review|pr|pr-comments|swf-run)<\/command-name>\s*<command-args>([^<]*)/;

function walkJsonl(dir, since, out = []) {
	let entries;
	try {
		entries = fs.readdirSync(dir, { withFileTypes: true });
	} catch {
		return out;
	}
	for (const e of entries) {
		const p = path.join(dir, e.name);
		if (e.isDirectory()) walkJsonl(p, since, out);
		else if (e.name.endsWith('.jsonl')) {
			try {
				const st = fs.statSync(p);
				if (st.mtimeMs >= since) out.push({ p, size: st.size });
			} catch {}
		}
	}
	return out;
}

function readUsage(since) {
	const seen = new Set();
	const events = [];
	const markers = new Map(); // session -> markers by time
	for (const { p, size } of walkJsonl(TRANSCRIPTS, since)) {
		let c = usageCache.get(p);
		if (!c || size < c.offset) c = { offset: 0, rest: '', events: [], markers: [] };
		if (size > c.offset) {
			const fd = fs.openSync(p, 'r');
			const buf = Buffer.alloc(size - c.offset);
			fs.readSync(fd, buf, 0, buf.length, c.offset);
			fs.closeSync(fd);
			const chunk = c.rest + buf.toString('utf8');
			const lines = chunk.split('\n');
			c.rest = lines.pop();
			for (const line of lines) {
				if (line.includes('"type":"user"') && !line.includes('"tool_use_id"')) {
					try {
						const d = JSON.parse(line);
						const text = typeof d.message?.content === 'string' ? d.message.content : (d.message?.content ?? []).map((b) => b.text ?? '').join('\n');
						const m = text.match(TASK_CMD);
						// A task command, or a typed message that names task IDs ("continue ALM-29 and ALM-30").
						const ids = m ? m[2].split(/[\s,]+/).filter((x) => /^(?:[A-Za-z][\w-]*-)?\d+$/.test(x) && !/^\d{1,2}$/.test(x)) : d.isMeta || text.startsWith('<') ? [] : text.match(/\b[A-Z][A-Z0-9]{1,9}-\d+\b/g) ?? [];
						if (m || ids.length) c.markers.push({ sid: d.sessionId ?? p, t: Date.parse(d.timestamp) || 0, ids: [...new Set(ids)] });
					} catch {}
					continue;
				}
				if (!line.includes('"usage"')) continue;
				try {
					const d = JSON.parse(line);
					const u = d.message?.usage;
					if (d.type !== 'assistant' || !u) continue;
					c.events.push({
						id: d.message.id ?? `${p}:${d.uuid}`,
						sid: d.sessionId ?? p,
						t: Date.parse(d.timestamp) || 0,
						cwd: d.cwd ?? '',
						branch: d.gitBranch ?? '',
						model: d.message.model ?? '',
						io: (u.input_tokens ?? 0) + (u.output_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0),
						out: u.output_tokens ?? 0,
						cache: u.cache_read_input_tokens ?? 0,
					});
				} catch {}
			}
			c.offset = size;
			usageCache.set(p, c);
		}
		for (const mk of c.markers) (markers.get(mk.sid) ?? markers.set(mk.sid, []).get(mk.sid)).push(mk);
		for (const ev of c.events) {
			if (ev.t < since || seen.has(ev.id)) continue;
			seen.add(ev.id);
			events.push(ev);
		}
	}
	for (const list of markers.values()) list.sort((a, b) => a.t - b.t);
	for (const ev of events) {
		const list = markers.get(ev.sid);
		let ids = null;
		if (list) for (const mk of list) if (mk.t <= ev.t && mk.ids.length) ids = mk.ids; // a task command without an ID (`/pr` in a worktree) keeps the previous task
		ev.tasks = ids;
	}
	return events;
}

const norm = (p) => (p ? path.resolve(p).split(path.sep).join('/').replace(/\/$/, '') : '');
const under = (p, dir) => !!dir && (p === dir || p.startsWith(dir + '/'));
const add = (acc, ev) => ((acc.io += ev.io), (acc.cache += ev.cache), (acc.out += ev.out), acc);
const zero = () => ({ io: 0, cache: 0, out: 0 });

// ---------- note writes (CLI and dashboard actions) ----------
const stampNow = () => { const d = new Date(); const z = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`; };
export const NOTE_STATUSES = ['planning', 'in-progress', 'waiting', 'blocked', 'review', 'done'];
// Statuses that end the agent's turn on an item: its lock is released with them.
export const FREEING = ['waiting', 'blocked', 'review', 'done'];
export function setNoteFields(file, { status, step, lock, pr, fields = {} }) {
	// time per step: the state before this change (an agent may have edited the note by hand), then the state after it
	const track = () => { try { observe(path.dirname(file), path.basename(file, '.md'), parseNote(fs.readFileSync(file, 'utf8'))); } catch {} };
	track();
	let lines = fs.readFileSync(file, 'utf8').split('\n');
	const set = (key, value, after) => {
		const re = new RegExp(`(^|\\s)${key}:\\s*.+?${NEXT_FIELD}`);
		const i = lines.slice(0, 16).findIndex((l) => re.test(l));
		if (i >= 0) return void (lines[i] = lines[i].replace(re, `$1${key}: ${value}`));
		// a new field goes at the end of the header block (before the first blank line), so the header stays together
		const first = lines.findIndex((l, j) => j > 0 && /^\w[\w ]*:\s/.test(l));
		const end = lines.findIndex((l, j) => j > Math.max(0, first) && !l.trim());
		lines.splice(after === 'end' && end > 0 ? end : Math.min(after, end > 0 ? end : after), 0, `${key}: ${value}`);
	};
	if (status) set('Status', status, 1);
	if (step) set('Step', step, 2);
	if (lock) set('Lock', lock, 4);
	if (pr) set('PR', pr, 4);
	for (const [k, v] of Object.entries(fields)) if (v) set(k, v, 'end');
	set('Updated', stampNow(), 2);
	fs.writeFileSync(file, lines.join('\n'));
	track();
}
// The user's answer to a WAITING question, for the next agent: Next gets it, Log gets a line, status stays for the agent to change.
export function addAnswer(file, text) {
	const s = fs.readFileSync(file, 'utf8');
	const clean = String(text).replace(/\r/g, '').trim().slice(0, 2000);
	const line = `ANSWER (${stampNow()}, from the dashboard): ${clean.replace(/\n+/g, ' / ')}`;
	let out = /^## Next[^\n]*\n/m.test(s) ? s.replace(/^(## Next[^\n]*\n)/m, `$1${line}\n`) : `${s.replace(/\n*$/, '\n')}\n## Next\n${line}\n`;
	out = /^## Log[^\n]*\n/m.test(out) ? out.replace(/(^## Log[^\n]*\n(?:- .*\n?)*)/m, (m) => `${m.replace(/\n?$/, '\n')}- ${stampNow().slice(5)} [user] answered in the dashboard\n`) : out;
	fs.writeFileSync(file, out);
}

// ---------- merged branches ----------
// A note often stays open after its PR merged (nobody runs the last step). The base's history tells:
// a merge commit naming the branch ("Merge pull request #17 from owner/md/ALM-22-…"), a commit naming the note's PR
// ("Merged PR 1234: …" in Azure DevOps, "Title (#17)" for a GitHub squash), or — for a note in review — the
// branch tip already inside the base. Cached per project and base sha.
const mergedCache = new Map(); // root|base -> { sha, text }
const git = (root, args) => execFileSync('git', ['-C', root, ...args], { windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000 }).trim();
function baseRef(root, base) {
	// origin/<base> when fetched; the local branch otherwise (no remote, or never fetched)
	for (const ref of [base, base.replace(/^origin\//, '')]) {
		try { return { ref, sha: git(root, ['rev-parse', '--verify', '-q', ref]) }; } catch {}
	}
	return null;
}
function mergedText(root, b) {
	const key = `${root}|${b.ref}`;
	const c = mergedCache.get(key);
	if (c?.sha === b.sha) return c.text;
	let text = '';
	try { text = git(root, ['log', b.ref, '--format=%s %b', '-n', '1500']); } catch {}
	mergedCache.set(key, { sha: b.sha, text });
	return text;
}
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function isMerged(root, n) {
	if (!n.branch || n.status === 'done' || ['main', 'master', 'develop', 'development', '-'].includes(n.branch)) return false;
	const b = baseRef(root, !n.base || n.base === '-' ? 'origin/HEAD' : n.base.includes('/') ? n.base : `origin/${n.base}`);
	if (!b) return false;
	const text = mergedText(root, b);
	if (new RegExp(`(?:^|\\n)Merge[^\\n]*[\\s/']${reEsc(n.branch)}(?:['\\s]|$)`).test(text)) return true;
	// only the note's own PR (header `PR:`): other links in a note may point at a predecessor's PR
	{
		const id = n.pr?.match(/\/(\d+)\/?$/)?.[1];
		if (id && new RegExp(`(?:^|\\n)(?:Merged PR ${id}:|Merge pull request #${id}\\b|[^\\n]*\\(#${id}\\)|Merge branch [^\\n]*!${id}\\b)`).test(text)) return true;
	}
	if (n.status === 'review') {
		// rebase / fast-forward merges leave no message: the branch tip is already in the base
		for (const ref of [`origin/${n.branch}`, n.branch]) {
			try {
				const tip = git(root, ['rev-parse', '--verify', '-q', ref]);
				if (tip === b.sha) return false; // nothing on the branch yet
				execFileSync('git', ['-C', root, 'merge-base', '--is-ancestor', tip, b.sha], { windowsHide: true, stdio: 'ignore', timeout: 3000 });
				return true;
			} catch {}
		}
	}
	return false;
}

// ---------- day summary (swf today, the dashboard's "Day summary" button) ----------
export function buildToday({ date, project } = {}) {
	const z = (n) => String(n).padStart(2, '0');
	const day = date ? new Date(`${date}T00:00:00`) : new Date(new Date().setHours(0, 0, 0, 0));
	if (Number.isNaN(day.getTime())) throw new Error(`bad date "${date}" (YYYY-MM-DD)`);
	const start = day.getTime();
	const end = start + 864e5;
	const iso = `${day.getFullYear()}-${z(day.getMonth() + 1)}-${z(day.getDate())}`;
	const out = [`# Day summary — ${iso}`];
	for (const [root, p] of Object.entries(readRegistry().projects)) {
		if ((project && root !== project) || !fs.existsSync(root)) continue;
		const g = { done: [], review: [], work: [], human: [] };
		for (const n of readNotes(p.notes)) {
			const t = n.updated ?? n.mtime;
			const today = t >= start && t < end;
			const label = `${n.id} — ${n.title}`;
			if (n.status === 'done' || isMerged(root, n)) { if (today) g.done.push(label); }
			else if (n.status === 'review') g.review.push(`${label}${n.pr ? ` · ${n.pr}` : ' · no PR yet, ready to review'}`);
			else if (n.status === 'waiting' || n.status === 'blocked' || n.waiting) g.human.push(`${label}${n.waiting ? ` — ${n.waiting.slice(0, 140)}` : n.blockers[0] ? ` — ${n.blockers[0].slice(0, 140)}` : ''}`);
			else if (today) g.work.push(`${label} (step ${n.step || '—'}${n.stepName ? ` ${n.stepName}` : ''})`);
		}
		let commits = [];
		try {
			const email = git(root, ['config', 'user.email']);
			const since = new Date(start).toISOString();
			const until = new Date(end).toISOString();
			commits = [...new Set(execFileSync('git', ['-C', root, 'log', '--all', '--no-merges', `--since=${since}`, `--until=${until}`, `--author=${email}`, '--format=%s'], { windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 }).split('\n').filter(Boolean))];
		} catch {}
		const sections = [['Done', g.done], ['In review', g.review], ['In progress', g.work], ['Waiting / blocked', g.human]].filter(([, l]) => l.length);
		if (!sections.length && !commits.length) continue;
		out.push('', `## ${p.name ?? path.basename(root)}`);
		for (const [h, l] of sections) out.push(`**${h}:**`, ...l.map((x) => `- ${x}`));
		if (commits.length) out.push(`**Commits (${commits.length}):**`, ...commits.slice(0, 10).map((c) => `- ${c}`), ...(commits.length > 10 ? [`- … ${commits.length - 10}`] : []));
	}
	if (out.length === 1) out.push('', 'Nothing on this day.');
	return out.join('\n');
}

// ---------- state ----------
// The item a night run is working on right now (bin/night.mjs writes it): live, never "paused".
function nightCurrent(root, id) {
	try {
		const c = JSON.parse(fs.readFileSync(path.join(STATE_DIR, 'night.current.json'), 'utf8'));
		if (c.project !== root || c.id !== id) return false;
		process.kill(c.pid, 0);
		return true;
	} catch {
		return false;
	}
}
// Night runs: the queue and the latest report per project (bin/night.mjs). Loaded on first use: night.mjs imports this file.
let nightMod = null;
async function nightState(reg) {
	nightMod ??= await import('./night.mjs');
	const out = {};
	for (const [root, p] of Object.entries(reg.projects)) {
		if (!p.notes || !fs.existsSync(root)) continue;
		const queue = nightMod.readQueue(p.notes);
		const last = nightMod.lastReport(p.notes);
		if (queue.length || last) out[root] = { queue, last };
	}
	return out;
}

export function buildState() {
	const reg = readRegistry();
	const now = Date.now();
	const dayStart = new Date().setHours(0, 0, 0, 0);
	const since = Math.min(dayStart, now - USAGE_DAYS * 864e5);
	let usage = [];
	try {
		usage = readUsage(since);
	} catch {}

	const projects = [];
	const tasks = [];
	const totals = { today: zero(), week: zero(), other: zero() };
	const claimed = new Set();

	for (const [root, p] of Object.entries(reg.projects)) {
		if (!fs.existsSync(root)) continue;
		const proj = { key: root, name: p.name ?? path.basename(root), profile: p.profile ?? '', notes: p.notes, today: zero(), week: zero() };
		const notes = readNotes(p.notes);
		const r = norm(root);
		const wt = norm(p.worktrees);
		for (const n of notes) {
			const wtDir = n.worktree && !/^(-|none|—)$/.test(n.worktree) ? norm(path.isAbsolute(n.worktree) ? n.worktree : path.resolve(root, n.worktree)) : '';
			const ownBranch = n.branch && n.branch !== n.base && !['main', 'master', 'develop', '-'].includes(n.branch);
			const tok = zero();
			for (const ev of usage) {
				const c = norm(ev.cwd);
				if (!(under(c, r) || under(c, wt) || under(c, wtDir))) continue;
				if (n.session && ev.sid === n.session) {
					add(tok, ev);
					claimed.add(ev.id);
				} else if (ev.tasks) {
					// The session said which task(s) it works on; a multi run's tokens are shared between its tasks.
					// …only until the note was last updated: a long session moves on to other work without a new command.
					if (!ev.tasks.includes(n.id) || ev.t > (n.updated ?? now) + STALE_LOCK_MIN * 6e4) continue;
					const k = ev.tasks.length;
					add(tok, k === 1 ? ev : { io: Math.round(ev.io / k), cache: Math.round(ev.cache / k), out: Math.round(ev.out / k) });
					claimed.add(ev.id);
				} else if ((wtDir && under(c, wtDir)) || (ownBranch && ev.branch === n.branch)) {
					add(tok, ev);
					claimed.add(ev.id);
				}
			}
			const lockAge = n.lock?.at ? (now - n.lock.at) / 60000 : null;
			// A finished step 7 waits for commit / PR, not for a resumed session: it is not "paused".
			const nightNow = nightCurrent(root, n.id);
			const stale = !nightNow && n.status === 'in-progress' && !(n.step >= 7 && !n.lock) && (n.lock ? lockAge > STALE_LOCK_MIN : (now - n.updated) / 60000 > STALE_LOCK_MIN);
			const merged = isMerged(root, n);
			let time = null;
			try { const segs = observe(p.notes, n.file.slice(0, -3), merged ? { ...n, status: 'done' } : n, now); if (segs.length) time = durations(segs, now); } catch {}
			const col =
				n.status === 'done' || merged ? 'done'
				: n.status === 'review' ? (n.pr || n.links.length ? 'review' : 'ready')
				: n.status === 'waiting' || n.status === 'blocked' || n.waiting ? 'human'
				: stale ? 'paused'
				: n.status === 'planning' || n.step <= 2 ? 'plan'
				: n.step <= 4 ? 'build'
				: n.step === 5 ? 'tests'
				: n.step === 6 ? 'verify'
				: 'finish';
			if (col === 'done' && now - n.updated > DONE_DAYS * 864e5) continue;
			// In review without a green check on file: the gate was skipped (an older note, or --force).
			const checkFile = path.join(p.notes, `${n.id}.check.md`);
			const gateWarn = !!proj.checks && n.status === 'review' && !merged && !(fs.existsSync(checkFile) && /^PASS/m.test(fs.readFileSync(checkFile, 'utf8').slice(0, 400)));
			tasks.push({ ...n, time, merged, gateWarn, project: proj.name, projectKey: root, profile: proj.profile, col, live: nightNow || (!!n.lock && !stale), night: nightNow, stale, lockAge, tokens: tok, path: norm(path.join(p.notes, n.file)) });
		}
		for (const ev of usage) {
			const c = norm(ev.cwd);
			if (!(under(c, r) || under(c, wt))) continue;
			claimed.add(`p:${ev.id}`);
			if (ev.t >= dayStart) add(proj.today, ev);
			add(proj.week, ev);
		}
		projects.push(proj);
	}
	for (const ev of usage) {
		if (ev.t >= dayStart) add(totals.today, ev);
		add(totals.week, ev);
		if (!claimed.has(`p:${ev.id}`)) add(totals.other, ev);
	}
	return { now, projects, tasks, totals, staleMin: STALE_LOCK_MIN, doneDays: DONE_DAYS };
}

// ---------- server ----------
export function startDashboard({ port = 4317, open = false, htmlFile }) {
	const allowedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
	const server = http.createServer((req, res) => {
		// Only local pages may talk to it (blocks DNS-rebinding from other sites).
		if (!allowedHosts.has(req.headers.host ?? '')) return send(res, 403, 'text/plain', 'forbidden');
		const url = new URL(req.url, `http://${req.headers.host}`);
		try {
			if (url.pathname === '/') return send(res, 200, 'text/html; charset=utf-8', fs.readFileSync(htmlFile));
			if (url.pathname === '/api/ping') return send(res, 200, 'application/json', JSON.stringify({ app: 'dashboard', pid: process.pid, version: VERSION }));
			if (url.pathname === '/api/state') return nightState(readRegistry()).then((night) => send(res, 200, 'application/json', JSON.stringify({ ...buildState(), night })), (e) => send(res, 500, 'text/plain', e.message));
			if (url.pathname === '/api/today') return send(res, 200, 'text/plain; charset=utf-8', buildToday({ project: url.searchParams.get('project') || undefined }));
			if (req.method === 'POST' && url.pathname.startsWith('/api/action/')) return handleAction(req, res, url.pathname.slice(12), allowedHosts);
			if (url.pathname === '/api/file') {
				const proj = readRegistry().projects[url.searchParams.get('project') ?? ''];
				const name = url.searchParams.get('name') ?? '';
				if (!proj || !/^[\w.-]+\.md$/.test(name)) return send(res, 404, 'text/plain', 'not found');
				const f = path.join(proj.notes, name);
				if (!fs.existsSync(f)) return send(res, 404, 'text/plain', 'not found');
				return send(res, 200, 'text/markdown; charset=utf-8', fs.readFileSync(f));
			}
			send(res, 404, 'text/plain', 'not found');
		} catch (e) {
			send(res, 500, 'text/plain', e.message);
		}
	});
	server.on('error', (e) => {
		console.error(e.code === 'EADDRINUSE' ? `swf: port ${port} is busy — is the dashboard already running? (--port N for another)` : `swf: ${e.message}`);
		process.exit(1);
	});
	server.listen(port, '127.0.0.1', () => {
		const url = `http://localhost:${port}`;
		const n = Object.keys(readRegistry().projects).length;
		console.log(`swf dashboard → ${url}  (${n} project(s) from ${REGISTRY}; Ctrl+C to stop)`);
		if (open) openBrowser(url);
	});
	return server;
}

// ---------- actions (the board writes only task notes in registered notes folders) ----------
// Same-origin only: the Host check above, an Origin of this server, and a JSON body (a plain cross-site form can't send one).
function readBody(req) {
	return new Promise((resolve, reject) => {
		let b = '';
		req.on('data', (c) => { b += c; if (b.length > 20000) { reject(new Error('too large')); req.destroy(); } });
		req.on('end', () => { try { resolve(JSON.parse(b || '{}')); } catch { reject(new Error('bad json')); } });
	});
}
async function handleAction(req, res, action, hosts) {
	const origin = req.headers.origin ?? '';
	if (!hosts.has(origin.replace(/^https?:\/\//, '')) || !/^application\/json/.test(req.headers['content-type'] ?? '')) return send(res, 403, 'text/plain', 'forbidden');
	let body;
	try { body = await readBody(req); } catch (e) { return send(res, 400, 'text/plain', e.message); }
	const proj = readRegistry().projects[body.project ?? ''];
	if (!proj) return send(res, 404, 'text/plain', 'unknown project');
	const reply = (o) => send(res, 200, 'application/json', JSON.stringify(o));
	if (action === 'sync') {
		const closed = [];
		for (const f of fs.existsSync(proj.notes) ? fs.readdirSync(proj.notes) : []) {
			if (!f.endsWith('.md') || SIBLING.test(f) || f === 'plan.md') continue;
			const n = parseNote(fs.readFileSync(path.join(proj.notes, f), 'utf8'));
			n.id ??= f.slice(0, -3);
			if (n.isNote && isMerged(body.project, n)) { setNoteFields(path.join(proj.notes, f), { status: 'done', step: 'done', lock: 'free' }); closed.push(n.id); }
		}
		return reply({ closed });
	}
	const id = String(body.id ?? '');
	if (!/^[A-Za-z0-9][\w.-]*$/.test(id)) return send(res, 400, 'text/plain', 'bad id');
	if (action === 'night-add' || action === 'night-remove') {
		nightMod ??= await import('./night.mjs');
		const queue = action === 'night-add' ? nightMod.queueAdd(proj.notes, [id]).queue : nightMod.queueRemove(proj.notes, [id]);
		return reply({ queue });
	}
	const file = path.join(proj.notes, `${id}.md`);
	if (!fs.existsSync(file)) return send(res, 404, 'text/plain', 'no note');
	if (action === 'status') {
		if (!NOTE_STATUSES.includes(body.status)) return send(res, 400, 'text/plain', 'bad status');
		setNoteFields(file, { status: body.status, step: body.status === 'done' ? 'done' : undefined, lock: FREEING.includes(body.status) ? 'free' : undefined });
		return reply({ ok: true });
	}
	if (action === 'answer') {
		if (!String(body.text ?? '').trim()) return send(res, 400, 'text/plain', 'empty answer');
		addAnswer(file, body.text);
		return reply({ ok: true });
	}
	send(res, 404, 'text/plain', 'unknown action');
}

function openBrowser(url) {
	const [cmd, args] = process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : ['xdg-open', [url]];
	execFile(cmd, args, { windowsHide: true }, () => {});
}

// Is our dashboard answering on this port? A cheap endpoint, so a slow board (many projects) never looks "down".
function probe(port, ms = 1500) {
	return new Promise((resolve) => {
		const req = http.get({ host: '127.0.0.1', port, path: '/api/ping', headers: { host: `localhost:${port}` }, timeout: ms }, (res) => {
			let body = '';
			res.on('data', (d) => (body += d));
			res.on('end', () => {
				if (res.statusCode !== 200) return resolve('busy');
				try { const j = JSON.parse(body); probe.last = j; resolve(j.app === 'dashboard' ? 'ours' : 'busy'); } catch { resolve('busy'); }
			});
		});
		req.on('timeout', () => { req.destroy(); resolve('busy'); });
		req.on('error', (e) => resolve(e.code === 'ECONNREFUSED' ? 'free' : 'busy'));
	});
}

// For skills: make sure the dashboard runs, without blocking the agent and without a new tab per task.
// Already running → nothing. Not running → start it detached (outlives the agent session) and open the browser once.
export async function ensureDashboard({ port = 4327, open = true, bin }) {
	const url = `http://localhost:${port}`;
	let state = await probe(port);
	// An older version still running after an update: replace it (the open tab reconnects by itself, no new tab).
	if (state === 'ours' && probe.last?.version !== VERSION && probe.last?.pid) {
		try { process.kill(probe.last.pid); } catch {}
		for (let i = 0; i < 20 && state !== 'free'; i++) { await new Promise((r) => setTimeout(r, 150)); state = await probe(port, 600); }
		if (state === 'free') { open = false; console.log(`dashboard: restarting — ${probe.last.version ?? 'old'} → ${VERSION}`); }
	}
	// Anything already listening (ours, an older version, or a board that is busy) → never start a second one, never open another tab.
	if (state !== 'free') return console.log(state === 'ours' ? `dashboard: already running → ${url}` : `dashboard: port ${port} is in use — not starting another`);
	// Two tasks starting at the same moment: only the first one starts it.
	fs.mkdirSync(STATE_DIR, { recursive: true });
	const lock = path.join(STATE_DIR, `dashboard-${port}.starting`);
	try {
		if (Date.now() - fs.statSync(lock).mtimeMs > 10e3) fs.rmSync(lock, { force: true }); // left over from a crash
	} catch {}
	try {
		fs.writeFileSync(lock, String(process.pid), { flag: 'wx' }); // atomic: fails if another task got here first
	} catch {
		return console.log(`dashboard: being started by another task → ${url}`);
	}
	try {
		const child = spawn(process.execPath, [bin, 'dashboard', '--port', String(port)], { detached: true, stdio: 'ignore', windowsHide: true });
		child.unref();
		for (let i = 0; i < 30; i++) {
			await new Promise((r) => setTimeout(r, 150));
			if ((await probe(port, 600)) === 'ours') {
				if (open) openBrowser(url);
				return console.log(`dashboard: started → ${url}`);
			}
		}
		console.log(`dashboard: could not start on port ${port} — skipped`);
	} finally {
		fs.rmSync(lock, { force: true });
	}
}

function send(res, code, type, body) {
	res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
	res.end(body);
}
