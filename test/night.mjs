// Night run: queue, one Claude Code process per item (a fake one here), outcomes from the notes, the plan-limit stop.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { deadline } from '../bin/night.mjs';

const home = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const bin = path.join(home, 'bin', 'swf.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'night-'));
const fail = [];
const expect = (ok, what) => ok || fail.push(what);
try {
	const repo = path.join(tmp, 'app');
	fs.mkdirSync(path.join(repo, '.swf'), { recursive: true });
	const g = (...a) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8' });
	g('init', '-q', '-b', 'main');
	const notes = path.join(tmp, 'notes');
	// A fake `claude`: answers in stream-json and leaves the note the way /swf-run would.
	const fake = path.join(tmp, 'fake-claude.mjs');
	fs.writeFileSync(fake, `import fs from 'node:fs';
const a = process.argv.slice(2);
const id = a[a.indexOf('-p') + 1].split(' ')[1];
const e = (o) => console.log(JSON.stringify(o));
e({ type: 'system', subtype: 'init', session_id: 'sess-' + id });
e({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', resetsAt: 1800000000, rateLimitType: 'five_hour', unifiedWindows: { five_hour: { utilization: 0.13, resetsAt: 1800000000, status: 'allowed' }, seven_day: { utilization: id === 'B-2' ? 0.7 : 0.4, resetsAt: 1900000000, status: 'allowed' } } }, session_id: 'sess-' + id });
if (id === 'B-2') await new Promise((r) => setTimeout(r, 3000)); // killed here: over the weekly threshold
const status = id === 'A-1' ? 'review' : 'waiting';
fs.writeFileSync(${JSON.stringify(notes)} + '/' + id + '.md', '# ' + id + ' — thing\\nRun: auto\\nStatus: ' + status + '\\nStep: 7 — finish\\nUpdated: 2026-12-26 03:00\\nLock: free\\n\\n## Decisions & assumptions\\n- ASSUMED: rounding? → 2 decimals — if instead none: change the formatter\\n\\n## Next\\n' + (status === 'waiting' ? 'WAITING: which currency?\\n' : ''));
e({ type: 'result', subtype: 'success', is_error: false, result: 'done ' + id, total_cost_usd: 1.25, num_turns: 30, session_id: 'sess-' + id });
`);
	fs.writeFileSync(path.join(repo, '.swf', 'config.json'), JSON.stringify({ tracker: { type: 'markdown' }, vcs: { type: 'github', repo: 'o/app' }, paths: { notes }, checks: { commands: { test: 'node -e 0' } }, night: { claude: fake, until: '23:59' } }));
	const run = (...a) => {
		try { return { ok: true, out: execFileSync('node', [bin, ...a], { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, SWF_STATE_DIR: tmp } }).trim() }; }
		catch (e) { return { ok: false, out: `${e.stdout}${e.stderr}`.trim() }; }
	};
	fs.mkdirSync(notes, { recursive: true });
	fs.writeFileSync(path.join(notes, 'Z-9.md'), `# Z-9 — by day\nStatus: in-progress\nStep: 4 — build\nUpdated: ${(() => { const d = new Date(), z = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`; })()}\nLock: free\n\n## Next\n`);
	expect(/queued Z-9, A-1, B-2, C-3/.test(run('night', 'add', 'Z-9', 'A-1', 'B-2', 'C-3').out), 'add: queued');
	expect(/nothing new/.test(run('night', 'add', 'A-1').out), 'add: no duplicates');
	expect(!run('night', 'add', '../x').ok, 'add: bad id refused');
	const r = run('night', 'run', '--until', '23:59');
	expect(r.ok, 'run: ' + r.out);
	const st = run('night', 'status').out;
	expect(/A-1 — ready/.test(st) && /claude --resume sess-A-1/.test(st), 'status: A-1 ready with its session: ' + st);
	expect(/B-2 — stopped by limit/.test(st), 'status: B-2 cut off by the weekly limit: ' + st);
	expect(/stopped by weekly limit 70% ≥ 65%/.test(st), 'status: stopped at the plan limit: ' + st);
	expect(/queue: empty/.test(st) && /C-3 — not started/.test(st), 'queue: the item not started leaves the queue and is listed: ' + st);
	const rep = JSON.parse(fs.readFileSync(path.join(notes, 'night', fs.readdirSync(path.join(notes, 'night')).find((f) => f.endsWith('.json'))), 'utf8'));
	expect(rep.items[1].cost === 1.25 && rep.limits.week.percent === 70 && rep.limits.week.resetsAt === 1900000000000 && rep.limits.five.percent === 13, 'report: cost and limits: ' + JSON.stringify(rep.limits));
	expect(/Z-9 — skipped: in progress/.test(st), 'busy item skipped: ' + st);
	const a1 = fs.readFileSync(path.join(notes, 'A-1.md'), 'utf8');
	expect(/## Night runs\n### .* — ready\ndone A-1/.test(a1), 'note A-1: the agent report kept: ' + a1);
	expect(rep.items[1].assumed === 1, 'report: assumptions counted');
	expect(rep.items.find((i) => i.id === 'A-1').doubt?.includes('in review but'), 'report: stop-check doubt on a review without a green check: ' + JSON.stringify(rep.items.find((i) => i.id === 'A-1').doubt));
	expect(/Session: sess-A-1/.test(a1.split('\n\n')[0]) && /\[night\] ready, \d+ min, session sess-A-1/.test(a1), 'note A-1: session and night log line: ' + a1);
	const b2 = fs.readFileSync(path.join(notes, 'B-2.md'), 'utf8');
	expect(/NIGHT RUN CUT OFF .*weekly limit 70% ≥ 65%.*\/task-continue B-2/.test(b2) && /Status: waiting/.test(b2), 'note B-2: written although the run was cut off, with where to continue: ' + b2);
	expect(/queue: empty/.test(run('night', 'remove', '--all').out), 'remove --all');
	const d = deadline('07:00', new Date(2026, 11, 26, 23, 0));
	expect(d.getDate() === 27 && d.getHours() === 7, 'deadline: 07:00 after 23:00 is tomorrow');
	expect(deadline('07:00', new Date(2026, 11, 27, 2, 0)).getDate() === 27, 'deadline: 07:00 after 02:00 is today');
	if (process.platform !== 'win32') expect(/30 23 \* \* \* .*night run --all .*# swf-night/.test(run('night', 'schedule', '--at', '23:30', '--dry-run').out), 'schedule: cron line');
} finally {
	fs.rmSync(tmp, { recursive: true, force: true });
}
if (fail.length) { console.error('FAIL night:\n- ' + fail.join('\n- ')); process.exit(1); }
console.log('ok night — queue, unattended run, outcomes, plan-limit stop, schedule');
