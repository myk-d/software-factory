#!/usr/bin/env node
// swf (software-factory) — installs and updates agent skills in a project from .swf/config.json.
// No dependencies. Node >= 18. Works on Linux, macOS and Windows.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as night from './night.mjs';
import { readTimeline, durations } from './timeline.mjs';
import { registerProject, startDashboard, ensureDashboard, parseNote, isMerged, setNoteFields, NOTE_STATUSES as STATUSES, FREEING, buildToday, STATE_DIR } from './dashboard.mjs';

const HOME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BIN = path.join(HOME, 'bin', 'swf.mjs');
const CLI = 'swf';
const VERSION = JSON.parse(fs.readFileSync(path.join(HOME, 'package.json'), 'utf8')).version;

// Claude Code gets skills and subagents; every other agent reads the shared Agent Skills folder (.agents/skills)
// and runs the skills inline, without subagents.
const TARGETS = {
	claude: { skills: '.claude/skills', agents: '.claude/agents' },
	codex: { skills: '.agents/skills', agents: null },
	gemini: { skills: '.agents/skills', agents: null },
	antigravity: { skills: '.agents/skills', agents: null },
	cursor: { skills: '.agents/skills', agents: null },
	copilot: { skills: '.agents/skills', agents: null },
};
const GLOBAL_SKILL_DIRS = [
	{ dir: '~/.claude/skills', always: true },
	{ dir: '~/.codex/skills', parent: '~/.codex' },
	{ dir: '~/.gemini/skills', parent: '~/.gemini' },
	{ dir: '~/.cursor/skills', parent: '~/.cursor' },
	{ dir: '~/.copilot/skills', parent: '~/.copilot' },
];
const PORT = 4327;
const DOC_FILES = { tests: 'tests.md', visualCheck: 'visual-check.md', reviewChecklist: 'review-checklist.md', prRules: 'pr-rules.md' };

// ---------- utils ----------
const expand = (p) => (p.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : p);
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const exists = (f) => fs.existsSync(f);
const write = (f, s) => (fs.mkdirSync(path.dirname(f), { recursive: true }), fs.writeFileSync(f, s));
const die = (msg) => (console.error(`swf: ${msg}`), process.exit(1));
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const merge = (a, b) => {
	if (!isObj(a) || !isObj(b)) return b === undefined ? a : b;
	const out = { ...a };
	for (const [k, v] of Object.entries(b)) out[k] = merge(a[k], v);
	return out;
};
const get = (obj, key) => (key === '.' ? (obj && '.' in obj ? obj['.'] : obj) : key.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj));
const truthy = (v) => (Array.isArray(v) ? v.length > 0 : isObj(v) ? v.enabled !== false && Object.keys(v).length > 0 : !!v);
const fmt = (v) => (Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? `\`${x}\`` : JSON.stringify(x))).join(', ') : v ?? '');

// ---------- template renderer ----------
// {{a.b}}  value (arrays -> `x`, `y`)      {{#a}}..{{/a}} if truthy     {{^a}}..{{/a}} if falsy
// {{#each a}}..{{.}} / {{field}}..{{/each}} loop     {{> tracker/name}} partial from adapters/<tracker.type>/name.md
function render(tpl, ctx, root = ctx, depth = 0) {
	if (depth > 20) throw new Error('template nesting too deep');
	tpl = tpl.replace(/\{\{>\s*([\w./-]+)\s*\}\}/g, (_, name) => {
		const f = path.join(HOME, 'core', `${name}.md`);
		if (!exists(f)) throw new Error(`partial not found: ${name} (${f})`);
		return render(fs.readFileSync(f, 'utf8'), ctx, root, depth + 1);
	});
	tpl = tpl.replace(/\{\{#each ([\w.]+)\}\}([\s\S]*?)\{\{\/each\}\}/g, (_, key, body) =>
		(get(ctx, key) ?? get(root, key) ?? [])
			.map((item) => render(body, isObj(item) ? { ...root, ...item, '.': item } : { ...root, '.': item }, root, depth + 1))
			.join(''),
	);
	tpl = tpl.replace(/\{\{([#^])([\w.]+)\}\}([\s\S]*?)\{\{\/\2\}\}/g, (_, op, key, body) => {
		const v = get(ctx, key) ?? get(root, key);
		return (op === '#') === truthy(v) ? render(body, ctx, root, depth + 1) : '';
	});
	return tpl.replace(/\{\{([\w.]+)\}\}/g, (m, key) => {
		const v = get(ctx, key) ?? get(root, key);
		if (v === undefined) throw new Error(`missing config value: ${key}`);
		return fmt(v);
	});
}

// ---------- project ----------
function projectRoot(dir) {
	try {
		return execFileSync('git', ['-C', dir, 'rev-parse', '--show-toplevel'], { windowsHide: true, encoding: 'utf8' }).trim();
	} catch {
		return path.resolve(dir);
	}
}
function gitCommonDir(root) {
	try {
		return path.resolve(root, execFileSync('git', ['-C', root, 'rev-parse', '--git-common-dir'], { windowsHide: true, encoding: 'utf8' }).trim());
	} catch {
		return null;
	}
}
const TRACKER_LABELS = { github: 'GitHub Issues', jira: 'Jira', azure: 'Azure DevOps', gitlab: 'GitLab Issues', markdown: 'markdown tasks' };
const VCS_LABELS = { github: 'GitHub', azure: 'Azure DevOps', gitlab: 'GitLab', local: 'local git' };
const DEFAULTS = () => readJson(path.join(HOME, 'core', 'defaults.json'));
const MANIFEST = () => readJson(path.join(HOME, 'core', 'manifest.json'));
export const TRACKERS = () => fs.readdirSync(path.join(HOME, 'adapters', 'tracker')).map((f) => f.replace(/\.md$/, ''));
export const VCSES = () => fs.readdirSync(path.join(HOME, 'adapters', 'vcs')).map((f) => f.replace(/\.md$/, ''));
function loadConfig(root) {
	const f = path.join(root, '.swf', 'config.json');
	if (!exists(f)) die(`no ${f}. Run the swf-setup skill in this project (or \`swf init\`).`);
	const cfg = merge(DEFAULTS(), readJson(f));
	if (!TRACKERS().includes(cfg.tracker?.type)) die(`tracker.type "${cfg.tracker?.type}" — one of ${TRACKERS().join(', ')}`);
	if (!VCSES().includes(cfg.vcs?.type)) die(`vcs.type "${cfg.vcs?.type}" — one of ${VCSES().join(', ')}`);
	for (const t of cfg.agents ?? []) if (!TARGETS[t]) die(`unknown agent "${t}" — one of ${Object.keys(TARGETS).join(', ')}`);
	cfg.swfBin = BIN.split(path.sep).join('/');
	cfg.swfVersion = VERSION;
	cfg.vcs.pr = cfg.vcs.type !== 'local';
	cfg.tracker.label ||= TRACKER_LABELS[cfg.tracker.type] ?? cfg.tracker.type;
	cfg.vcs.label ||= VCS_LABELS[cfg.vcs.type] ?? cfg.vcs.type;
	if (cfg.vcs.type === 'local') cfg.git.worktrees = false;
	cfg.scope.whole = !cfg.scope.editable?.length;
	if (cfg.scope.whole) cfg.scope.editable = ['**'];
	return { cfg, manifest: MANIFEST() };
}

function docSource(cfg, root, key) {
	const local = cfg.docs?.[key];
	if (local && exists(path.join(root, local))) return path.join(root, local);
	return path.join(HOME, 'core', 'shared', DOC_FILES[key]);
}

// Builds the list of files to generate: { rel, content }
function plan(root) {
	const { cfg, manifest } = loadConfig(root);
	const gd = gitCommonDir(root);
	const repoName = path.basename(gd && path.basename(gd) === '.git' ? path.dirname(gd) : root);
	cfg.paths = Object.fromEntries(Object.entries(cfg.paths ?? {}).map(([k, v]) => [k, String(v).replaceAll('{repo}', repoName)]));
	const out = [];
	const seen = new Set();
	const banner = (s) => s.replace(/^(---\n[\s\S]*?\n---\n)/, `$1<!-- generated by software-factory ${VERSION} from .swf/config.json — edit the config, not this file -->\n`);
	const push = (rel, content) => { if (!seen.has(rel)) { seen.add(rel); out.push({ rel, content }); } };
	const skills = manifest.skills.filter((s) => !(manifest.needsPr ?? []).includes(s) || cfg.vcs.pr);
	for (const agent of cfg.agents ?? ['claude']) {
		const t = TARGETS[agent];
		const ctx = { ...cfg, agent, subagents: !!t.agents };
		for (const name of skills) {
			const srcDir = path.join(HOME, 'core', 'skills', name);
			for (const f of fs.readdirSync(srcDir)) {
				const body = render(fs.readFileSync(path.join(srcDir, f), 'utf8'), ctx);
				push(`${t.skills}/${name}/${f}`, f === 'SKILL.md' ? banner(body) : body);
			}
			for (const extra of manifest.files[name] ?? []) {
				const [kind, key] = extra.split(':');
				if (kind === 'doc') push(`${t.skills}/${name}/${DOC_FILES[key]}`, fs.readFileSync(docSource(cfg, root, key), 'utf8'));
				else if (kind === 'shared') push(`${t.skills}/${name}/${key}.md`, render(fs.readFileSync(path.join(HOME, 'core', 'shared', `${key}.md`), 'utf8'), ctx));
				else if (kind === 'tracker') push(`${t.skills}/${name}/tracker.md`, render(fs.readFileSync(path.join(HOME, 'adapters', 'tracker', `${cfg.tracker.type}.md`), 'utf8'), ctx));
				else if (kind === 'vcs') push(`${t.skills}/${name}/vcs.md`, render(fs.readFileSync(path.join(HOME, 'adapters', 'vcs', `${cfg.vcs.type}.md`), 'utf8'), ctx));
			}
		}
		if (t.agents)
			for (const a of manifest.agents) push(`${t.agents}/${a}.md`, banner(render(fs.readFileSync(path.join(HOME, 'core', 'agents', `${a}.md`), 'utf8'), ctx)));
	}
	return { cfg, out };
}

// ---------- commands ----------
function cmdUpdate(args) {
	const root = projectRoot(args.project ?? process.cwd());
	const { cfg, out } = plan(root);
	const mf = path.join(root, '.swf', 'manifest.json');
	const manifest = exists(mf) ? readJson(mf) : { files: {} };
	const next = { swf: VERSION, generated: new Date().toISOString(), files: {} };
	let written = 0, kept = 0, same = 0;
	for (const { rel, content } of out) {
		const abs = path.join(root, rel);
		const h = sha(content);
		next.files[rel] = h;
		if (exists(abs)) {
			const cur = sha(fs.readFileSync(abs, 'utf8'));
			if (cur === h) { same++; continue; }
			const ours = manifest.files[rel] === cur;
			if (!ours && !args.force) {
				console.log(`  keep   ${rel}  (changed by hand or not generated by swf; --force to overwrite)`);
				next.files[rel] = manifest.files[rel] ?? cur;
				kept++;
				continue;
			}
		}
		if (!args['dry-run']) write(abs, content);
		console.log(`  write  ${rel}`);
		written++;
	}
	// files we generated before but no longer generate
	for (const rel of Object.keys(manifest.files)) {
		if (next.files[rel] || !exists(path.join(root, rel))) continue;
		const cur = sha(fs.readFileSync(path.join(root, rel), 'utf8'));
		if (cur === manifest.files[rel] && !args['dry-run']) { fs.rmSync(path.join(root, rel)); console.log(`  remove ${rel}`); }
	}
	next.guard = applyGuard(root, cfg, manifest.guard ?? [], !!args['dry-run']);
	if (!args['dry-run']) {
		write(mf, JSON.stringify(next, null, '\t') + '\n');
		if (cfg.git?.excludeFiles !== false) addExcludes(root, out.map((o) => o.rel).concat(next.guard.length ? ['.claude/settings.local.json'] : []));
		register(root, cfg);
	}
	console.log(`swf ${VERSION}: ${written} written, ${same} unchanged, ${kept} kept${args['dry-run'] ? ' (dry run)' : ''}`);
}

// Remembers the project for `swf dashboard` (~/.swf/projects.json). Paths are resolved from the main checkout.
function register(root, cfg) {
	const gd = gitCommonDir(root);
	const main = gd && path.basename(gd) === '.git' ? path.dirname(gd) : root;
	const resolve = (p) => (p ? path.resolve(main, expand(p.replaceAll('{repo}', path.basename(main)))) : null);
	try {
		const runnable = ['format', 'build', 'test'].some((k) => cfg.checks?.commands?.[k] || isRunnable(cfg.checks?.[k]));
		registerProject({ root: main, name: cfg.name ?? path.basename(main), tracker: cfg.tracker.type, checks: runnable, notes: resolve(cfg.paths?.notes ?? '.swf/notes'), worktrees: resolve(cfg.paths?.worktrees) });
	} catch (e) {
		console.log(`  (dashboard registry not updated: ${e.message})`);
	}
}

function addExcludes(root, rels) {
	const gd = gitCommonDir(root);
	if (!gd) return;
	const f = path.join(gd, 'info', 'exclude');
	const cur = exists(f) ? fs.readFileSync(f, 'utf8') : '';
	const dirs = new Set(['/.swf/']);
	for (const r of rels) {
		const p = r.split('/'); // .claude/skills/<name>/f  |  .agents/skills/<name>/f  |  .claude/agents/<file>
		dirs.add(p[1] === 'skills' ? `/${p.slice(0, 3).join('/')}/` : `/${r}`);
	}
	const missing = [...dirs].filter((d) => !cur.split(/\r?\n/).includes(d));
	if (!missing.length) return;
	write(f, cur + (cur.endsWith('\n') || !cur ? '' : '\n') + '# software-factory (local, not committed)\n' + missing.join('\n') + '\n');
	console.log(`  exclude ${missing.length} path(s) in .git/info/exclude`);
}

function cmdInstallGlobal() {
	const ctx = { swfHome: HOME.split(path.sep).join('/'), swfBin: BIN.split(path.sep).join('/'), swfVersion: VERSION, trackers: TRACKERS(), vcses: VCSES(), agentList: Object.keys(TARGETS) };
	const skills = fs.readdirSync(path.join(HOME, 'core', 'setup'));
	for (const { dir, always, parent } of GLOBAL_SKILL_DIRS) {
		if (!always && !exists(expand(parent))) continue;
		for (const skill of skills) {
			const src = path.join(HOME, 'core', 'setup', skill);
			const dest = path.join(expand(dir), skill);
			for (const f of fs.readdirSync(src)) write(path.join(dest, f), render(fs.readFileSync(path.join(src, f), 'utf8'), ctx));
			console.log(`  installed ${skill} → ${dest}`);
		}
	}
	console.log('In any project: run the swf-setup skill (/swf-setup in Claude Code; "set up software-factory" in other agents).');
}

// Copies git-ignored files that match config.copyIgnored from the main checkout into a worktree.
// Files are copied byte-for-byte and never printed: they usually hold secrets.
function cmdCopyIgnored(args) {
	const worktree = path.resolve(args._[0] ?? die('usage: swf copy-ignored <worktree> [--from <main-checkout>]'));
	const main = args.from ? path.resolve(args.from) : path.dirname(gitCommonDir(worktree) ?? die(`${worktree} is not a git worktree`));
	const { cfg } = loadConfig(main);
	const patterns = (cfg.copyIgnored ?? []).map(globToRegex);
	if (!patterns.length) return console.log('copyIgnored is empty — nothing to copy');
	// Local files that git doesn't carry into a new worktree: ignored ones (.env, appsettings.Development.json in .gitignore)
	// and untracked ones that aren't in .gitignore at all.
	const ls = (extra) => execFileSync('git', ['-C', main, 'ls-files', '--others', '--exclude-standard', ...extra, '-z'], { windowsHide: true, encoding: 'utf8', maxBuffer: 64 << 20 }).split('\0');
	const ignored = [...new Set([...ls(['--ignored']), ...ls([])])]
		.filter((f) => f && !/(^|\/)(node_modules|bin|obj|dist|\.git)\//.test(f) && !f.startsWith('.swf/'));
	let n = 0, matched = 0;
	for (const rel of ignored) {
		if (!patterns.some((re) => re.test(rel))) continue;
		matched++;
		const dest = path.join(worktree, rel);
		if (exists(dest) && !args.force) { console.log(`  exists ${rel} (kept; --force to overwrite)`); continue; }
		fs.mkdirSync(path.dirname(dest), { recursive: true });
		fs.copyFileSync(path.join(main, rel), dest);
		console.log(`  copied ${rel}`);
		n++;
	}
	console.log(`${n} file(s) copied into ${worktree}`);
	if (!matched) console.log(`nothing matched ${cfg.copyIgnored.join(', ')} — check the patterns in .swf/config.json`);
}
function globToRegex(g) {
	let re = '';
	for (let i = 0; i < g.length; i++) {
		const c = g[i];
		if (c === '*' && g[i + 1] === '*') { re += g[i + 2] === '/' ? '(?:.*/)?' : '.*'; i += g[i + 2] === '/' ? 2 : 1; }
		else if (c === '*') re += '[^/]*';
		else if (c === '?') re += '[^/]';
		else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
	}
	return new RegExp(`^${re}$`, 'i');
}

function cmdDoctor(args) {
	const root = projectRoot(args.project ?? process.cwd());
	const { cfg, out } = plan(root);
	console.log(`swf ${VERSION} at ${HOME}\nproject ${root}\ntracker ${cfg.tracker.type}, vcs ${cfg.vcs.type}, agents ${(cfg.agents ?? ['claude']).join(', ')}`);
	for (const [k] of Object.entries(DOC_FILES)) console.log(`doc ${k}: ${path.relative(root, docSource(cfg, root, k)) || docSource(cfg, root, k)}`);
	for (const f of ['CLAUDE.md', 'AGENTS.md', 'CLAUDE.local.md']) {
		const p = path.join(root, f);
		if (!exists(p)) continue;
		const lines = fs.readFileSync(p, 'utf8').split('\n').length;
		console.log(`${f}: ${lines} lines${lines > 300 ? '  ⚠ loaded on every turn — over ~300 lines costs usage all the time; move rarely needed sections into docs/ and link them' : ''}`);
	}
	console.log(`${out.length} file(s) would be generated:`);
	for (const o of out) console.log(`  ${o.rel}`);
}


// ---------- init ----------
// A starter config; the swf-setup skill fills in the rest by reading the repository and asking.
function cmdInit(args) {
	const root = projectRoot(args.project ?? process.cwd());
	const f = path.join(root, '.swf', 'config.json');
	if (exists(f) && !args.force) die(`${f} exists (--force to overwrite)`);
	const tracker = typeof args.tracker === 'string' ? args.tracker : 'markdown';
	const vcs = typeof args.vcs === 'string' ? args.vcs : tryGit(root, ['remote', 'get-url', 'origin'])?.match(/github\.com/) ? 'github' : tryGit(root, ['remote', 'get-url', 'origin'])?.match(/dev\.azure\.com|visualstudio\.com/) ? 'azure' : tryGit(root, ['remote', 'get-url', 'origin'])?.match(/gitlab/) ? 'gitlab' : 'local';
	if (!TRACKERS().includes(tracker)) die(`--tracker: one of ${TRACKERS().join(', ')}`);
	if (!VCSES().includes(vcs)) die(`--vcs: one of ${VCSES().join(', ')}`);
	const agents = typeof args.agents === 'string' ? args.agents.split(',').map((a) => a.trim()) : ['claude'];
	for (const a of agents) if (!TARGETS[a]) die(`--agents: ${a}? one of ${Object.keys(TARGETS).join(', ')}`);
	const base = typeof args.base === 'string' ? args.base : (tryGit(root, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']) ?? 'origin/main').replace(/^origin\//, '');
	const cfg = { name: path.basename(root), agents, tracker: { type: tracker }, vcs: { type: vcs }, git: { base }, pr: { defaultTarget: base } };
	write(f, JSON.stringify(cfg, null, '\t') + '\n');
	console.log(`wrote ${path.relative(process.cwd(), f) || f} — tracker ${tracker}, vcs ${vcs}, agents ${agents.join(', ')}, base ${base}. Next: fill checks and scope (docs/config.md), then \`swf update\`.`);
}

// ---------- notes ----------
// Header fields of a task note, changed by a script instead of by hand: a multi run marks each item here, so the
// item notes don't stay at "planning" while plan.md says done.
function notesDir(args) {
	const root = projectRoot(args.project ?? process.cwd());
	const gd = gitCommonDir(root);
	const main = gd && path.basename(gd) === '.git' ? path.dirname(gd) : root;
	const { cfg } = loadConfig(main);
	return { main, dir: path.resolve(main, expand((cfg.paths?.notes ?? '.swf/notes').replaceAll('{repo}', path.basename(main)))) };
}
function cmdNote(args) {
	const id = args._[0] ?? die('usage: swf note <id> [--status planning|in-progress|waiting|blocked|review|done] [--step "4 — build"] [--pr <url>]');
	if (!/^[A-Za-z0-9][\w.-]*$/.test(id)) die(`invalid id "${id}"`);
	const { dir } = notesDir(args);
	// some notes carry a slug: <id>-<slug>.md
	const slugged = exists(dir) ? fs.readdirSync(dir).filter((f) => f.startsWith(`${id}-`) && f.endsWith('.md') && !/\.(brief|check|questions|qa|item|review-[\w-]+)\.md$/.test(f)) : [];
	const file = exists(path.join(dir, `${id}.md`)) ? path.join(dir, `${id}.md`) : slugged.length === 1 ? path.join(dir, slugged[0]) : null;
	if (!file) die(slugged.length > 1 ? `several notes for ${id}: ${slugged.join(', ')}` : `no note ${path.join(dir, `${id}.md`)}`);
	if (args.status && !STATUSES.includes(args.status)) die(`status: ${STATUSES.join(' | ')}`);
	if (args.pr && !/^https?:\/\/\S+$/.test(args.pr)) die('--pr: a PR url');
	if (!args.status && !args.step && !args.pr) { const n = parseNote(fs.readFileSync(file, 'utf8')); return console.log(`${id}: ${n.status}, step ${n.step || '—'} ${n.stepName}`.trim()); }
	if (args.status === 'review' && !args.force) {
		const { main, dir: nd } = notesDir(args);
		const g = gateState(main, nd, id, loadConfig(main).cfg);
		if (!g.ok) die(`not moving ${id} to review: ${g.why} (--force only if the user says so)`);
	}
	setNoteFields(file, { status: args.status, step: args.step ?? (args.status === 'done' ? 'done' : undefined), lock: FREEING.includes(args.status) ? 'free' : undefined, pr: args.pr });
	console.log(`${id}: ${args.status ?? ''}${args.step ? ` step ${args.step}` : ''}${args.pr ? ` PR ${args.pr}` : ''}`.trim());
}
// Close notes whose branch is already merged into the base (the PR merged, the last step never ran).
function cmdNotes(args) {
	if (args._[0] !== 'sync') die('usage: swf notes sync [--dry-run]');
	const { main, dir } = notesDir(args);
	let n = 0;
	for (const f of exists(dir) ? fs.readdirSync(dir) : []) {
		if (!f.endsWith('.md') || /\.(brief|check|questions|qa|item|review-[\w-]+)\.md$/.test(f) || f === 'plan.md') continue;
		const note = parseNote(fs.readFileSync(path.join(dir, f), 'utf8'));
		if (!note.isNote || !isMerged(main, note)) continue;
		n++;
		console.log(`${args['dry-run'] ? 'would close' : 'closed'} ${f.slice(0, -3)} — ${note.branch} is merged`);
		if (!args['dry-run']) setNoteFields(path.join(dir, f), { status: 'done', step: 'done', lock: 'free' });
	}
	if (!n) console.log('no open notes with merged branches');
}

// ---------- main ----------
const VALUE_FLAGS = ['item', 'last', 'at', 'until', 'max', 'limit', 'slug', 'base', 'files', 'text-file', 'tracker', 'vcs', 'agents', 'base', 'status', 'step', 'pr', 'only', 'path', 'date', 'project', 'from', 'port'];
// ---------- project map ----------
// Written by the swf-map skill into <main>/.swf/map (local, git-excluded with .swf/); the CLI only says
// what is stale and records the commit the map describes.
const tryGit = (dir, a) => { try { return execFileSync('git', ['-C', dir, ...a], { windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 }).trim(); } catch { return null; } };
function cmdMap(args) {
	const { main } = notesDir(args);
	const dir = path.join(main, '.swf', 'map');
	const mf = path.join(dir, 'map.json');
	const action = args._[0] ?? 'status';
	const matches = (f, globs) => globs.some((g) => globToRegex(g).test(f));
	if (action === 'stamp') {
		if (!exists(mf) || !exists(path.join(dir, 'overview.md'))) die('write .swf/map/map.json and overview.md first (swf-map skill)');
		const m = readJson(mf);
		if (!Array.isArray(m.modules) || !m.modules.length) die('map.json needs "modules": [{ "name", "paths": [globs] }]');
		const missing = m.modules.filter((x) => !exists(path.join(dir, 'modules', `${x.name}.md`))).map((x) => x.name);
		if (missing.length) die(`missing module cards: ${missing.map((n) => `modules/${n}.md`).join(', ')}`);
		const files = (tryGit(main, ['ls-files']) ?? '').split('\n').filter(Boolean);
		const outside = files.filter((f) => !matches(f, m.modules.flatMap((x) => x.paths ?? [])) && !matches(f, m.ignore ?? []));
		m.commit = tryGit(main, ['rev-parse', 'HEAD']) ?? die('not a git repository');
		m.at = new Date().toISOString();
		write(mf, JSON.stringify(m, null, '\t') + '\n');
		console.log(`map stamped at ${m.commit.slice(0, 8)} — ${m.modules.length} modules${outside.length ? `; ${outside.length} tracked file(s) in no module (add them, or to "ignore"): ${outside.slice(0, 5).join(', ')}${outside.length > 5 ? ', …' : ''}` : ''}`);
		return;
	}
	if (action !== 'status') die(`unknown map action "${action}" (status | stamp)`);
	if (!exists(mf) || !exists(path.join(dir, 'overview.md'))) return console.log(`missing — run the swf-map skill (map folder: ${dir})`);
	const m = readJson(mf);
	if (!m.commit) return console.log('missing — map.json has no commit; finish the swf-map skill with `swf map stamp`');
	if (tryGit(main, ['cat-file', '-e', `${m.commit}^{commit}`]) === null) return console.log(`stale: all — the map's commit ${m.commit.slice(0, 8)} is gone (${dir})`);
	const changed = (tryGit(main, ['diff', '--name-only', m.commit, 'HEAD']) ?? '').split('\n').filter(Boolean).filter((f) => !matches(f, m.ignore ?? []));
	if (!changed.length) return console.log(`fresh — ${m.modules.length} modules at ${m.commit.slice(0, 8)} (${dir})`);
	const hit = new Set();
	let outside = 0;
	for (const f of changed) {
		const mods = m.modules.filter((x) => matches(f, x.paths ?? []));
		if (!mods.length) outside++;
		mods.forEach((x) => hit.add(x.name));
	}
	console.log(`stale: ${[...hit].join(', ') || 'no module'}; ${outside} file(s) outside modules; ${changed.length} file(s) changed since ${m.commit.slice(0, 8)} (${dir})`);
}

// ---------- check ----------
// Runs the project's check commands so the agent reads a verdict, not the output. The result is cached by the exact
// code it ran against (HEAD + uncommitted changes + untracked files): a second run with no change answers at once.
function fingerprint(dir) {
	const head = tryGit(dir, ['rev-parse', 'HEAD']) ?? 'none';
	const diff = tryGit(dir, ['diff', 'HEAD']) ?? '';
	const untracked = (tryGit(dir, ['ls-files', '--others', '--exclude-standard']) ?? '').split('\n').filter(Boolean).sort();
	const blobs = untracked.map((f) => { try { return f + sha(fs.readFileSync(path.join(dir, f))); } catch { return f; } });
	return sha([head, diff, ...blobs].join('\n'));
}
// configs often end a command with `2>&1 | tail -n 30` to keep the chat short; here that pipe would hide a
// failing exit code, and the trimming is done below anyway.
const isRunnable = (c) => typeof c === 'string' && c.trim() !== '' && !/<[A-Za-z][^>]*>/.test(c) && !/\(\w[^()|&;]*\s[^()|&;]*\)\s*$/.test(c);
const bareCommand = (c) => c.replace(/(\s*2>&1)?(\s*\|\s*(tail|head)\b[^|]*)+\s*$/, '').trim();
// checks.custom: [{ name, run, why }] — a repeated mistake turned into a command that fails when it happens again.
const customChecks = (cfg) => (Array.isArray(cfg.checks?.custom) ? cfg.checks.custom : []).filter((c) => c?.name && isRunnable(c.run)).map((c) => ({ key: `custom:${kebab(c.name)}`, run: c.run, why: c.why ?? '' }));
const customHash = (list) => (list.length ? `#${sha(JSON.stringify(list.map((c) => [c.key, c.run]))).slice(0, 8)}` : '');
// A failure of the setup, not of the code: the next attempt needs an installed dependency or a running service, not a code fix.
const ENV_PATTERNS = [
	[/EADDRINUSE|address already in use|port \d+ is (already )?in use/i, 'port in use'],
	[/ECONNREFUSED|connection refused|could not connect to (the )?(server|database)/i, 'a service is not running'],
	[/command not found|is not recognized as an internal or external command|spawn \S+ ENOENT/i, 'a tool is not installed'],
	[/Cannot find (module|package) '(?![./])[^']+'|ERR_MODULE_NOT_FOUND[^\n]*'(?![./])|node_modules[^\n]*(missing|not found)/i, 'dependencies not installed'],
	[/ENOSPC|no space left on device/i, 'disk full'],
	[/getaddrinfo|ENOTFOUND|EAI_AGAIN|network is unreachable/i, 'no network'],
	[/Cannot connect to the Docker daemon|docker daemon is not running/i, 'docker not running'],
	[/Executable doesn't exist|playwright install|browserType\.launch/i, 'browser not installed'],
];
function envFailure(text, r) {
	if (r.error?.code === 'ENOENT') return 'a tool is not installed';
	for (const [re, why] of ENV_PATTERNS) if (re.test(text)) return why;
	return '';
}

function cmdCheck(args) {
	const { main, dir: notes } = notesDir(args);
	const { cfg } = loadConfig(main); // the main checkout's config: a branch can't change what it is judged by
	const id = args._[0];
	if (id && !/^[A-Za-z0-9][\w.-]*$/.test(id)) die(`invalid id "${id}"`);
	let dir = args.path ? path.resolve(expand(args.path)) : null;
	if (!dir && id && exists(path.join(notes, `${id}.md`))) {
		const wt = parseNote(fs.readFileSync(path.join(notes, `${id}.md`), 'utf8')).worktree;
		if (wt && !/^(-|none|—)$/.test(wt)) dir = path.resolve(main, expand(wt));
	}
	dir ??= projectRoot(process.cwd());
	if (!exists(dir)) die(`folder ${dir} does not exist`);
	const only = typeof args.only === 'string' ? args.only.split(',').map((x) => x.trim()) : null;
	// checks.commands.<k> wins; checks.<k> is used only when it is a real command, not a description with placeholders
	const custom = customChecks(cfg);
	const commandOf = (k) => custom.find((c) => c.key === k)?.run ?? cfg.checks?.commands?.[k] ?? (isRunnable(cfg.checks?.[k]) ? cfg.checks[k] : '');
	const described = ['format', 'build', 'test'].filter((k) => cfg.checks?.[k] && !commandOf(k));
	const steps = ['format', ...custom.map((c) => c.key), 'build', 'test'].filter((k) => commandOf(k) && (!only || only.includes(k) || (k.startsWith('custom:') && only.includes('custom'))));
	if (!steps.length) {
		console.log(`no runnable checks — ${described.length ? `checks.${described.join(' / ')} describe what to run (placeholders); run them by hand as the skill says, or add real commands under checks.commands` : 'no checks configured (checks.build / test / format)'} in .swf/config.json`);
		process.exitCode = 2;
		return;
	}
	const report = id ? path.join(notes, `${id}.check.md`) : null;
	const fp = fingerprint(dir);
	const key = `${steps.join(',')}${customHash(custom)}@${fp}`;
	if (report && exists(report) && !args.force) {
		const prev = fs.readFileSync(report, 'utf8');
		if (prev.includes(`Key: ${key}`) && /^PASS/m.test(prev)) {
			console.log(`${prev.match(/^PASS[^\n]*/m)[0]} — cached: no code change since ${prev.match(/^At: (.*)$/m)?.[1] ?? 'the last run'} (--force to re-run)`);
			return;
		}
	}
	const lines = [];
	const envFail = [];
	let pass = true;
	const t0 = Date.now();
	for (const k of steps) {
		if (!pass && !args.all) { lines.push(`skip ${k}`); continue; }
		const cmd = bareCommand(commandOf(k));
		const t = Date.now();
		const r = spawnSync(cmd, { windowsHide: true, cwd: dir, shell: true, encoding: 'utf8', timeout: (cfg.checks.timeoutMinutes ?? 20) * 60e3, maxBuffer: 64 << 20 });
		const secs = Math.round((Date.now() - t) / 1000);
		if (r.status === 0) { lines.push(`ok   ${k} (${secs}s)`); continue; }
		pass = false;
		const out = `${r.stdout ?? ''}\n${r.stderr ?? ''}`.trim().split('\n');
		const env = envFailure(out.join('\n'), r);
		if (env) envFail.push(`${k}: ${env}`);
		// errors first: the lines that name an error, then the tail for context
		const errs = out.filter((l) => /error|fail|✗|✖|×|assert/i.test(l)).slice(0, 25);
		lines.push(`FAIL ${k} (${env ? `environment: ${env}, ` : ''}${r.error ? r.error.code ?? r.error.message : `exit ${r.status}`}, ${secs}s) — \`${cmd}\``, '```', ...(errs.length ? [...errs, '…'] : []), ...out.slice(-25), '```');
		const why = custom.find((c) => c.key === k)?.why;
		if (why) lines.push(`Why this check exists: ${why}`);
	}
	// The same failure again after a code change: another attempt of the same kind won't help.
	let repeat = 0;
	const defect = pass || envFail.length ? '' : sha(lines.filter((l) => !/^(ok|skip) /.test(l)).join('\n').replace(/\d+(\.\d+)?\s*(ms|s|m)\b/g, '').replace(/\(\w+ \d+, \d+s\)/g, ''));
	if (!pass && report && exists(report)) {
		const prev = fs.readFileSync(report, 'utf8');
		if (prev.match(/^Defect: (\S+)/m)?.[1] === defect && !prev.includes(`Key: ${key}`)) repeat = Number(prev.match(/^Repeats: (\d+)/m)?.[1] ?? 0) + 1;
	}
	const summary = `${pass ? 'PASS' : envFail.length ? 'FAIL (environment)' : 'FAIL'} — ${steps.join(', ')} in ${Math.round((Date.now() - t0) / 1000)}s${described.length ? `; not run (described, not commands): ${described.join(', ')}` : ''}`;
	const text = `${summary}\n${lines.join('\n')}${repeat ? `\nSAME FAILURE as the previous run (${repeat + 1} runs in a row) although the code changed — don't try the same fix again: change the approach, or stop and report it as blocked.` : ''}${envFail.length ? `\nENVIRONMENT, not the code (${envFail.join('; ')}): fix the setup (install dependencies, start the service, free the port) and run check again, or park the item with this line. Don't change code for it.` : ''}`;
	if (report) {
		const z = (n) => String(n).padStart(2, '0'); const d = new Date();
		// Failures stay on record after a green run: a pass after failures says so, and a pass on a re-run with no code
		// change is called flaky — the PR must say it, not hide it.
		const prevText = exists(report) ? fs.readFileSync(report, 'utf8') : '';
		const hist = (prevText.split(/^## History\n/m)[1] ?? '').split('\n').filter((l) => l.startsWith('- '));
		const prevFail = /^FAIL/m.test(prevText.split('\n').slice(0, 3).join('\n'));
		if (prevText && (prevFail || hist.length)) hist.push(`- ${prevText.match(/^At: (\S+ \S+)/m)?.[1] ?? '?'} ${prevFail ? `FAIL ${prevText.split('\n').filter((l) => /^FAIL \w/.test(l)).map((l) => l.split(' (')[0].slice(5)).join(', ')}` : 'PASS'}${prevText.includes(`Key: ${key}`) ? ' (same code)' : ''}`);
		const fails = hist.filter((l) => / FAIL /.test(l));
		if (pass && fails.length) lines.push(prevFail && prevText.includes(`Key: ${key}`) ? 'FLAKY: passed on a re-run with no code change after a failure — say so in the PR, with the failure; don\'t call it green' : `Recovered after ${fails.length} failed run(s) — see History; name the failures and what fixed them in the PR`);
		write(report, `# Check ${id}\n${summary}\nAt: ${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}   Folder: ${dir}\nKey: ${key}\n${defect ? `Defect: ${defect}\nRepeats: ${repeat}\n` : ''}\n${lines.join('\n')}\n${hist.length ? `\n## History\n${hist.slice(-10).join('\n')}\n` : ''}`);
	}
	console.log(text);
	if (pass && /^(FLAKY|Recovered)/.test(lines.at(-1) ?? '')) console.log(lines.at(-1));
	if (!pass) process.exitCode = 1;
}

// ---------- worktree / track / gate / auto / cost ----------
// The mechanics of a task, done by the script instead of the model: fewer tokens, the same result every time.
function findNote(dir, id) {
	if (!/^[A-Za-z0-9][\w.-]*$/.test(id)) die(`invalid id "${id}"`);
	const f = path.join(dir, `${id}.md`);
	if (exists(f)) return f;
	const slugged = exists(dir) ? fs.readdirSync(dir).filter((x) => x.startsWith(`${id}-`) && x.endsWith('.md') && !/\.(brief|check|questions|qa|item|review-[\w-]+)\.md$/.test(x)) : [];
	return slugged.length === 1 ? path.join(dir, slugged[0]) : null;
}
const kebab = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().split(/[\s_-]+/).filter(Boolean).slice(0, 5).join('-');
function cmdWorktree(args) {
	const id = args._[0] ?? die('usage: swf worktree <id> --slug "<2-4 words>" [--base <ref>]');
	const { main, dir: notes } = notesDir(args);
	const { cfg } = loadConfig(main);
	const remote = cfg.git?.remote ?? 'origin';
	const wtRoot = path.resolve(main, expand((cfg.paths?.worktrees ?? '../{repo}-worktrees').replaceAll('{repo}', path.basename(main))));
	const worktree = path.join(wtRoot, id);
	const g = (a) => tryGit(main, a);
	const listed = g(['worktree', 'list', '--porcelain']) ?? '';
	const known = listed.split('\n\n').map((b) => ({ path: b.match(/^worktree (.*)$/m)?.[1], branch: b.match(/^branch refs\/heads\/(.*)$/m)?.[1] })).filter((w) => w.path);
	let wt = known.find((w) => path.resolve(w.path) === worktree) ?? known.find((w) => w.branch && w.branch.includes(id) && path.resolve(w.path) !== main);
	let branch, base = args.base ?? `${remote}/${cfg.git?.base ?? 'main'}`, how;
	g(['fetch', '-q', remote]);
	if (wt) { branch = wt.branch; how = 'reused worktree'; base = args.base ?? (findNote(notes, id) && parseNote(fs.readFileSync(findNote(notes, id), 'utf8')).base) ?? base; }
	else {
		const existing = (g(['branch', '-a', '--format=%(refname:short)', '--list', `*${id}*`]) ?? '').split('\n').filter(Boolean);
		const local = existing.find((b) => !b.startsWith(`${remote}/`));
		const remoteB = existing.find((b) => b.startsWith(`${remote}/`));
		if (local || remoteB) {
			branch = local ?? remoteB.slice(remote.length + 1);
			execFileSync('git', ['-C', main, 'worktree', 'add', worktree, ...(local ? [local] : ['-b', branch, '--track', remoteB])], { windowsHide: true, stdio: 'ignore' });
			how = `existing branch ${local ?? remoteB}`;
		} else {
			if (!args.slug) die('--slug "<2-4 words>" is needed for a new branch');
			const initials = (g(['config', 'user.name']) ?? '').split(/\s+/).filter(Boolean).map((w) => w[0]).join('').toLowerCase() || 'me';
			branch = (cfg.git?.branch ?? '{initials}/{id}-{short-kebab-description}').replace('{initials}', initials).replace('{id}', id).replace('{short-kebab-description}', kebab(args.slug));
			if (g(['rev-parse', '--verify', '-q', base]) == null) die(`base ${base} not found`);
			fs.mkdirSync(wtRoot, { recursive: true });
			execFileSync('git', ['-C', main, 'worktree', 'add', '-b', branch, worktree, base], { windowsHide: true, stdio: 'ignore' });
			how = `new branch from ${base}`;
		}
		wt = { path: worktree };
	}
	console.log(`worktree: ${wt.path}\nbranch: ${branch}\nbase: ${base}  (${how})`);
	// local config files, also when reusing (copy-ignored never prints their contents)
	if ((cfg.copyIgnored ?? []).length) cmdCopyIgnored({ _: [wt.path], from: main });
	const note = findNote(notes, id);
	if (note) setNoteFields(note, { status: 'in-progress', fields: { Branch: branch, Worktree: wt.path, Base: base } });
	else console.log(`(no note for ${id} yet — write it with these Branch / Worktree / Base)`);
}

// quick / standard / full from cheap signals; the user decides.
const RISKY_WORDS = /\b(migrat\w*|schema|database|auth\w*|permission\w*|roles?|payment\w*|invoice\w*|e-?mail\w*|notif\w*|delet\w*|secur\w*|token\w*|secret\w*|integrat\w*|dependenc\w*|new (?:entity|table|endpoint|api|service|page|screen|module))\b/gi;
const RISKY_PATHS = ['**/migrations/**', '**/*.sql', '**/auth/**', '**/security/**', 'package.json', '**/*.csproj', '**/appsettings*.json', '.github/**', '**/*pipeline*.yml', 'Dockerfile', '**/firestore.rules'];
function cmdTrack(args) {
	const id = args._[0] ?? die('usage: swf track <id> --files a,b,c [--text-file <file>]');
	const { main, dir: notes } = notesDir(args);
	const { cfg } = loadConfig(main);
	const t = cfg.tracks ?? {};
	const files = typeof args.files === 'string' ? args.files.split(',').map((f) => f.trim()).filter(Boolean) : [];
	const text = args['text-file'] && exists(args['text-file']) ? fs.readFileSync(args['text-file'], 'utf8') : '';
	const paths = [...RISKY_PATHS, ...(t.riskyPaths ?? [])].map(globToRegex);
	const riskyFiles = files.filter((f) => paths.some((re) => re.test(f)));
	const words = [...new Set((text.match(RISKY_WORDS) ?? []).map((w) => w.toLowerCase()))].concat((t.riskyWords ?? []).filter((w) => text.toLowerCase().includes(w.toLowerCase())));
	const quickMax = t.quickMaxFiles ?? 4, fullMin = t.fullMinFiles ?? (cfg.auto?.maxFiles ?? 12);
	const why = [];
	let track = 'quick';
	if (files.length > quickMax) { track = 'standard'; why.push(`${files.length} files`); }
	if (riskyFiles.length) { track = 'standard'; why.push(`risky files: ${riskyFiles.slice(0, 3).join(', ')}`); }
	if (words.length) { track = 'standard'; why.push(`signals: ${words.slice(0, 4).join(', ')}`); }
	if (files.length >= fullMin || riskyFiles.length >= 2 || words.length >= 3) track = 'full';
	if (!why.length) why.push(`${files.length} file(s), no risky files or words`);
	console.log(`${track} — ${why.join('; ')}`);
	const note = findNote(notes, id);
	if (note) setNoteFields(note, { fields: { Track: track } });
}

// The gate: a note can't go to review while the checks aren't green on the code as it is now.
function gateState(main, notes, id, cfg) {
	const commandOf = (k) => cfg.checks?.commands?.[k] ?? (isRunnable(cfg.checks?.[k]) ? cfg.checks[k] : '');
	const custom = customChecks(cfg);
	if (!custom.length && !['format', 'build', 'test'].some((k) => commandOf(k))) return { ok: true, why: 'no runnable checks' };
	const report = path.join(notes, `${id}.check.md`);
	if (!exists(report)) return { ok: false, why: `no check yet — run: swf check ${id}` };
	const prev = fs.readFileSync(report, 'utf8');
	if (!/^PASS/m.test(prev)) return { ok: false, why: 'the last check failed' };
	if (custom.length && !prev.includes(`${customHash(custom)}@`)) return { ok: false, why: 'the custom checks changed after the last green check' };
	const folder = prev.match(/Folder: (.*)$/m)?.[1]?.trim();
	const key = prev.match(/^Key: .*@(.*)$/m)?.[1];
	if (folder && exists(folder) && key && fingerprint(folder) !== key) return { ok: false, why: 'the code changed after the last green check' };
	return { ok: true, why: 'checks green on the current code' };
}

// Can this item run without the user? The script decides, not the model.
function cmdAuto(args) {
	const id = args._[0] ?? die('usage: swf auto <id>');
	const { main, dir: notes } = notesDir(args);
	const { cfg } = loadConfig(main);
	const note = findNote(notes, id);
	if (!note) return console.log(`no — no note yet: run the context and track steps first`);
	const text = fs.readFileSync(note, 'utf8');
	const n = parseNote(text);
	const no = [];
	const track = text.split('\n').slice(0, 8).join('\n').match(/Track:\s*(\w+)/)?.[1];
	const allowed = cfg.auto?.tracks ?? ['quick'];
	if (!track) no.push('no track (run track first)');
	else if (!allowed.includes(track)) no.push(`track ${track} (allowed: ${allowed.join(', ')})`);
	if (n.blockers?.length) no.push(`${n.blockers.length} open question(s)`);
	const q = path.join(notes, `${id}.questions.md`);
	if (exists(q)) {
		const qt = fs.readFileSync(q, 'utf8');
		const blk = (qt.split(/^## /m).find((s) => /^Blocking/i.test(s)) ?? '').split('\n').filter((l) => /^\d+\.\s/.test(l)).length;
		if (blk) no.push(`${blk} blocking question(s) for BA`);
	}
	const commandOf = (k) => cfg.checks?.commands?.[k] ?? (isRunnable(cfg.checks?.[k]) ? cfg.checks[k] : '');
	if (!['build', 'test'].some((k) => commandOf(k))) no.push('no runnable build/test check');
	if (['waiting', 'blocked', 'review', 'done'].includes(n.status)) no.push(`status ${n.status}`);
	console.log(no.length ? `no — ${no.join('; ')}` : `ok — track ${track}, no open questions, checks runnable`);
	if (no.length) process.exitCode = 1;
}

async function cmdCost(args) {
	const id = args._[0] ?? die('usage: swf cost <id>');
	const { main } = notesDir(args);
	const { buildState } = await import('./dashboard.mjs');
	const t = buildState().tasks.find((x) => x.id === id && path.resolve(x.projectKey) === path.resolve(main));
	if (!t) return console.log(`${id}: no note on the board`);
	if (!t.tokens) return console.log(`${id}: no token data (only Claude Code sessions are counted)`);
	const k = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : `${Math.round(n / 1e3)}k`);
	const tk = t.tokens;
	console.log(`${id}: ${k(tk.io ?? 0)} in+out (${k(tk.out ?? 0)} output), ${k(tk.cache ?? 0)} cache reads${tk.sessions ? `, ${tk.sessions} session(s)` : ''}`);
}

// ---------- guard: hard limits enforced by Claude Code, not by the prompt ----------
// Deny rules in the main checkout's .claude/settings.local.json. Only the rules this tool wrote are ever removed or changed.
const PROTECTED_BRANCHES = ['main', 'master', 'develop', 'development', 'staging', 'production'];
function guardRules(cfg) {
	if (cfg.guard?.enabled === false) return [];
	const rules = [];
	const branches = [...new Set([cfg.git?.base, cfg.pr?.defaultTarget, ...(cfg.guard?.protectedBranches ?? PROTECTED_BRANCHES)].filter(Boolean))];
	for (const b of branches) rules.push(`Bash(git push * ${b})`, `Bash(git push *:${b})`);
	rules.push('Bash(git push --force *)', 'Bash(git push -f *)', 'Bash(git push * --force)', 'Bash(git push * -f)');
	rules.push('Bash(gh pr merge *)', 'Bash(glab mr merge *)', 'Bash(az repos pr update * --status completed*)', 'Bash(az repos pr update * --auto-complete true*)');
	for (const g of cfg.copyIgnored ?? []) {
		const p = g.startsWith('/') ? `.${g}` : `./${g.replace(/^\.\//, '')}`;
		rules.push(`Read(${p})`, `Edit(${p})`);
	}
	rules.push(`Read(~/.swf/auth/**)`, `Edit(~/.swf/auth/**)`);
	for (const r of cfg.guard?.deny ?? []) rules.push(r);
	return [...new Set(rules)];
}
function applyGuard(root, cfg, previous, dry) {
	const claude = (cfg.agents ?? ['claude']).includes('claude');
	const rules = claude ? guardRules(cfg) : [];
	const gd = gitCommonDir(root);
	const main = gd && path.basename(gd) === '.git' ? path.dirname(gd) : root;
	const file = path.join(main, '.claude', 'settings.local.json');
	let settings = {};
	if (exists(file)) {
		try { settings = readJson(file); } catch { console.log(`  guard: ${file} is not valid JSON — left as it is`); return previous; }
	}
	const deny = settings.permissions?.deny ?? [];
	const kept = deny.filter((r) => !previous.includes(r) || rules.includes(r));
	const next = [...kept, ...rules.filter((r) => !kept.includes(r))];
	const changed = next.length !== deny.length || next.some((r, i) => r !== deny[i]);
	if (changed && !dry) {
		settings.permissions = { ...(settings.permissions ?? {}), deny: next };
		if (!next.length) delete settings.permissions.deny;
		write(file, JSON.stringify(settings, null, '\t') + '\n');
	}
	if (changed) console.log(`  guard  ${rules.length} deny rule(s) in .claude/settings.local.json (pushes to ${[...new Set([cfg.git?.base, cfg.pr?.defaultTarget].filter(Boolean))].join(', ') || 'base'}, force-push, PR merges, local secret files)`);
	return rules;
}
// ---------- review stamp: is the review about the code as it is now? ----------
function cmdReview(args) {
	const [id, action = 'status'] = args._;
	if (!id) die('usage: swf review <id> [stamp|status]');
	const { main, dir: notes } = notesDir(args);
	const note = findNote(notes, id);
	const wt = note ? parseNote(fs.readFileSync(note, 'utf8')).worktree : '';
	const dir = wt && !/^(-|none|—)$/.test(wt) ? path.resolve(main, expand(wt)) : projectRoot(process.cwd());
	const files = exists(notes) ? fs.readdirSync(notes).filter((f) => f.startsWith(`${id}.review-`) && f.endsWith('.md')) : [];
	if (!files.length) return console.log(`none — no review for ${id} yet`);
	const fp = exists(dir) ? fingerprint(dir) : null;
	if (action === 'stamp') {
		for (const f of files) {
			const p = path.join(notes, f);
			const t = fs.readFileSync(p, 'utf8').replace(/\n?Reviewed-code: .*$/m, '');
			fs.writeFileSync(p, `${t.replace(/\s*$/, '')}\nReviewed-code: ${fp}\n`);
		}
		return console.log(`stamped ${files.length} review(s) of ${id} with the current code`);
	}
	const out = files.map((f) => {
		const t = fs.readFileSync(path.join(notes, f), 'utf8');
		const role = f.slice(`${id}.review-`.length, -3);
		const verdict = t.match(/^Verdict:\s*(\S+)/m)?.[1] ?? '?';
		const at = t.match(/^Reviewed-code: (.*)$/m)?.[1];
		return { role, verdict, state: !at ? 'unstamped' : at === fp ? 'current' : 'stale' };
	});
	const stale = out.filter((o) => o.state !== 'current');
	console.log(`${stale.length ? 'stale' : 'current'} — ${out.map((o) => `${o.role} ${o.verdict} (${o.state === 'current' ? 'current code' : o.state === 'stale' ? 'code changed since' : 'not stamped'})`).join(', ')}`);
	if (stale.length) process.exitCode = 1;
}

// ---------- night: unattended runs from a queue ----------
async function cmdNight(args) {
	const [sub = 'status', ...ids] = args._;
	if (sub === 'schedule') return console.log(night.schedule({ at: args.at ?? '23:00', remove: !!args.remove, bin: BIN, dry: !!args['dry-run'] }));
	if (sub === 'run' && args.all) {
		const list = night.queuedProjects().map((p) => ({ ...p, cfg: loadConfig(p.root).cfg }));
		if (!list.length) return console.log('night: nothing queued in any project');
		await night.runNight(list, args);
		return;
	}
	const { main, dir } = notesDir(args);
	if (sub === 'add') {
		if (!ids.length) die('usage: swf night add <id> [<id> ...]');
		const { added, queue } = night.queueAdd(dir, ids);
		console.log(`queued ${added.length ? added.join(', ') : 'nothing new'} — tonight: ${queue.join(', ')}`);
		if (added.length) console.log(`tip: /night-prep ${added.join(' ')} asks the open questions now, so the night run assumes less`);
		return;
	}
	if (sub === 'remove') return console.log(`queue: ${night.queueRemove(dir, args.all ? 'all' : ids).join(', ') || 'empty'}`);
	if (sub === 'run') { await night.runNight([{ root: main, notes: dir, cfg: loadConfig(main).cfg }], args); return; }
	if (sub === 'status') {
		const s = night.nightSettings(loadConfig(main).cfg, args);
		const q = night.readQueue(dir);
		const sch = night.scheduled();
		console.log(`queue: ${q.join(', ') || 'empty'}`);
		console.log(`schedule: ${sch ?? 'none — swf night schedule --at 23:00'}; until ${s.until}, at most ${s.maxItems} items, stop at 5h ${s.fivePercent}% / week ${s.weekPercent}%, permission mode ${s.permissionMode}`);
		const r = night.lastReport(dir);
		if (!r) return console.log('last night: no runs yet');
		console.log(`last night (${r.file.slice(0, -5)}): ${r.items.length} item(s)${r.stoppedBy ? `, stopped by ${r.stoppedBy}` : ''}${night.limitText(r.limits)}`);
		for (const i of r.items) console.log(`  ${i.id} — ${i.outcome}${i.waiting ? `: ${i.waiting}` : ''}${i.check ? ` · ${i.check.split(' — ')[0]}` : ''}${i.session ? ` · claude --resume ${i.session}` : ''}`);
		return;
	}
	die('usage: swf night add|remove|status|run|schedule');
}


// ---------- scoped rules: rule files with a one-line requirement and the files it covers ----------
// <dir>/*.md|*.mdc with frontmatter `description`, `globs` (comma-separated) and `alwaysApply`. Agents read the
// descriptions of the rules covering their files and open a rule body only when the description doesn't settle it.
function readRules(dir, cfg) {
	const out = [];
	for (const d of cfg.rules?.dirs ?? ['.swf/rules', 'rules', '.cursor/rules', '.claude/rules']) {
		const abs = path.join(dir, d);
		if (!exists(abs) || !fs.statSync(abs).isDirectory()) continue;
		for (const f of fs.readdirSync(abs).filter((x) => /\.mdc?$/.test(x) && x.toLowerCase() !== 'readme.md').sort()) {
			const text = fs.readFileSync(path.join(abs, f), 'utf8');
			const fm = text.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1];
			if (!fm) continue;
			const val = (k) => fm.match(new RegExp(`^${k}:\\s*(.*)$`, 'm'))?.[1]?.trim().replace(/^["']|["']$/g, '') ?? '';
			const description = val('description').replace(/^>-?\s*$/, '') || fm.match(/^description:\s*>-?\s*\n((?:\s+.+\n?)+)/m)?.[1]?.replace(/\s+/g, ' ').trim() || '';
			const globs = val('globs').split(',').map((g) => g.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
			out.push({ file: path.join(d, f).split(path.sep).join('/'), description, globs, always: /^true$/i.test(val('alwaysApply')) });
		}
	}
	return out;
}
function changedFiles(dir, base) {
	const g = (...a) => { try { return execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return ''; } };
	const mb = base ? g('merge-base', base, 'HEAD').trim() : '';
	return [...new Set([...(mb ? g('diff', '--name-only', mb) : g('diff', '--name-only', 'HEAD')).split('\n'), ...g('ls-files', '--others', '--exclude-standard').split('\n')].filter(Boolean))];
}
function cmdRules(args) {
	const { main, dir: notes } = notesDir(args);
	const { cfg } = loadConfig(main);
	const id = args._[0];
	let dir = main, base = cfg.git?.base ? `${cfg.git?.remote ?? 'origin'}/${cfg.git.base}` : '';
	if (id) {
		const note = findNote(notes, id);
		const n = note ? parseNote(fs.readFileSync(note, 'utf8')) : {};
		if (n.worktree && !/^(-|none|—)$/.test(n.worktree) && exists(path.resolve(main, expand(n.worktree)))) dir = path.resolve(main, expand(n.worktree));
		if (n.base && !/^(-|none|—)$/.test(n.base)) base = n.base;
	}
	const rules = readRules(dir, cfg);
	if (!rules.length) return console.log(`no rules — none in ${(cfg.rules?.dirs ?? ['.swf/rules', 'rules', '.cursor/rules', '.claude/rules']).join(', ')}`);
	const files = typeof args.files === 'string' ? args.files.split(',').map((f) => f.trim()).filter(Boolean) : id ? changedFiles(dir, base) : null;
	const hit = files ? rules.filter((r) => r.always || r.globs.some((g) => { const re = globToRegex(g); return files.some((f) => re.test(f)); })) : rules;
	if (!hit.length) return console.log(`none — no rule covers ${files.length} file(s)`);
	for (const r of hit) console.log(`${r.file} — ${r.description || '(no description: read the rule)'}${r.always ? ' [always]' : ''}`);
}

// ---------- stop check: does the evidence back the reason an item stopped? ----------
function stopDoubts(main, notes, id, cfg) {
	const note = findNote(notes, id);
	if (!note) return ['no note'];
	const text = fs.readFileSync(note, 'utf8');
	const n = parseNote(text);
	const doubts = [];
	const wt = n.worktree && !/^(-|none|—)$/.test(n.worktree) ? path.resolve(main, expand(n.worktree)) : null;
	const git = (...a) => { try { return execFileSync('git', ['-C', wt ?? main, ...a], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; } };
	if (n.status === 'review') {
		const g = gateState(main, notes, id, cfg);
		if (!g.ok) doubts.push(`in review but ${g.why}`);
		const base = n.base && !/^(-|none|—)$/.test(n.base) ? n.base : cfg.git?.base;
		if (wt && base && git('rev-list', '--count', `${base}..HEAD`) === '0' && !git('status', '--porcelain')) doubts.push(`in review but no commits on the branch since ${base}`);
		if (wt && git('status', '--porcelain')) doubts.push('in review with uncommitted changes in the worktree');
	}
	if (n.run === 'auto' && n.status === 'review' && !/^## Review first/m.test(text)) doubts.push('in review after an autonomous run, but the note has no ## Review first (what to check first: hardest to undo, what ran, what did not)');
	if (n.track === 'full' && n.status === 'review' && !/^\s*(?:[-*]\s*)?\**Rollback\**:/mi.test(text)) doubts.push('track full in review, but the plan has no "Rollback:" line');
	if (n.status === 'waiting' && !/WAITING:/i.test(text.split(/^## Next/m)[1] ?? '')) doubts.push('waiting, but Next has no WAITING: question');
	if (n.status === 'blocked' && !(n.blockers?.length)) doubts.push('blocked, but Open questions / blockers names no one');
	if (n.status === 'done' && !isMerged(main, n) && !/done without (a )?(pr|merge)/i.test(text)) doubts.push("done, but the branch isn't merged into the base");
	if (/^\s*- ASSUMED:/m.test(text) && !['waiting', 'blocked'].includes(n.status) && !/^## Decisions/m.test(text)) doubts.push('ASSUMED lines outside Decisions & assumptions');
	return doubts;
}
// Before resuming or repeating a step: what is true now, not what the note believed at its last checkpoint.
function cmdReconcile(args) {
	const id = args._[0] ?? die(`usage: ${CLI} reconcile <id>`);
	const { main, dir: notes } = notesDir(args);
	const { cfg } = loadConfig(main);
	const note = findNote(notes, id);
	if (!note) return console.log(`no note for ${id} — start with /task ${id}`);
	const n = parseNote(fs.readFileSync(note, 'utf8'));
	const out = [`note: ${n.status}, step ${n.step || '—'}${n.updated ? `, updated ${new Date(n.updated).toISOString().slice(0, 16).replace('T', ' ')}` : ''}${n.pr ? `, PR ${n.pr}` : ''}`];
	const todo = [];
	const wt = n.worktree && !/^(-|none|—)$/.test(n.worktree) ? path.resolve(main, expand(n.worktree)) : null;
	if (!wt || !exists(wt)) {
		out.push(`worktree: ${wt ? `${wt} is missing` : 'none yet'}`);
		if (n.step >= 3) todo.push(`the note is past step 3 but has no worktree — \`${CLI} worktree ${id}\` recreates it from the branch`);
		return console.log([...out, ...todo.map((t) => `→ ${t}`)].join('\n'));
	}
	const g = (...a) => tryGit(wt, a);
	const remote = cfg.git?.remote ?? 'origin';
	const branch = g('branch', '--show-current') || n.branch;
	if (n.branch && branch && branch !== n.branch) todo.push(`the worktree is on ${branch}, the note says ${n.branch} — find out which is right before going on`);
	const dirty = (g('status', '--porcelain') ?? '').split('\n').filter(Boolean);
	out.push(`worktree: ${wt} on ${branch}${dirty.length ? `, ${dirty.length} uncommitted file(s)` : ', clean'}`);
	const baseRef = n.base && !/^(-|none|—)$/.test(n.base) ? n.base : `${remote}/${cfg.git?.base ?? 'main'}`;
	const ahead = Number(g('rev-list', '--count', `${baseRef}..HEAD`) ?? 0);
	const behind = Number(g('rev-list', '--count', `HEAD..${baseRef}`) ?? 0);
	out.push(`commits: ${ahead} on the branch since ${baseRef}${behind ? `, base moved ${behind} commit(s) ahead` : ''}`);
	if (n.updated) {
		const after = (g('log', '--format=%h %an %s', `--since=${new Date(n.updated + 60e3).toISOString()}`, `${baseRef}..HEAD`) ?? '').split('\n').filter(Boolean);
		if (after.length) todo.push(`${after.length} commit(s) after the note's last checkpoint (${after.slice(0, 3).join('; ')}) — read their diffs, then record them in the note`);
	}
	if (dirty.length && n.status === 'review') todo.push('in review with uncommitted changes — someone kept working after the PR step');
	else if (dirty.length) todo.push('uncommitted changes — read their diff before writing more code (work the note may not know about)');
	const up = g('rev-parse', '--verify', '-q', `${remote}/${branch}`);
	if (up) {
		const [onlyRemote, onlyLocal] = (g('rev-list', '--left-right', '--count', `${remote}/${branch}...HEAD`) ?? '0\t0').split(/\s+/).map(Number);
		out.push(`remote: ${remote}/${branch} exists${onlyRemote || onlyLocal ? ` — ${onlyRemote} commit(s) only there, ${onlyLocal} only here` : ', in sync'}`);
		if (onlyRemote) todo.push(`${onlyRemote} commit(s) on ${remote}/${branch} that are not here (someone pushed) — pull them before going on`);
		if (!n.pr) todo.push(`the branch is pushed but the note has no PR — look for an open PR on ${branch} before creating one`);
	} else out.push('remote: branch not pushed');
	const report = path.join(notes, `${id}.check.md`);
	if (exists(report)) {
		const key = fs.readFileSync(report, 'utf8').match(/^Key: \S+@(\S+)/m)?.[1];
		const green = /^PASS/m.test(fs.readFileSync(report, 'utf8'));
		out.push(`check: last run ${green ? 'PASS' : 'FAIL'}${key && key !== fingerprint(wt) ? ', but the code changed since — run check again' : key ? ' on this code' : ''}`);
	} else out.push('check: never run');
	if (behind && n.status === 'review') todo.push(`the base moved ${behind} commit(s) — the PR may need ${cfg.git?.integrate ?? 'a rebase'} before merge`);
	console.log([...out, ...(todo.length ? todo.map((t) => `→ ${t}`) : ['→ nothing to reconcile: the note matches git'])].join('\n'));
}

function cmdStopCheck(args) {
	const id = args._[0] ?? die('usage: swf stop-check <id>');
	const { main, dir: notes } = notesDir(args);
	const d = stopDoubts(main, notes, id, loadConfig(main).cfg);
	console.log(d.length ? `doubt — ${d.join('; ')}` : 'ok — the evidence backs the status');
	if (d.length) process.exitCode = 1;
}

// ---------- friction box: agents note what made the tool itself hard to use ----------
function cmdFeedback(args) {
	const file = path.join(STATE_DIR, 'feedback.md');
	const text = args._.join(' ').replace(/\s+/g, ' ').trim();
	if (!text) {
		const lines = exists(file) ? fs.readFileSync(file, 'utf8').split('\n').filter((l) => l.startsWith('- ')) : [];
		return console.log(lines.slice(-Number(args.last ?? 20)).join('\n') || `no feedback yet (${file})`);
	}
	if (text.length > 600) die('feedback: one or two sentences (≤ 600 characters)');
	if (FEEDBACK_SECRET.some((re) => re.test(text))) die('feedback: looks like it contains a secret — leave it out');
	let project = '';
	try { project = path.basename(notesDir(args).main); } catch {}
	const z = (n) => String(n).padStart(2, '0'); const d = new Date();
	fs.mkdirSync(STATE_DIR, { recursive: true });
	if (!exists(file)) fs.writeFileSync(file, '# Friction notes — what made the factory itself hard to use\n\n');
	fs.appendFileSync(file, `- ${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())} · ${project || '—'}${args.item ? ` · ${args.item}` : ''} · ${text}\n`);
	console.log(`noted in ${file}`);
}
const FEEDBACK_SECRET = [/\b(sk|pk|ghp|gho|github_pat|xox[abp])[-_][A-Za-z0-9_-]{10,}/, /-----BEGIN [A-Z ]*PRIVATE KEY/, /\b(password|passwd|secret|token)\s*[:=]\s*\S{6,}/i, /AKIA[0-9A-Z]{16}/];

// ---------- time per step ----------
const dur = (ms) => { const m = Math.round(ms / 6e4); return m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${Math.floor(m / 1440)}d ${Math.floor((m % 1440) / 60)}h`; };
const STEP_LABEL = ['—', 'context', 'plan', 'worktree', 'implement', 'tests', 'verify', 'finish'];
function cmdTime(args) {
	const { dir } = notesDir(args);
	const id = args._[0];
	const note = id ? findNote(dir, id) : null;
	if (id && !note) die(`no note for ${id}`);
	const folder = path.join(dir, 'timeline');
	const stems = note ? [path.basename(note, '.md')] : exists(folder) ? fs.readdirSync(folder).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)) : [];
	const sum = { total: { agent: 0, you: 0, others: 0, silent: 0 }, steps: {} };
	let items = 0;
	for (const s of stems) {
		const segs = readTimeline(dir, s);
		if (!segs.length) continue;
		items++;
		const d = durations(segs);
		for (const k in sum.total) sum.total[k] += d.total[k];
		for (const [st, v] of Object.entries(d.steps)) { sum.steps[st] ??= { agent: 0, you: 0, others: 0, silent: 0 }; for (const k in v) sum.steps[st][k] += v[k]; }
	}
	if (!items) return console.log('no time recorded yet — it starts with the next status or step change');
	const line = (v) => [['agent', 'agent'], ['you', 'waiting on you'], ['others', 'blocked / PR open'], ['silent', 'no activity']].filter(([k]) => v[k] >= 6e4).map(([k, l]) => `${l} ${dur(v[k])}`).join(' · ') || 'under a minute';
	console.log([`${id ?? `${items} item(s)`}: ${line(sum.total)}`, ...Object.entries(sum.steps).sort((a, b) => a[0] - b[0]).map(([st, v]) => `  ${st} ${STEP_LABEL[st] ?? ''}: ${line(v)}`)].join('\n'));
}

// ---------- lessons: the same mistake twice becomes a check ----------
const lessonWords = (t) => new Set((t.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []).map((w) => w.slice(0, 7)));
function cmdLesson(args) {
	const { dir } = notesDir(args);
	const file = path.join(dir, 'lessons.md');
	const lines = exists(file) ? fs.readFileSync(file, 'utf8').split('\n').filter((l) => /^- L\d+ · /.test(l)) : [];
	const save = (all) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, `# Lessons\n\nMistakes that reached a review, a correction or a bug. "→" names what prevents a repeat.\n\n${all.join('\n')}\n`); };
	if (args._[0] === 'close') {
		const by = args._.slice(2).join(' ').replace(/\s+/g, ' ').trim();
		const i = lines.findIndex((l) => l.startsWith(`- ${args._[1]} · `));
		if (i < 0 || !by) die(`usage: ${CLI} lesson close <L-number> "<the check or rule that prevents it>"`);
		lines[i] = `${lines[i].split(' → ')[0]} → ${by}`;
		save(lines);
		return console.log(lines[i].slice(2));
	}
	const text = args._.join(' ').replace(/\s+/g, ' ').replaceAll(' → ', ' -> ').trim();
	if (!text) return console.log(lines.slice(-Number(args.last ?? 30)).join('\n') || 'no lessons yet');
	if (text.length > 300) die('lesson: one sentence (≤ 300 characters)');
	if (FEEDBACK_SECRET.some((re) => re.test(text))) die('lesson: looks like it contains a secret — leave it out');
	const words = lessonWords(text);
	const seen = lines.filter((l) => {
		const w = lessonWords(l.split(' → ')[0].split(' · ').slice(3).join(' '));
		const common = [...w].filter((x) => words.has(x)).length;
		return common >= 2 && common / Math.min(w.size, words.size) >= 0.5;
	});
	const d = new Date(); const z = (n) => String(n).padStart(2, '0');
	const no = Math.max(0, ...lines.map((l) => Number(l.match(/^- L(\d+)/)[1]))) + 1;
	save([...lines, `- L${no} · ${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} · ${args.item ?? '—'} · ${text}`]);
	console.log(`noted L${no}`);
	if (seen.length) console.log(`POSSIBLE REPEAT of:\n${seen.slice(-3).join('\n')}\nSame mistake → propose something that stops it (a check first, a text rule last). An earlier one already has "→"? Then that didn't work: propose a stronger one.`);
}

// ---------- origin: which change brought these lines ----------
function cmdOrigin(args) {
	if (typeof args.files !== 'string') die(`usage: ${CLI} origin --files <path[:from-to],…> [--base <ref>]`);
	const { main } = notesDir(args);
	const { cfg } = loadConfig(main);
	const def = `${cfg.git?.remote ?? 'origin'}/${cfg.git?.base ?? 'main'}`;
	const ref = args.base ?? (tryGit(main, ['rev-parse', '--verify', '-q', def]) ? def : 'HEAD');
	if (/^-/.test(ref) || !tryGit(main, ['rev-parse', '--verify', '-q', `${ref}^{commit}`])) die(`base ${ref} not found`);
	const label = (sha1) => {
		const [short, date, ...rest] = (tryGit(main, ['log', '-1', '--date=short', '--format=%h%x09%ad%x09%s', sha1]) ?? '').split('\t');
		const subject = rest.join(' ');
		// a merge commit may name the PR and the branch when the commit itself doesn't
		const merge = (tryGit(main, ['log', '--merges', '--ancestry-path', '--reverse', '--format=%s', `${sha1}..${ref}`]) ?? '').split('\n')[0];
		const own = `${subject} ${/#\d+|Merged PR \d+/.test(subject) ? '' : merge}`;
		const pr = own.match(/Merged PR (\d+)/)?.[1] ?? own.match(/(?:\(|pull request )#(\d+)/)?.[1];
		const item = own.match(/\b[A-Z][A-Z0-9]{1,9}-\d+\b/)?.[0];
		return `${short} ${date} ${subject}${pr ? ` · PR ${pr}` : ''}${item ? ` · item ${item}` : ''}`;
	};
	for (const spec of args.files.split(',').map((x) => x.trim()).filter(Boolean)) {
		const m = spec.match(/^(.+?)(?::(\d+)(?:-(\d+))?)?$/);
		const lines = m[2] ? `${m[2]},${m[3] ?? m[2]}` : null;
		const out = lines
			? tryGit(main, ['blame', '-w', '-M', '--porcelain', '-L', lines, ref, '--', m[1]])
			: tryGit(main, ['log', '-n', '5', '--format=%H', ref, '--', m[1]]);
		const shas = [...new Set((out ?? '').split('\n').map((l) => l.match(/^([0-9a-f]{40})\b/)?.[1]).filter(Boolean))];
		console.log(`${spec} (${lines ? 'last change of these lines' : 'last 5 changes of the file'}, on ${ref}):`);
		console.log(shas.length ? shas.slice(0, 8).map((x) => `  ${label(x)}`).join('\n') : '  nothing found — check the path and the line range on that ref');
	}
}

// ---------- today ----------
function cmdToday(args) {
	const date = typeof args.date === 'string' ? args.date : undefined;
	const only = args.project ? notesDir(args).main : undefined;
	console.log(buildToday({ date, project: only }));
}

// ---------- browser sign-in ----------
// Where the visual check keeps the app's saved sign-in (cookies + localStorage, written by Playwright MCP's
// browser_storage_state). Outside every repository, readable by the user only.
function cmdBrowserAuth(args) {
	const { main } = notesDir(args);
	const { cfg } = loadConfig(main);
	const dir = path.join(STATE_DIR, 'auth');
	fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
	try { fs.chmodSync(dir, 0o700); } catch {}
	const file = path.join(dir, `${(cfg.name ?? path.basename(main)).replace(/[^\w.-]+/g, '_')}.json`);
	if (args.clear) { fs.rmSync(file, { force: true }); return console.log(`cleared ${file}`); }
	console.log(`${file.split(path.sep).join('/')} — ${exists(file) ? `saved ${new Date(fs.statSync(file).mtimeMs).toISOString().slice(0, 16).replace('T', ' ')}` : 'none yet'}`);
}

function parseArgs(argv) {
	const args = { _: [] };
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a.startsWith('--')) {
			const [k, v] = a.slice(2).split('=');
			args[k] = v ?? (argv[i + 1] && !argv[i + 1].startsWith('--') && VALUE_FLAGS.includes(k) ? argv[++i] : true);
		} else args._.push(a);
	}
	return args;
}
const [cmd, ...rest] = process.argv.slice(2);
const args = parseArgs(rest);
try {
	switch (cmd) {
		case 'update': cmdUpdate(args); break;
		case 'install-global': cmdInstallGlobal(); break;
		case 'copy-ignored': cmdCopyIgnored(args); break;
		case 'doctor': cmdDoctor(args); break;
		case 'note': cmdNote(args); break;
		case 'notes': cmdNotes(args); break;
		case 'map': cmdMap(args); break;
		case 'check': cmdCheck(args); break;
		case 'worktree': cmdWorktree(args); break;
		case 'track': cmdTrack(args); break;
		case 'auto': cmdAuto(args); break;
		case 'cost': await cmdCost(args); break;
		case 'review': cmdReview(args); break;
		case 'night': await cmdNight(args); break;
		case 'rules': cmdRules(args); break;
		case 'stop-check': cmdStopCheck(args); break;
		case 'reconcile': cmdReconcile(args); break;
		case 'feedback': cmdFeedback(args); break;
		case 'time': cmdTime(args); break;
		case 'lesson': cmdLesson(args); break;
		case 'origin': cmdOrigin(args); break;
		case 'today': cmdToday(args); break;
		case 'browser-auth': cmdBrowserAuth(args); break;
		case 'init': cmdInit(args); break;
		case 'dashboard':
			if (args.ensure) await ensureDashboard({ port: Number(args.port) || PORT, open: !!args.open, bin: BIN });
			else startDashboard({ port: Number(args.port) || PORT, open: !!args.open, htmlFile: path.join(HOME, 'dashboard', 'index.html') });
			break;
		case 'version': case '--version': console.log(VERSION); break;
		default:
			console.log(`software-factory ${VERSION} — usage: swf <command>
  install-global                 install the swf-setup skill for every agent found on this machine
  init [--tracker github|jira|azure|markdown] [--vcs github|azure|gitlab|local] [--agents claude,codex,…] [--base main]
                                 write a starter .swf/config.json (the swf-setup skill does this interactively)
  update [--project dir] [--force] [--dry-run]   (re)generate skills and agents from .swf/config.json
  doctor [--project dir]         show the resolved config and the files that would be generated
  copy-ignored <worktree> [--from main] [--force]  copy local (ignored/untracked) files matching config.copyIgnored into a worktree; contents never printed
  check [<id>] [--path dir] [--only build,test,format] [--force] [--all]
                                 run the project's checks; prints PASS or only the failing lines; cached per code state
  worktree <id> --slug "<words>" [--base <ref>]
                                 branch, worktree and local config files for an item (reuses existing ones)
  track <id> --files a,b [--text-file f]
                                 quick | standard | full, from the files and words of the item
  auto <id>                      ok | no — may the item run without you (/swf-run)
  cost <id>                      tokens the item has used (Claude Code sessions)
  review <id> [stamp|status]     stamp the review files with the current code / is the review about the code as it is now
  map [status|stamp]             project map freshness (.swf/map, written by the swf-map skill)
  note <id> [--status s] [--step "4 — build"] [--pr url]  show or set a task note's header (Updated is set for you)
  notes sync [--dry-run]         close notes whose branch or PR is already merged
  today [--date YYYY-MM-DD] [--project dir]  the day's summary for a standup across projects
  rules [<id>] [--files a,b]     the scoped rules covering the item's changed files (or the given ones): one-line requirement each
  stop-check <id>                ok | doubt — does the evidence back the item's status (review, waiting, blocked, done)
  time [<id>]                    how long items stood on each step: agent working, waiting on you, blocked / PR open, no activity
  lesson "<mistake>" [--item <id>] | close <L-n> "<check>"   mistakes that slipped through; says when one looks like a repeat
  origin --files <path[:from-to],…>   which commit, PR and item last changed these lines (what caused a bug)
  reconcile <id>                 before resuming: the note vs git — uncommitted work, commits after the last checkpoint, pushed branch without a PR, stale check
  feedback ["<text>"] [--item id]  note friction with the factory itself (~/.swf/feedback.md); no text → the last notes
  night add <id…> | remove <id…|--all> | status    the queue for the night run and last night's results
  night run [--all] [--until 07:00] [--max n] [--limit 65] [--dry-run]
                                 run the queued items one by one with Claude Code, unattended: branch, commits, checks, reviews — no push, no PR
  night schedule [--at 23:00] [--remove]          run it every night (cron, or Windows Task Scheduler with wake-to-run)
  browser-auth [--clear]         path of the saved app sign-in for the visual check (outside the repo)
  dashboard [--port ${PORT}] [--open] [--ensure]  local board of task notes from every project`);
	}
} catch (e) {
	die(e.message);
}
