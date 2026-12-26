// Smoke test: generates every example config into a temp git repo and checks the output, then the CLI and dashboard.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

// Keep the dashboard registry out of the real ~/.swf.
process.env.SWF_STATE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'swf-state-'));
const home = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bin = path.join(home, 'bin', 'swf.mjs');
let failed = false;
for (const example of fs.readdirSync(path.join(home, 'examples'))) {
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'swf-smoke-'));
const run = (cmd, args) => execFileSync(cmd, args, { cwd: dir, encoding: 'utf8' });

run('git', ['init', '-q']);
fs.mkdirSync(path.join(dir, '.swf'), { recursive: true });
fs.cpSync(path.join(home, 'examples', example, 'config.json'), path.join(dir, '.swf', 'config.json'));

run('node', [bin, 'update']);
const second = run('node', [bin, 'update']);
const files = [];
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : files.push(path.join(d, e.name))));
['.claude', '.agents'].forEach((d) => fs.existsSync(path.join(dir, d)) && walk(path.join(dir, d)));

const fail = [];
for (const f of files) {
	const s = fs.readFileSync(f, 'utf8');
	if (/\{\{|\[object Object\]/.test(s)) fail.push(`unrendered/invalid text in ${path.relative(dir, f)}`);
}
if (!/0 written/.test(second)) fail.push('second update was not a no-op');
const cfg = JSON.parse(fs.readFileSync(path.join(home, 'examples', example, 'config.json'), 'utf8'));
if (cfg.agents.some((a) => a !== 'claude') && !files.some((f) => f.endsWith(path.join('.agents', 'skills', 'task', 'SKILL.md')))) fail.push('.agents/skills/task missing');
if (cfg.agents.includes('claude') && !files.some((f) => f.endsWith(path.join('.claude', 'agents', 'swf-implementer.md')))) fail.push('claude subagents missing');
if (cfg.vcs.type === 'local' && files.some((f) => /[/\\]pr[/\\]SKILL\.md$/.test(f))) fail.push('pr skill generated without a code host');
const task = fs.readFileSync(files.find((f) => /task[/\\]SKILL\.md$/.test(f)), 'utf8');
if (/Almanac|Focus|factory\.mjs/.test(files.map((f) => fs.readFileSync(f, 'utf8')).join('\n'))) fail.push('private names leaked into generated files');
if (!task.includes('swf.mjs check')) fail.push('task skill without swf check');
if (fail.length) { console.error(`${example}:\n` + fail.join('\n')); failed = true; }
else console.log(`ok ${example} — ${files.length} files`);
fs.rmSync(dir, { recursive: true, force: true });
}
if (failed) process.exit(1);

// Dashboard: notes → columns, transcripts → tokens per task, server only answers local hosts.
{
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'swf-dash-'));
	const proj = path.join(root, 'app');
	const notes = path.join(root, 'app-worktrees', '_coordination');
	const claude = path.join(root, 'claude-projects', '-x');
	fs.mkdirSync(path.join(proj, '.swf'), { recursive: true });
	fs.mkdirSync(notes, { recursive: true });
	fs.mkdirSync(claude, { recursive: true });
	execFileSync('git', ['init', '-q'], { cwd: proj });
	fs.writeFileSync(path.join(proj, '.swf', 'config.json'), JSON.stringify({ tracker: { type: 'markdown' }, vcs: { type: 'github', repo: 'o/app' }, paths: { worktrees: '../app-worktrees', notes: '../app-worktrees/_coordination' } }));
	process.env.CLAUDE_PROJECTS_DIR = path.join(root, 'claude-projects');
	execFileSync('node', [bin, 'update', '--project', proj], { encoding: 'utf8' });
	const stamp = (min) => { const d = new Date(Date.now() - min * 60000); const z = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`; }; // notes use local time
	const note = (id, status, step, extra = '') => `# ${id} — Task ${id}\nRun: task   Status: ${status}\nStep: ${step} — x   Updated: ${stamp(5)}   Agent: claude\nBranch: feature/${id}   Worktree: ../app-worktrees/${id}   Base: main\nLock: ${extra || 'free'}\n\n## Next\n${status === 'waiting' ? 'WAITING: Approve the plan?' : 'go on'}\n## Log\n- 11-19 10:00 [claude] step 1: ok\n`;
	fs.writeFileSync(path.join(notes, 'APP-1.md'), note('APP-1', 'waiting', 2));
	fs.writeFileSync(path.join(notes, 'APP-2.md'), note('APP-2', 'in-progress', 4, `claude ${stamp(2)}`));
	fs.writeFileSync(path.join(notes, 'APP-3.md'), note('APP-3', 'in-progress', 5, `antigravity ${stamp(90)}`));
	fs.writeFileSync(path.join(notes, 'APP-2.review-code.md'), 'VERDICT: PASS\n');
	const wt = path.join(root, 'app-worktrees', 'APP-2');
	const line = (id, cwd, gitBranch = 'feature/APP-2') => JSON.stringify({ type: 'assistant', timestamp: new Date().toISOString(), cwd, gitBranch, message: { id, model: 'm', usage: { input_tokens: 100, output_tokens: 50, cache_creation_input_tokens: 10, cache_read_input_tokens: 1000 } } });
	fs.writeFileSync(path.join(claude, 's.jsonl'), [line('a', wt), line('a', wt), line('b', proj, 'main')].join('\n') + '\n');
	const { buildState } = await import(path.join(home, 'bin', 'dashboard.mjs'));
	const st = buildState();
	const by = Object.fromEntries(st.tasks.map((t) => [t.id, t]));
	const fail = [];
	if (by['APP-1']?.col !== 'human' || by['APP-1'].waiting !== 'Approve the plan?') fail.push('waiting task not in human column');
	if (by['APP-2']?.col !== 'build' || !by['APP-2'].live) fail.push('live task not in build');
	if (!by['APP-3']?.stale) fail.push('stale lock not detected');
	if (by['APP-2']?.tokens.io !== 160 || by['APP-2'].tokens.cache !== 1000) fail.push(`task tokens wrong: ${JSON.stringify(by['APP-2']?.tokens)}`);
	if (st.totals.week.io !== 320) fail.push(`dedupe/total wrong: ${st.totals.week.io}`);
	if (!by['APP-2']?.files.includes('APP-2.review-code.md')) fail.push('review file not listed');
	const { startDashboard } = await import(path.join(home, 'bin', 'dashboard.mjs'));
	const server = startDashboard({ port: 43170, htmlFile: path.join(home, 'dashboard', 'index.html') });
	await new Promise((r) => server.once('listening', r));
	const get = (p, host) => new Promise((r) => http.get({ host: '127.0.0.1', port: 43170, path: p, headers: { host } }, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => r([res.statusCode, b])); }));
	const [okCode, body] = await get('/api/state', 'localhost:43170');
	if (okCode !== 200 || !JSON.parse(body).tasks.length) fail.push('state endpoint failed');
	if ((await get('/api/state', 'evil.example:43170'))[0] !== 403) fail.push('foreign host not rejected');
	if ((await get(`/api/file?project=${encodeURIComponent(fs.realpathSync(proj))}&name=..%2F..%2Fsecret.md`, 'localhost:43170'))[0] !== 404) fail.push('path traversal not rejected');
	const pkey = st.tasks[0].projectKey;
	const postA = (action, body, headers = {}) => fetch(`http://127.0.0.1:43170/api/action/${action}`, { method: 'POST', headers: { host: 'localhost:43170', origin: 'http://localhost:43170', 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
	if ((await postA('status', { project: pkey, id: 'APP-1', status: 'done' }, { origin: 'http://evil.example' })).status !== 403) fail.push('action from another origin not rejected');
	if ((await postA('status', { project: pkey, id: '../x', status: 'done' })).status !== 400) fail.push('bad id not rejected');
	if ((await postA('status', { project: pkey, id: 'APP-3', status: 'blocked' })).status !== 200 || !/Status: blocked/.test(fs.readFileSync(path.join(notes, 'APP-3.md'), 'utf8'))) fail.push('status action failed');
	if ((await postA('answer', { project: pkey, id: 'APP-1', text: 'Yes, go with plan B' })).status !== 200 || !/ANSWER \(.*\): Yes, go with plan B/.test(fs.readFileSync(path.join(notes, 'APP-1.md'), 'utf8'))) fail.push('answer action failed');
	if (!buildState().tasks.find((t) => t.id === 'APP-1')?.answered) fail.push('answered flag missing');
	server.close();
	// Notes as they look in real projects.
	fs.writeFileSync(path.join(notes, 'APP-4.md'), '# APP-4\nStep: done   Lock: free\nFiles: a.ts\n'); // no Status line
	fs.writeFileSync(path.join(notes, 'review-all-ux.md'), '# Review --all --only ux\n\n## ux\n1. [high] something\n'); // a report, not a task
	fs.writeFileSync(path.join(notes, 'APP-5.md'), note('APP-5', 'planning', 3)); // queued item of a multi run
	const g = (...a) => execFileSync('git', ['-C', proj, ...a], { encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@e', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@e' } });
	g('checkout', '-q', '-b', 'main'); g('commit', '-q', '--allow-empty', '-m', 'init');
	g('checkout', '-q', '-b', 'feature/APP-6'); g('commit', '-q', '--allow-empty', '-m', 'work');
	g('checkout', '-q', 'main'); g('merge', '-q', '--no-ff', 'feature/APP-6', '-m', 'Merge pull request #3 from me/feature/APP-6');
	fs.writeFileSync(path.join(notes, 'APP-6.md'), note('APP-6', 'in-progress', 6).replace('Base: main', 'Base: main'));
	// Azure DevOps squash: one commit "Merged PR 41: …", no branch name in it — found through the note's PR link
	g('commit', '-q', '--allow-empty', '-m', 'Merged PR 41: Add the empty state');
	const pr = (id, n) => note(id, 'review', 7).replace(/^Lock:/m, `PR: https://dev.azure.com/o/p/_git/r/pullrequest/${n}\nLock:`);
	fs.writeFileSync(path.join(notes, 'APP-7.md'), pr('APP-7', 41));
	fs.writeFileSync(path.join(notes, 'APP-8.md'), pr('APP-8', 42) + '\nSee predecessor https://dev.azure.com/o/p/_git/r/pullrequest/41\n'); // PR still open
	// step 7 finished an hour ago, lock free: waits for /pr, not "paused"
	fs.writeFileSync(path.join(notes, 'APP-9.md'), note('APP-9', 'in-progress', 7).replace(/Updated: \S+ \S+/, `Updated: ${stamp(60)}`));
	// a session that says which task it works on, run from the main checkout
	const at = new Date().toISOString();
	fs.writeFileSync(path.join(claude, 't.jsonl'), [
		JSON.stringify({ type: 'user', sessionId: 'S9', timestamp: at, cwd: proj, message: { role: 'user', content: '<command-name>/task-continue</command-name>\n<command-args>APP-5</command-args>' } }),
		JSON.stringify({ type: 'assistant', sessionId: 'S9', timestamp: at, cwd: proj, gitBranch: 'main', message: { id: 'c', model: 'm', usage: { input_tokens: 70, output_tokens: 30 } } }),
	].join('\n') + '\n');
	const st2 = buildState();
	const by2 = Object.fromEntries(st2.tasks.map((t) => [t.id, t]));
	if (by2['APP-4']?.col !== 'done') fail.push(`note with "Step: done" and no Status not done: ${by2['APP-4']?.col}`);
	if (by2['review-all-ux']) fail.push('a review report shown as a task');
	if (by2['APP-5']?.col !== 'plan') fail.push(`planning item not in plan: ${by2['APP-5']?.col}`);
	if (!(by2['APP-6']?.merged && by2['APP-6'].col === 'done')) fail.push('merged branch not detected');
	if (!(by2['APP-7']?.merged && by2['APP-7'].col === 'done')) fail.push(`ADO squash merge not detected: ${by2['APP-7']?.col}`);
	if (by2['APP-8']?.col !== 'review' || by2['APP-8'].merged) fail.push(`open PR not in review (or closed by a predecessor link): ${by2['APP-8']?.col}`);
	if (by2['APP-9']?.col !== 'finish') fail.push(`finished step 7 not in finish: ${by2['APP-9']?.col}`);
	if (by2['APP-5']?.tokens.io !== 100) fail.push(`session-marked tokens wrong: ${by2['APP-5']?.tokens.io}`);
	const fx = (...a) => execFileSync('node', [bin, ...a, '--project', proj], { encoding: 'utf8' });
	fx('note', 'APP-5', '--status', 'in-progress', '--step', '4 — build');
	const n5 = fs.readFileSync(path.join(notes, 'APP-5.md'), 'utf8');
	if (!/Status: in-progress/.test(n5) || !/Step: 4 — build/.test(n5) || !/^Run: task/m.test(n5)) fail.push('swf note did not set fields: ' + n5.split('\n').slice(0, 4).join(' | '));
	fx('note', 'APP-5', '--status', 'review', '--pr', 'https://github.com/o/r/pull/9');
	const n5r = fs.readFileSync(path.join(notes, 'APP-5.md'), 'utf8');
	if (!/^PR: https:\/\/github.com\/o\/r\/pull\/9$/m.test(n5r) || !/Lock: free/.test(n5r) || !/Status: review/.test(n5r)) fail.push('swf note --pr did not set PR / free the lock: ' + n5r.split('\n').slice(0, 6).join(' | '));
	const sync = fx('notes', 'sync');
	if (!/closed APP-7/.test(sync) || /APP-8/.test(sync)) fail.push('notes sync ADO: ' + sync);
	if (!/closed APP-6/.test(sync) || !/Status: done/.test(fs.readFileSync(path.join(notes, 'APP-6.md'), 'utf8'))) fail.push('notes sync did not close the merged note: ' + sync);
	// Antigravity writes header fields separated by one space, with a blank line after the title.
	fs.writeFileSync(path.join(notes, 'APP-10.md'), `# APP-10 — Night item\n\nRun: auto Status: review\nStep: 7 — finish Updated: ${stamp(5)} Agent: claude (auto)\nBranch: feature/APP-10 Worktree: ../app-worktrees/APP-10 Base: main\nLock: free\n\n## Rejected\n- trim emails — rejected: whitespace case passes\n## Review first\n- Hardest to undo: none\n- Not checked: SSO\n\n## Next\nmorning: visual check\n`);
	const { setNoteFields } = await import(path.join(home, 'bin', 'dashboard.mjs'));
	setNoteFields(path.join(notes, 'APP-10.md'), { fields: { Session: 'NIGHT1' } });
	const n10 = fs.readFileSync(path.join(notes, 'APP-10.md'), 'utf8').split('\n');
	if (n10[1] !== '' || n10.indexOf('Session: NIGHT1') !== 6) fail.push('new header field not placed after the fields: ' + n10.slice(0, 8).join(' | '));
	fs.writeFileSync(path.join(notes, '12345.md'), note('12345', 'in-progress', 4));
	fs.writeFileSync(path.join(claude, 'u.jsonl'), [
		JSON.stringify({ type: 'assistant', sessionId: 'NIGHT1', timestamp: at, cwd: proj, gitBranch: 'main', message: { id: 'n1', model: 'm', usage: { input_tokens: 7, output_tokens: 3 } } }),
		JSON.stringify({ type: 'user', sessionId: 'S12', timestamp: at, cwd: proj, message: { role: 'user', content: '<command-name>/task</command-name>\n<command-args>12345</command-args>' } }),
		JSON.stringify({ type: 'assistant', sessionId: 'S12', timestamp: at, cwd: proj, gitBranch: 'main', message: { id: 'n2', model: 'm', usage: { input_tokens: 20, output_tokens: 5 } } }),
	].join('\n') + '\n');
	const by3 = Object.fromEntries(buildState().tasks.map((t) => [t.id, t]));
	if (by3['APP-10']?.branch !== 'feature/APP-10' || by3['APP-10'].worktree !== '../app-worktrees/APP-10') fail.push(`single-space header fields: ${by3['APP-10']?.branch} / ${by3['APP-10']?.worktree}`);
	if (by3['APP-10']?.reviewFirst?.length !== 2 || by3['APP-10'].rejected !== 1) fail.push(`review first / rejected not parsed: ${JSON.stringify(by3['APP-10']?.reviewFirst)} ${by3['APP-10']?.rejected}`);
	if (by3['APP-10']?.col !== 'ready') fail.push(`review without a PR not in ready: ${by3['APP-10']?.col}`);
	if (by3['APP-10']?.tokens.io !== 10) fail.push(`night session tokens: ${by3['APP-10']?.tokens.io}`);
	if (by3['12345']?.tokens.io !== 25) fail.push(`numeric ID tokens: ${by3['12345']?.tokens.io}`);
	if (fail.length) { console.error('dashboard:\n' + fail.join('\n')); process.exitCode = 1; }
	else console.log(`ok dashboard — ${st.tasks.length} tasks`);
	fs.rmSync(root, { recursive: true, force: true });
}

// map, check, today, browser-auth
{
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'swf-cli-'));
	const proj = path.join(root, 'cli');
	const notes = path.join(root, 'cli-worktrees', '_coordination');
	fs.mkdirSync(path.join(proj, '.swf'), { recursive: true });
	fs.mkdirSync(path.join(proj, 'src'), { recursive: true });
	fs.mkdirSync(notes, { recursive: true });
	const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@e', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@e' };
	const g = (...a) => execFileSync('git', ['-C', proj, ...a], { encoding: 'utf8', env });
	g('init', '-q'); g('config', 'user.email', 't@e');
	// a trailing `| tail` must not hide the failing exit code
	const build = `node -e "process.exit(require('fs').existsSync('fail') ? 1 : 0)" 2>&1 | tail -n 5`;
	fs.writeFileSync(path.join(proj, '.swf', 'config.json'), JSON.stringify({ name: 'cli', tracker: { type: 'markdown' }, vcs: { type: 'github', repo: 'o/cli' }, paths: { worktrees: '../cli-worktrees', notes: '../cli-worktrees/_coordination' }, checks: { build, test: 'node -e "console.log(1)"', format: '', extra: [] } }));
	fs.writeFileSync(path.join(proj, 'src', 'a.js'), 'export const a = 1;\n');
	g('add', '-A'); g('commit', '-q', '-m', 'feat: first');
	const fx = (...a) => { try { return { code: 0, out: execFileSync('node', [bin, ...a, '--project', proj], { encoding: 'utf8', cwd: proj, env, stdio: ['ignore', 'pipe', 'pipe'] }) }; } catch (e) { return { code: e.status, out: `${e.stdout}${e.stderr}` }; } };
	fx('update');
	const fail = [];
	// map
	if (!/^missing/.test(fx('map', 'status').out)) fail.push('map: missing not reported');
	const md = path.join(proj, '.swf', 'map');
	fs.mkdirSync(path.join(md, 'modules'), { recursive: true });
	fs.writeFileSync(path.join(md, 'map.json'), JSON.stringify({ modules: [{ name: 'core', paths: ['src/**'] }], ignore: ['.swf/**'] }));
	fs.writeFileSync(path.join(md, 'overview.md'), '# cli — map\n');
	fs.writeFileSync(path.join(md, 'modules', 'core.md'), '# core\n');
	if (!/map stamped/.test(fx('map', 'stamp').out)) fail.push('map: stamp failed');
	if (!/^fresh/.test(fx('map', 'status').out)) fail.push('map: not fresh after stamp');
	fs.writeFileSync(path.join(proj, 'src', 'b.js'), 'export const b = 2;\n');
	g('add', '-A'); g('commit', '-q', '-m', 'feat: second');
	if (!/^stale: core; 0 file/.test(fx('map', 'status').out)) fail.push('map: stale module not reported: ' + fx('map', 'status').out);
	// check
	fs.writeFileSync(path.join(notes, 'CLI-1.md'), '# CLI-1 — Add b\nRun: task   Status: in-progress\nStep: 6 — verify   Updated: 2026-01-01 10:00   Agent: claude\nBranch: main   Worktree: -   Base: main\nLock: free\n');
	let r = fx('check', 'CLI-1', '--path', proj);
	if (r.code !== 0 || !/^PASS — build, test/.test(r.out)) fail.push('check: pass expected: ' + r.out);
	if (!/cached/.test(fx('check', 'CLI-1', '--path', proj).out)) fail.push('check: second run not cached');
	fs.writeFileSync(path.join(proj, 'fail'), 'x');
	r = fx('check', 'CLI-1', '--path', proj);
	if (r.code !== 1 || !/FAIL build/.test(r.out) || !/skip test/.test(r.out)) fail.push('check: failing build (behind | tail) not caught: ' + r.out);
	if (!fs.existsSync(path.join(notes, 'CLI-1.check.md'))) fail.push('check: report not written');
	fs.rmSync(path.join(proj, 'fail'));
	// today
	const today = execFileSync('node', [bin, 'today', '--project', proj], { encoding: 'utf8', cwd: proj, env });
	if (!/## cli/.test(today) || !/feat: second/.test(today)) fail.push('today: commits missing:\n' + today);
	fs.writeFileSync(path.join(notes, 'CLI-2.md'), '# CLI-2 — Fix c\nRun: task   Status: waiting\nStep: 2 — plan   Updated: 2026-01-01 10:00   Agent: claude\nBranch: md/CLI-2   Worktree: -   Base: main\nLock: free\n\n## Next\nWAITING: Which colour?\n');
	if (!/CLI-2 — Fix c — Which colour\?/.test(execFileSync('node', [bin, 'today', '--project', proj], { encoding: 'utf8', cwd: proj, env }))) fail.push('today: waiting item missing');
	// browser-auth stays outside the repository
	const auth = fx('browser-auth').out;
	if (!auth.includes(path.join(process.env.SWF_STATE_DIR, 'auth').split(path.sep).join('/')) || !/none yet/.test(auth)) fail.push('browser-auth: ' + auth);
	if (fail.length) { console.error('cli:\n' + fail.join('\n')); process.exitCode = 1; }
	else console.log('ok cli — map, check, today, browser-auth');
	fs.rmSync(root, { recursive: true, force: true });
}
// described checks (placeholders) are not run by the script
{
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'swf-desc-'));
	execFileSync('git', ['init', '-q'], { cwd: root });
	fs.mkdirSync(path.join(root, '.swf'));
	fs.writeFileSync(path.join(root, '.swf', 'config.json'), JSON.stringify({ tracker: { type: 'markdown' }, vcs: { type: 'github', repo: 'o/d' }, checks: { build: 'dotnet build <worktree>/App.slnx -v q', test: 'npm test (in each touched project)', format: '', extra: [] } }));
	let out = '', code = 0;
	try { out = execFileSync('node', [bin, 'check', '--project', root], { encoding: 'utf8', cwd: root }); } catch (e) { out = e.stdout; code = e.status; }
	if (code !== 2 || !/no runnable checks — checks.build \/ test describe/.test(out)) { console.error('described checks: ' + code + ' ' + out); process.exitCode = 1; }
	else console.log('ok described checks');
	fs.rmSync(root, { recursive: true, force: true });
}
