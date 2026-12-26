// swf night — run queued items unattended (scheduled at night) with Claude Code in print mode, then
// leave the results for the morning: branch with commits, green check, reviews, no push, no PR.
// One `claude -p "/swf-run <id> --no-pr --night"` per item (fresh context each), its stream-json read
// for the session id, the result and the plan's usage limits (rate_limit_event).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { STATE_DIR, readRegistry, parseNote, setNoteFields } from './dashboard.mjs';

const ID = /^[A-Za-z0-9][\w.-]*$/;
const SIBLING = /\.(brief|check|questions|qa|item|review-[\w-]+)\.md$/;
export const NIGHT_LOG = () => path.join(STATE_DIR, 'night.log');

export const nightDir = (notes) => path.join(notes, 'night');
const queueFile = (notes) => path.join(nightDir(notes), 'queue.txt');

export function readQueue(notes) {
	try {
		return fs.readFileSync(queueFile(notes), 'utf8').split(/\r?\n/).map((l) => l.replace(/#.*/, '').trim()).filter((l) => ID.test(l));
	} catch {
		return [];
	}
}
function writeQueue(notes, ids) {
	fs.mkdirSync(nightDir(notes), { recursive: true });
	fs.writeFileSync(queueFile(notes), ids.length ? ids.join('\n') + '\n' : '');
}
export function queueAdd(notes, ids) {
	const bad = ids.filter((i) => !ID.test(i));
	if (bad.length) throw new Error(`invalid id: ${bad.join(', ')}`);
	const q = readQueue(notes);
	const added = ids.filter((i) => !q.includes(i));
	writeQueue(notes, [...q, ...added]);
	return { added, queue: [...q, ...added] };
}
export function queueRemove(notes, ids) {
	const q = readQueue(notes);
	writeQueue(notes, ids === 'all' ? [] : q.filter((i) => !ids.includes(i)));
	return readQueue(notes);
}

// The newest report: { started, ended, stoppedBy, limits, items: [...] }
export function lastReport(notes) {
	const dir = nightDir(notes);
	const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^\d{4}-\d{2}-\d{2}-\d{4}\.json$/.test(f)).sort() : [];
	if (!files.length) return null;
	try {
		return { file: files.at(-1), ...JSON.parse(fs.readFileSync(path.join(dir, files.at(-1)), 'utf8')) };
	} catch {
		return null;
	}
}

// ---------- the run ----------
const pad = (n) => String(n).padStart(2, '0');
const stamp = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
const hhmm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The next HH:MM after `from` (07:00 at 23:00 → tomorrow 07:00; at 02:00 → today 07:00).
export function deadline(until, from = new Date()) {
	const m = String(until ?? '07:00').match(/^(\d{1,2}):(\d{2})$/);
	if (!m) throw new Error(`--until: HH:MM, not "${until}"`);
	const d = new Date(from);
	d.setHours(Number(m[1]), Number(m[2]), 0, 0);
	if (d <= from) d.setDate(d.getDate() + 1);
	return d;
}
// rate_limit_info.utilization may come as a fraction or a percentage.
const pct = (u) => (typeof u !== 'number' ? null : u <= 1 ? Math.round(u * 1000) / 10 : Math.round(u * 10) / 10);
const toMs = (t) => (typeof t !== 'number' ? null : t > 1e12 ? t : t * 1000);

export function nightSettings(cfg = {}, args = {}) {
	const n = cfg.night ?? {};
	return {
		claude: n.claude || 'claude',
		permissionMode: n.permissionMode || 'auto',
		allowedTools: n.allowedTools ?? [],
		model: n.model || '',
		maxItems: Number(args.max ?? n.maxItems ?? 6),
		until: args.until ?? n.until ?? '07:00',
		weekPercent: Number(args.limit ?? n.weekPercent ?? 65),
		fivePercent: Number(n.fivePercent ?? 90),
		itemMinutes: Number(n.itemMinutes ?? 90),
	};
}

// How to start Claude Code here: a node script (tests), a Windows .cmd shim (needs the shell) or a binary.
function resolveClaude(bin) {
	if (/\.m?js$/.test(bin)) return { cmd: process.execPath, pre: [bin], shell: false };
	if (process.platform !== 'win32') return { cmd: bin, pre: [], shell: false };
	let found = bin;
	if (!/[\\/]/.test(bin)) {
		const w = spawnSync('where', [bin], { encoding: 'utf8', windowsHide: true });
		found = (w.stdout || '').split(/\r?\n/).find((l) => /\.(exe|cmd|bat)$/i.test(l.trim()))?.trim() || bin;
	}
	return { cmd: found, pre: [], shell: /\.(cmd|bat)$/i.test(found) };
}
const winQuote = (a) => (/^[\w./:=@\\-]+$/.test(a) ? a : `"${a.replace(/"/g, '""')}"`);

// rate_limit_info → { status, resetsAt, five: {percent, resetsAt}, week: {percent, resetsAt}, percent }.
// Seen in practice: unifiedWindows.five_hour / .seven_day with utilization 0..1; older builds: a single utilization.
export function readLimit(r, prev = null) {
	const w = r.unifiedWindows ?? {};
	const win = (x) => (x && (x.utilization != null || x.resetsAt != null) ? { percent: pct(x.utilization), resetsAt: toMs(x.resetsAt), status: x.status } : null);
	const five = win(w.five_hour) ?? (r.rateLimitType === 'five_hour' ? win(r) : null) ?? prev?.five ?? null;
	const week = win(w.seven_day) ?? (r.rateLimitType === 'seven_day' ? win(r) : null) ?? prev?.week ?? null;
	const single = !five && !week && r.utilization != null ? { percent: pct(r.utilization), resetsAt: toMs(r.resetsAt) } : null;
	return { status: r.status, resetsAt: toMs(r.resetsAt) ?? prev?.resetsAt ?? null, five, week: week ?? single, percent: (week ?? single)?.percent ?? null, at: Date.now() };
}

// Over a threshold → why to stop, else null. The 5-hour and the weekly windows are shared with the day's work.
export function overLimit(l, s) {
	if (l?.status === 'rejected') return `usage limit reached${l.resetsAt ? `, resets ${hhmm(new Date(l.resetsAt))}` : ''}`;
	if (l?.five?.percent != null && l.five.percent >= s.fivePercent) return `5-hour limit ${l.five.percent}% ≥ ${s.fivePercent}%`;
	if (l?.week?.percent != null && l.week.percent >= s.weekPercent) return `weekly limit ${l.week.percent}% ≥ ${s.weekPercent}%`;
	return null;
}
function killTree(child) {
	if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
	else child.kill();
}

// One Claude Code process; resolves with what its stream said.
function runClaude({ s, cwd, prompt, resume, logFile }) {
	const args = ['-p', prompt, '--output-format', 'stream-json', '--verbose', '--permission-mode', s.permissionMode];
	if (resume) args.push('--resume', resume);
	if (s.model) args.push('--model', s.model);
	if (s.allowedTools.length) args.push('--allowedTools', ...s.allowedTools);
	const c = resolveClaude(s.claude);
	const all = [...c.pre, ...args];
	const child = c.shell
		? spawn([winQuote(c.cmd), ...all.map(winQuote)].join(' '), { cwd, shell: true, windowsHide: true, env: { ...process.env, SWF_NIGHT: '1' } })
		: spawn(c.cmd, all, { cwd, windowsHide: true, env: { ...process.env, SWF_NIGHT: '1' } });
	const out = { session: resume || null, limit: null, result: null, isError: false, cost: null, turns: null, exit: null, timedOut: false, startError: null };
	const log = fs.createWriteStream(logFile, { flags: 'a' });
	let buf = '';
	const onLine = (line) => {
		if (!line.trim()) return;
		log.write(line + '\n');
		let ev;
		try { ev = JSON.parse(line); } catch { return; }
		if (ev.session_id && !out.session) out.session = ev.session_id;
		if (ev.type === 'rate_limit_event' && ev.rate_limit_info) out.limit = readLimit(ev.rate_limit_info, out.limit);
		// Over a threshold mid-item: stop right away — the note and the worktree keep the work for /task-continue.
		const why = !out.limitStop && overLimit(out.limit, s);
		if (why) { out.limitStop = why; killTree(child); }
		if (ev.type === 'system' && ev.subtype === 'api_retry' && ev.usage_limit) out.limit = { ...(out.limit ?? {}), status: 'rejected', resetsAt: toMs(ev.usage_limit.resets_at), at: Date.now() };
		if (ev.type === 'result') {
			out.result = String(ev.result ?? '').slice(0, 2000);
			out.isError = !!ev.is_error;
			out.cost = ev.total_cost_usd ?? null;
			out.turns = ev.num_turns ?? null;
			if (ev.is_error && /limit/i.test(`${ev.error ?? ''} ${ev.result ?? ''}`)) out.limit = { ...(out.limit ?? {}), status: 'rejected' };
		}
	};
	child.stdout.on('data', (d) => {
		buf += d;
		let i;
		while ((i = buf.indexOf('\n')) >= 0) { onLine(buf.slice(0, i)); buf = buf.slice(i + 1); }
	});
	child.stderr.on('data', (d) => log.write(`[stderr] ${d}`));
	const timer = setTimeout(() => { out.timedOut = true; killTree(child); }, s.itemMinutes * 6e4);
	return new Promise((resolve) => {
		child.on('error', (e) => { out.startError = e.message; });
		child.on('close', (code) => {
			clearTimeout(timer);
			if (buf) onLine(buf);
			out.exit = code;
			log.end(() => resolve(out));
		});
	});
}

// Keep the machine from sleeping while the run lasts (best effort, no admin rights needed).
function keepAwake() {
	try {
		const opts = { stdio: 'ignore', windowsHide: true, detached: false };
		if (process.platform === 'darwin') return spawn('caffeinate', ['-i', '-w', String(process.pid)], opts);
		if (process.platform === 'linux') return spawn('systemd-inhibit', ['--what=sleep:idle', '--who=swf', '--why=swf night run', 'sleep', 'infinity'], opts);
		if (process.platform === 'win32') {
			const ps = "$s=Add-Type -MemberDefinition '[DllImport(\"kernel32.dll\")] public static extern uint SetThreadExecutionState(uint f);' -Name P -Namespace W -PassThru; while($true){ [void]$s::SetThreadExecutionState(0x80000001); Start-Sleep 50 }";
			return spawn('powershell', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', ps], opts);
		}
	} catch {}
	return null;
}

function say(msg) {
	const line = `${new Date().toISOString().slice(0, 16).replace('T', ' ')} ${msg}`;
	console.log(line);
	try { fs.mkdirSync(STATE_DIR, { recursive: true }); fs.appendFileSync(NIGHT_LOG(), line + '\n'); } catch {}
}

function noteState(notes, id) {
	const f = fs.existsSync(path.join(notes, `${id}.md`)) ? path.join(notes, `${id}.md`)
		: (fs.existsSync(notes) ? fs.readdirSync(notes).filter((x) => x.startsWith(`${id}-`) && x.endsWith('.md') && !SIBLING.test(x)) : []).map((x) => path.join(notes, x))[0];
	if (!f) return { status: 'no note' };
	const n = parseNote(fs.readFileSync(f, 'utf8'));
	const check = fs.existsSync(path.join(notes, `${id}.check.md`)) ? fs.readFileSync(path.join(notes, `${id}.check.md`), 'utf8').split('\n')[0].slice(0, 160) : '';
	const reviews = fs.readdirSync(notes).filter((x) => x.startsWith(`${id}.review-`)).map((x) => {
		const t = fs.readFileSync(path.join(notes, x), 'utf8');
		return `${x.slice(id.length + 8, -3)} ${t.match(/^Verdict:\s*(\S+)/m)?.[1] ?? '?'}`;
	});
	const text = fs.readFileSync(f, 'utf8');
	const assumed = (text.match(/^\s*- ASSUMED:/gm) ?? []).length;
	// Someone (me, by day) is on it: a held lock, or in progress and touched in the last half hour.
	const busy = (!!n.lock && Date.now() - (n.lock.at ?? 0) < 30 * 6e4) || (n.status === 'in-progress' && Date.now() - (n.updated ?? 0) < 30 * 6e4);
	return { busy, assumed, questions: n.blockers?.length ?? 0, status: n.status, step: n.step, title: n.title, branch: n.branch, worktree: n.worktree, waiting: n.waiting || '', check, reviews, hasNote: true };
}

export const limitText = (l) => [l?.five?.percent != null && `5h ${l.five.percent}%`, l?.week?.percent != null && `week ${l.week.percent}%${l.week.resetsAt ? ` (resets ${new Date(l.week.resetsAt).toLocaleString()})` : ''}`].filter(Boolean).map((x, i) => (i ? ' · ' : ', ') + x).join('');

// Everything the night did goes into the item's note in the coordination folder, so `/task-continue <id>` in a
// new session picks it up: a Log line, the session to resume, and — when cut off — where to continue from.
function noteFile(notes, id) {
	if (fs.existsSync(path.join(notes, `${id}.md`))) return path.join(notes, `${id}.md`);
	const f = (fs.existsSync(notes) ? fs.readdirSync(notes) : []).filter((x) => x.startsWith(`${id}-`) && x.endsWith('.md') && !SIBLING.test(x));
	return f.length === 1 ? path.join(notes, f[0]) : null;
}
function recordInNote(notes, id, { outcome, r, after, minutes, log }) {
	let file = noteFile(notes, id);
	const now = new Date();
	const ts = `${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${hhmm(now)}`;
	const cut = ['stopped by limit', 'failed', 'unfinished', 'no note'].includes(outcome) || outcome.startsWith('stopped after');
	const reason = r.limitStop || (r.timedOut ? 'the per-item time limit' : r.isError ? String(r.result ?? '').split('\n')[0].slice(0, 200) : 'the session ended early');
	if (!file) {
		// The run never got as far as writing the note: leave one, so the item isn't lost.
		file = path.join(notes, `${id}.md`);
		fs.mkdirSync(notes, { recursive: true });
		fs.writeFileSync(file, `# ${id}\nRun: auto\nStatus: waiting\nStep: 1 — context\nUpdated: ${now.getFullYear()}-${ts}\nLock: free\n\n## Summary\nNight run stopped before the context step (${reason}).\n\n## Next\nWAITING: start again — /task-continue ${id} or put it back on the night queue\n\n## Log\n`);
	}
	let t = fs.readFileSync(file, 'utf8');
	const line = `- ${ts} [night] ${outcome}, ${minutes} min${r.session ? `, session ${r.session} (claude --resume ${r.session})` : ''}, log night/${path.basename(log)}${cut ? ` — stopped by ${reason} at step ${after.step ?? '?'}` : ''}`;
	t = /^## Log[^\n]*\n/m.test(t) ? t.replace(/(^## Log[^\n]*\n(?:[-*] .*\n?)*)/m, (m) => `${m.replace(/\n?$/, '\n')}${line}\n`) : `${t.replace(/\n*$/, '\n')}\n## Log\n${line}\n`;
	if (cut) {
		const next = `NIGHT RUN CUT OFF (${ts}, ${reason}): continue from step ${after.step ?? '?'} with /task-continue ${id}. Uncommitted work may be in the worktree${after.worktree && !/^(-|none|—)$/.test(after.worktree) ? ` (${after.worktree})` : ''}; check git status there first.`;
		t = /^## Next[^\n]*\n/m.test(t) ? t.replace(/^(## Next[^\n]*\n)/m, `$1${next}\n`) : `${t.replace(/\n*$/, '\n')}\n## Next\n${next}\n`;
	}
	// The agent's own closing report, as it said it — next to the note's sections, not instead of them.
	const said = String(r.result ?? '').trim();
	if (said && !r.isError) {
		const block = `### ${now.getFullYear()}-${ts} — ${outcome}\n${said.split('\n').slice(0, 40).join('\n')}\n`;
		t = /^## Night runs[^\n]*\n/m.test(t) ? t.replace(/^(## Night runs[^\n]*\n)/m, `$1${block}\n`) : `${t.replace(/\n*$/, '\n')}\n## Night runs\n${block}`;
	}
	fs.writeFileSync(file, t);
	setNoteFields(file, { lock: cut ? 'free' : undefined, fields: r.session ? { Session: r.session } : {} });
}

// projects: [{ root, notes, cfg }]
export async function runNight(projects, args = {}) {
	const lock = path.join(STATE_DIR, 'night.lock');
	fs.mkdirSync(STATE_DIR, { recursive: true });
	try {
		const pid = Number(fs.readFileSync(lock, 'utf8'));
		let alive = false;
		try { process.kill(pid, 0); alive = true; } catch {}
		if (alive && pid !== process.pid) { say(`night: another run is going (pid ${pid}) — not starting`); return null; }
	} catch {}
	fs.writeFileSync(lock, String(process.pid));
	const awake = args['dry-run'] ? null : keepAwake();
	const started = new Date();
	const reports = [];
	let stoppedBy = null;
	let limits = null;
	try {
		for (const p of projects) {
			const s = nightSettings(p.cfg, args);
			const end = deadline(s.until, started);
			const queue = readQueue(p.notes);
			if (!queue.length) continue;
			say(`night: ${path.basename(p.root)} — ${queue.length} queued, until ${hhmm(end)}, stop at 5h ${s.fivePercent}% / week ${s.weekPercent}%, at most ${s.maxItems}`);
			const rep = { project: p.root, started: started.toISOString(), until: end.toISOString(), items: [], stoppedBy: null, limits: null };
			const file = path.join(nightDir(p.notes), `${stamp(started)}.json`);
			const logs = path.join(nightDir(p.notes), 'logs');
			fs.mkdirSync(logs, { recursive: true });
			const save = () => { if (!args['dry-run']) fs.writeFileSync(file, JSON.stringify({ ...rep, ended: new Date().toISOString(), stoppedBy, limits }, null, '\t') + '\n'); };
			for (const id of queue) {
				if (stoppedBy) break;
				if (rep.items.length >= s.maxItems) { stoppedBy = `max ${s.maxItems} items`; break; }
				if (Date.now() > end.getTime() - 15 * 6e4) { stoppedBy = `time (until ${hhmm(end)})`; break; }
				const why = overLimit(limits, s);
				if (why) { stoppedBy = why; break; }
				const before = noteState(p.notes, id);
				if (before.busy) { say(`  ${id}: skipped — someone is working on it`); rep.items.push({ id, outcome: 'skipped: in progress', ...before }); queueRemove(p.notes, [id]); continue; }
				const prompt = `/swf-run ${id} --no-pr --night`;
				if (args['dry-run']) { say(`  would run: claude -p "${prompt}" in ${p.root}`); rep.items.push({ id, dryRun: true }); continue; }
				say(`  ${id}: start${before.hasNote ? ` (note: ${before.status}, step ${before.step})` : ''}`);
				const t0 = Date.now();
				const logFile = path.join(logs, `${stamp(started)}-${id}.jsonl`);
				const cur = path.join(STATE_DIR, 'night.current.json');
				fs.writeFileSync(cur, JSON.stringify({ project: p.root, id, pid: process.pid, started: new Date().toISOString() }));
				let r;
				try { r = await runClaude({ s, cwd: p.root, prompt, logFile }); } finally { fs.rmSync(cur, { force: true }); }
				if (r.limit) limits = r.limit;
				// Exited at once without a session: Claude Code didn't really start (not signed in, bad flag) — keep the queue.
				if (!r.startError && !r.session && r.exit) r.startError = `claude exited with ${r.exit} before starting a session — see ${path.relative(p.notes, logFile)}`;
				if (r.limitStop) stoppedBy = r.limitStop;
				const after = noteState(p.notes, id);
				const outcome = r.startError ? 'failed to start'
					: r.limitStop && !['review', 'waiting', 'blocked'].includes(after.status) ? 'stopped by limit'
					: r.timedOut ? `stopped after ${s.itemMinutes} min`
					: after.status === 'review' ? 'ready'
					: ['waiting', 'blocked'].includes(after.status) ? 'parked'
					: r.isError || r.exit ? 'failed'
					: after.status === 'no note' ? 'no note'
					: 'unfinished';
				if (!r.startError) recordInNote(p.notes, id, { outcome, r, after, minutes: Math.round((Date.now() - t0) / 6e4), log: path.relative(p.notes, logFile) });
				// Does the evidence back how the item stopped? (the CLI's stop-check; process.argv[1] is the CLI here)
				const sc = spawnSync(process.execPath, [process.argv[1], 'stop-check', id, '--project', p.root], { encoding: 'utf8', windowsHide: true });
				const doubt = /^doubt — /.test(sc.stdout ?? '') ? sc.stdout.trim().slice(8) : null;
				rep.items.push({ id, outcome, doubt, ...after, session: r.session, minutes: Math.round((Date.now() - t0) / 6e4), cost: r.cost, turns: r.turns, exit: r.exit, error: r.startError || (r.isError ? r.result : null), summary: r.isError ? null : r.result?.split('\n').slice(-12).join('\n'), log: path.relative(p.notes, logFile), resumed: !!r.resumed });
				say(`  ${id}: ${outcome}${after.status ? ` (${after.status})` : ''}, ${Math.round((Date.now() - t0) / 6e4)} min${limitText(limits)}`);
				// Processed items leave the queue; one that never started stays for the next night.
				if (!r.startError) queueRemove(p.notes, [id]);
				rep.limits = limits;
				save();
				if (r.startError) { stoppedBy = `claude didn't start: ${r.startError}`; break; }
			}
			// What didn't start doesn't roll over to the next night by itself: I may take it up by day. The report lists it;
			// "Another night" (or night add) puts it back.
			if (!args['dry-run']) {
				const done = new Set(rep.items.map((i) => i.id));
				for (const id of readQueue(p.notes).filter((i) => queue.includes(i) && !done.has(i))) {
					rep.items.push({ id, outcome: 'not started', why: stoppedBy, ...noteState(p.notes, id) });
					queueRemove(p.notes, [id]);
				}
			}
			rep.stoppedBy = stoppedBy;
			save();
			reports.push({ ...rep, file });
		}
	} finally {
		try { awake?.kill(); } catch {}
		try { fs.rmSync(lock); } catch {}
	}
	say(`night: done${stoppedBy ? ` — stopped by ${stoppedBy}` : ''}${limitText(limits)}`);
	return reports;
}

// All registered projects with something queued (the scheduler runs `swf night run --all`).
export function queuedProjects() {
	return Object.entries(readRegistry().projects)
		.filter(([root, p]) => fs.existsSync(root) && p.notes && readQueue(p.notes).length)
		.map(([root, p]) => ({ root, notes: p.notes }));
}

// ---------- schedule ----------
const TASK = 'swf-night';
export function schedule({ at = '23:00', remove = false, bin, dry = false }) {
	const m = String(at).match(/^(\d{1,2}):(\d{2})$/);
	if (!m && !remove) throw new Error(`--at: HH:MM, not "${at}"`);
	const node = process.execPath;
	if (process.platform === 'win32') {
		if (remove) return dry ? `schtasks /Delete /F /TN ${TASK}` : run('schtasks', ['/Delete', '/F', '/TN', TASK]);
		const start = new Date(); start.setHours(Number(m[1]), Number(m[2]), 0, 0);
		const xml = `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>swf night: run the queued items with Claude Code</Description></RegistrationInfo>
  <Triggers><CalendarTrigger><StartBoundary>${start.toISOString().slice(0, 11)}${pad(m[1])}:${m[2]}:00</StartBoundary><ScheduleByDay><DaysInterval>1</DaysInterval></ScheduleByDay></CalendarTrigger></Triggers>
  <Principals><Principal id="Author"><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <StartWhenAvailable>true</StartWhenAvailable>
    <WakeToRun>true</WakeToRun>
    <ExecutionTimeLimit>PT12H</ExecutionTimeLimit>
    <Hidden>true</Hidden>
  </Settings>
  <Actions Context="Author"><Exec><Command>${node}</Command><Arguments>"${bin}" night run --all</Arguments></Exec></Actions>
</Task>
`;
		if (dry) return xml;
		const f = path.join(os.tmpdir(), `${TASK}.xml`);
		fs.writeFileSync(f, '\ufeff' + xml, 'utf16le');
		try { return run('schtasks', ['/Create', '/F', '/TN', TASK, '/XML', f]); } finally { fs.rmSync(f, { force: true }); }
	}
	const cur = spawnSync('crontab', ['-l'], { encoding: 'utf8' });
	const kept = (cur.status === 0 ? cur.stdout : '').split('\n').filter((l) => l && !l.includes(`# ${TASK}`));
	if (!remove) kept.push(`${Number(m[2])} ${Number(m[1])} * * * "${node}" "${bin}" night run --all >/dev/null 2>&1 # ${TASK}`);
	const text = kept.join('\n') + '\n';
	if (dry) return text;
	const r = spawnSync('crontab', ['-'], { input: text, encoding: 'utf8' });
	if (r.status !== 0) throw new Error(`crontab: ${r.stderr || r.error?.message}`);
	return remove ? 'removed the swf-night cron entry' : `cron: every day at ${pad(m[1])}:${m[2]} — swf night run --all`;
}
function run(cmd, a) {
	const r = spawnSync(cmd, a, { encoding: 'utf8', windowsHide: true });
	if (r.status !== 0) throw new Error(`${cmd}: ${(r.stderr || r.stdout || r.error?.message || '').trim()}`);
	return (r.stdout || '').trim();
}
export function scheduled() {
	if (process.platform === 'win32') {
		const r = spawnSync('schtasks', ['/Query', '/TN', TASK, '/FO', 'LIST'], { encoding: 'utf8', windowsHide: true });
		return r.status === 0 ? (r.stdout.match(/Next Run Time:\s*(.+)/i)?.[1]?.trim() ?? 'scheduled') : null;
	}
	const r = spawnSync('crontab', ['-l'], { encoding: 'utf8' });
	const l = r.status === 0 ? r.stdout.split('\n').find((x) => x.includes(`# ${TASK}`)) : null;
	if (!l) return null;
	const [mi, h] = l.trim().split(/\s+/);
	return `every day at ${pad(h)}:${pad(mi)}`;
}
