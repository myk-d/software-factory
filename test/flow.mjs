// Flow test: worktree, track, the review gate and auto, on a temp git repo.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const home = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const bin = path.join(home, 'bin', 'swf.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-'));
const fail = [];
const expect = (ok, what) => ok || fail.push(what);
try {
	const repo = path.join(tmp, 'app');
	fs.mkdirSync(path.join(repo, '.swf'), { recursive: true });
	fs.writeFileSync(path.join(tmp, 'check.js'), "const f = require('fs'); if (f.existsSync('envfail')) { console.error('Error: connect ECONNREFUSED 127.0.0.1:5432'); process.exit(1); } process.exit(f.existsSync('broken') ? 1 : 0);\n");
	const g = (...a) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8' });
	g('init', '-q', '-b', 'main');
	g('config', 'user.name', 'Jane Roe');
	g('config', 'user.email', 'j@example.com');
	fs.writeFileSync(path.join(repo, '.swf', 'config.json'), JSON.stringify({ ...{ tracker: { type: 'markdown' }, vcs: { type: 'github', repo: 'o/app' } }, checks: { commands: { test: `node "${path.join(tmp, 'check.js')}"` } }, copyIgnored: ['.env'] }));
	fs.writeFileSync(path.join(repo, '.gitignore'), '.env\n');
	fs.writeFileSync(path.join(repo, '.env'), 'X=1');
	g('add', '.');
	g('commit', '-qm', 'init');
	const run = (...a) => {
		try { return { ok: true, out: execFileSync('node', [bin, ...a], { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, FACTORY_STATE_DIR: tmp, SWF_STATE_DIR: tmp } }).trim() }; }
		catch (e) { return { ok: false, out: `${e.stdout}${e.stderr}`.trim() }; }
	};
	const notes = path.join(tmp, 'app-worktrees', '_swf');
	fs.mkdirSync(notes, { recursive: true });
	const note = path.join(notes, 'T-1.md');
	fs.writeFileSync(note, '# T-1 — Add a button\nRun: task\nStatus: planning\nStep: 2 — plan\nUpdated: 2026-12-13 10:00\nLock: free\n\n## Summary\nx\n\n## Open questions\n\n## Next\n');

	expect(/^quick/.test(run('track', 'T-1', '--files', 'src/a.ts,src/b.ts').out), 'track: two plain files → quick');
	fs.writeFileSync(path.join(tmp, 'item.txt'), 'Add a database migration and an auth permission for payments');
	expect(/^full/.test(run('track', 'T-2', '--files', 'src/a.ts', '--text-file', path.join(tmp, 'item.txt')).out), 'track: risky words → full');
	expect(/^standard/.test(run('track', 'T-3', '--files', 'db/migrations/1.sql').out), 'track: a migration file → standard');

	const w = run('worktree', 'T-1', '--slug', 'Add a big Button', '--base', 'main');
	const wt = path.join(tmp, 'app-worktrees', 'T-1');
	expect(w.ok && /branch: jr\/T-1-add-a-big-button/.test(w.out), 'worktree: branch from the pattern: ' + w.out);
	expect(fs.existsSync(path.join(wt, '.env')) && /1 file\(s\) copied/.test(w.out), 'worktree: local config copied');
	expect(/reused worktree/.test(run('worktree', 'T-1').out), 'worktree: second call reuses');
	const head = fs.readFileSync(note, 'utf8').split('\n\n')[0];
	expect(/Track: quick/.test(head) && /Branch: jr\/T-1/.test(head) && /Worktree: /.test(head) && /Status: in-progress/.test(head), 'note header: track, branch, worktree, status: ' + head.replace(/\n/g, ' | '));

	expect(!run('note', 'T-1', '--status', 'review').ok, 'gate: review refused before any check');
	expect(run('check', 'T-1').ok, 'check: green');
	expect(run('note', 'T-1', '--status', 'review').ok, 'gate: review allowed after a green check');
	run('note', 'T-1', '--status', 'in-progress');
	fs.writeFileSync(path.join(wt, 'more.txt'), 'y');
	expect(/code changed/.test(run('note', 'T-1', '--status', 'review').out), 'gate: review refused after the code changed');
	fs.writeFileSync(path.join(wt, 'broken'), '');
	expect(!run('check', 'T-1').ok && !run('note', 'T-1', '--status', 'review').ok, 'gate: red check blocks review');
	fs.rmSync(path.join(wt, 'broken'));

	expect(/^ok/.test(run('auto', 'T-1').out), 'auto: quick item with runnable checks → ok: ' + run('auto', 'T-1').out);
	fs.writeFileSync(path.join(notes, 'T-1.questions.md'), '# Questions\n## Blocking — x\n1. What happens to old data?\n## To clarify\n');
	expect(/blocking/.test(run('auto', 'T-1').out), 'auto: blocking BA questions → no');
	expect(/no track/.test(run('auto', 'T-9').out + (fs.writeFileSync(path.join(notes, 'T-9.md'), '# T-9 — x\nStatus: planning\n\n## Next\n'), run('auto', 'T-9').out)), 'auto: no track → no');

	// guard: deny rules in .claude/settings.local.json, the user's own rules untouched
	const settings = path.join(repo, '.claude', 'settings.local.json');
	fs.mkdirSync(path.dirname(settings), { recursive: true });
	fs.writeFileSync(settings, JSON.stringify({ permissions: { deny: ['Bash(rm -rf *)'], allow: ['Bash(npm test)'] } }));
	expect(run('update').ok, 'update runs');
	let deny = JSON.parse(fs.readFileSync(settings, 'utf8')).permissions.deny;
	expect(deny.includes('Bash(rm -rf *)') && deny.includes('Bash(gh pr merge *)') && deny.includes('Bash(git push * main)') && deny.includes('Read(./.env)'), 'guard: rules added, own rule kept: ' + deny.join(' '));
	const cfgFile = path.join(repo, '.swf', 'config.json');
	fs.writeFileSync(cfgFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(cfgFile, 'utf8')), guard: { enabled: false } }));
	run('update');
	deny = JSON.parse(fs.readFileSync(settings, 'utf8')).permissions.deny ?? [];
	expect(deny.length === 1 && deny[0] === 'Bash(rm -rf *)', 'guard: disabling removes only our rules: ' + deny.join(' '));

	// review stamp: current until the code changes
	fs.writeFileSync(path.join(notes, 'T-1.review-code.md'), '# Review T-1 — code\nVerdict: PASS\n');
	expect(/^none/.test(run('review', 'T-2').out), 'review: none for an item without reviews');
	run('review', 'T-1', 'stamp');
	expect(/^current/.test(run('review', 'T-1').out), 'review: current after stamp');
	fs.writeFileSync(path.join(wt, 'after-review.txt'), 'z');
	expect(/^stale/.test(run('review', 'T-1').out), 'review: stale after a code change');

	// the same failure twice after a code change
	fs.writeFileSync(path.join(wt, 'broken'), '');
	run('check', 'T-1');
	fs.writeFileSync(path.join(wt, 'attempt.txt'), '1');
	expect(/SAME FAILURE/.test(run('check', 'T-1').out), 'check: same failure is called out');
	fs.rmSync(path.join(wt, 'broken'));

	// a green run after failures keeps them on record
	expect(/Recovered after \d+ failed run/.test(run('check', 'T-1').out), 'check: recovery after failures is named');
	expect(/## History\n- .* FAIL test/.test(fs.readFileSync(path.join(notes, 'T-1.check.md'), 'utf8')), 'check: history kept in the report');

	// scoped rules
	fs.mkdirSync(path.join(repo, 'rules'), { recursive: true });
	fs.writeFileSync(path.join(repo, 'rules', 'api.mdc'), '---\ndescription: Every API route checks access and logs mutations.\nglobs: "src/api/**,server/routes/**"\nalwaysApply: false\n---\nbody\n');
	fs.writeFileSync(path.join(repo, 'rules', 'pr.md'), '---\ndescription: Keep files under 1000 lines or say why.\nalwaysApply: true\n---\n');
	let rr = run('rules', '--files', 'src/api/users.ts');
	expect(/rules\/api\.mdc — Every API route/.test(rr.out) && /\[always\]/.test(rr.out), 'rules: matching and always rules: ' + rr.out);
	rr = run('rules', '--files', 'docs/x.md');
	expect(!/api\.mdc/.test(rr.out) && /pr\.md/.test(rr.out), 'rules: unrelated file gets only the always rule: ' + rr.out);

	// stop check
	fs.writeFileSync(path.join(notes, 'T-7.md'), '# T-7 — x\nStatus: waiting\nStep: 2 — plan\nUpdated: 2026-12-26 10:00\nLock: free\n\n## Next\nsomething\n');
	expect(/^doubt — waiting, but Next has no WAITING/.test(run('stop-check', 'T-7').out), 'stop-check: parked without a question');
	fs.writeFileSync(path.join(notes, 'T-7.md'), '# T-7 — x\nStatus: waiting\nStep: 2 — plan\nUpdated: 2026-12-26 10:00\nLock: free\n\n## Next\nWAITING: which unit?\n');
	expect(/^ok/.test(run('stop-check', 'T-7').out), 'stop-check: parked with a question is ok');

	// a failure of the setup, not of the code
	fs.writeFileSync(path.join(wt, 'envfail'), '');
	const envRun = run('check', 'T-1').out;
	expect(/FAIL \(environment\)/.test(envRun) && /ENVIRONMENT, not the code \(test: a service is not running\)/.test(envRun), 'check: environment failure named: ' + envRun);
	fs.writeFileSync(path.join(wt, 'attempt2.txt'), '1');
	expect(!/SAME FAILURE/.test(run('check', 'T-1').out), 'check: environment failures are not SAME FAILURE');
	fs.rmSync(path.join(wt, 'envfail'));

	// reconcile: the note vs git
	fs.writeFileSync(note, fs.readFileSync(note, 'utf8').replace(/Updated: \S+ \S+/, 'Updated: 2026-01-01 00:00'));
	execFileSync('git', ['-C', wt, 'add', 'more.txt'], { encoding: 'utf8' });
	execFileSync('git', ['-C', wt, '-c', 'user.name=Other', '-c', 'user.email=o@e', 'commit', '-qm', 'by hand'], { encoding: 'utf8' });
	const rec = run('reconcile', 'T-1').out;
	expect(/commit\(s\) after the note's last checkpoint/.test(rec) && /uncommitted changes/.test(rec) && /remote: branch not pushed/.test(rec), 'reconcile: ' + rec);

	// an autonomous item in review must say what to check first
	fs.writeFileSync(path.join(notes, 'T-8.md'), '# T-8 — x\nRun: auto   Status: review\nStep: 7 — finish   Updated: 2026-12-26 10:00\nLock: free\n\n## Next\nmorning\n');
	expect(/Review first/.test(run('stop-check', 'T-8').out), 'stop-check: auto item in review without Review first');

	// friction notes
	expect(run('feedback', 'check', 'timed', 'out', 'on', 'a', 'cold', 'npm', 'cache', '--item', 'T-1').ok, 'feedback: noted');
	expect(/cold npm cache/.test(run('feedback').out), 'feedback: listed');
	expect(!run('feedback', 'token=abcdef123456').ok, 'feedback: secret refused');
} finally {
	fs.rmSync(tmp, { recursive: true, force: true });
}
if (fail.length) { console.error('FAIL flow:\n  ' + fail.join('\n  ')); process.exit(1); }
console.log('ok flow — worktree, track, review gate, auto, guard, review stamp, same failure, failure history, rules, stop-check, feedback, environment failures, reconcile, review first');
