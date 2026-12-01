// Makes a new Fork client from starter/: copies it, names it, installs it,
// checks the network and commits it. Then it prints what to do next.
//
//   node make-client.mjs --name "Graphite"
//   node make-client.mjs --name "Graphite" --dir "~/graphite" --mark "◐"
//
// It works the same in bash, zsh, PowerShell and cmd. If it's cut off partway
// (a slow download, a tool timeout), run the same command again: it carries on.

import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const say = (s = '') => console.log(s);
const fail = (s) => {
  console.error(`\n${s}`);
  process.exit(1);
};

// ---------------------------------------------------------------- Node version

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  fail(`Fork needs Node 22.13 or newer, and this is Node ${process.versions.node}.
Install the current LTS, then run this command again:
  - Mac with Homebrew:  brew install node
  - Windows:            winget install OpenJS.NodeJS.LTS
  - Anything else:      the installer at https://nodejs.org
If "node --version" still shows the old version afterwards, quit and reopen the
terminal or coding agent (in Claude Code, "claude --continue" picks up here).`);
}

// ---------------------------------------------------------------- arguments

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const m = /^--([a-z]+)(?:=(.*))?$/s.exec(argv[i]);
    if (!m) fail(`Unexpected argument: ${argv[i]}`);
    out[m[1]] = m[2] ?? argv[++i];
    if (out[m[1]] === undefined) fail(`--${m[1]} needs a value.`);
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const name = (args.name ?? '').trim();
if (!name) {
  fail(`Give the client a name, for example:
  node make-client.mjs --name "Graphite"
Optional: --dir "<folder>" (default: a folder named after it in your home folder)
          --mark "<glyph>" (shown in the corner, e.g. "♜")`);
}
if (name.length > 40) fail(`"${name}" is ${name.length} characters; the network shows at most 40. Pick a shorter name.`);

const slug =
  name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9\s_-]/g, '')
    .trim()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '') || 'fork-client';

const repo = dirname(fileURLToPath(import.meta.url));
const starter = join(repo, 'starter');
const expandHome = (p) => (p === '~' ? homedir() : p.replace(/^~(?=[\\/])/, homedir()));
const dir = resolve(expandHome(args.dir ?? join(homedir(), slug)));

const inside = (child, parent) => {
  const r = relative(parent, child);
  return r === '' || (!r.startsWith('..') && !r.startsWith(sep) && !/^[a-zA-Z]:/.test(r));
};
if (inside(dir, repo)) fail(`Put the client outside this repository (it's a separate project): ${dir} is inside ${repo}.`);

say(`Making "${name}" in ${dir}`);
say('This downloads about 100 MB (Electron) and can take a few minutes. If it gets');
say('cut off, run the same command again: it carries on where it stopped.\n');

// ---------------------------------------------------------------- 1. copy

const isClient = (d) => existsSync(join(d, 'package.json')) && existsSync(join(d, 'src', 'net', 'fork-client.js'));
const SKIP = new Set(['node_modules', 'dist', 'selftest', '.DS_Store']);

if (existsSync(dir) && readdirSync(dir).length > 0) {
  if (!isClient(dir)) fail(`${dir} already exists and has other files in it. Pick another folder with --dir.`);
  say('1. Copy the starter: already there, carrying on.');
} else {
  cpSync(starter, dir, {
    recursive: true,
    filter: (src) => !SKIP.has(relative(starter, src).split(/[\\/]/)[0]),
  });
  say('1. Copy the starter: done.');
}

// ---------------------------------------------------------------- 2. name

const jsString = (s) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
const edit = (file, fn) => {
  const path = join(dir, file);
  const before = readFileSync(path, 'utf8');
  const after = fn(before);
  if (after !== before) writeFileSync(path, after);
};

edit('src/config.js', (s) => {
  // Function replacers, so a "$" in the name is taken literally.
  s = s.replace(/^(\s*name:\s*)'(?:[^'\\]|\\.)*'/m, (_, lead) => lead + jsString(name));
  if (args.mark) s = s.replace(/^(\s*mark:\s*)'(?:[^'\\]|\\.)*'/m, (_, lead) => lead + jsString(args.mark.trim()));
  return s;
});
edit('package.json', (s) => {
  const pkg = JSON.parse(s);
  pkg.name = slug;
  pkg.productName = name;
  return `${JSON.stringify(pkg, null, 2)}\n`;
});
const html = name.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
edit('src/index.html', (s) => s.replace(/<title>[^<]*<\/title>/, () => `<title>${html}</title>`));
say(`2. Name it: "${name}" in src/config.js, package.json and the window title.`);

// ---------------------------------------------------------------- 3. install

// On Windows, npm is npm.cmd, which only runs through a shell.
const run = (cmd, cmdArgs, opts = {}) =>
  spawnSync(cmd, cmdArgs, { cwd: dir, stdio: 'inherit', shell: process.platform === 'win32', ...opts });

const electronOk = () =>
  spawnSync(process.execPath, ['-e', "require('fs').statSync(require('electron'))"], { cwd: dir, stdio: 'ignore' }).status === 0;

say('3. Install (npm install, which also downloads Electron):\n');
if (run('npm', ['install', '--no-audit', '--no-fund']).status !== 0) {
  fail('npm install failed (the error is above). Fix what it says, or run this same command again if it was a network hiccup.');
}
if (!electronOk()) {
  say('\nElectron is missing or half-downloaded; fetching it again.\n');
  // Node itself is a real executable: no shell, so a path like C:\Program Files\nodejs\node.exe works.
  run(process.execPath, [join('node_modules', 'electron', 'install.js')], { shell: false });
  if (!electronOk()) {
    fail(`Electron still isn't installed. Delete the folder ${join(dir, 'node_modules', 'electron')} and run this same command again.`);
  }
}
say('\n   Installed. (A deprecation warning for chessground is expected; ignore it.)');

// ---------------------------------------------------------------- 4. network

const server = /DEFAULT_SERVER\s*=\s*'([^']+)'/.exec(readFileSync(join(dir, 'src', 'config.js'), 'utf8'))?.[1];
let online = false;
try {
  const r = await fetch(`${server}/api/status`, { signal: AbortSignal.timeout(15_000) });
  const status = await r.json();
  online = status?.name === 'Fork';
  if (online) say(`4. Check the network: ${server} is up${status.online != null ? ` (${status.online} online)` : ''}.`);
} catch {
  // reported below
}
if (!online) {
  say(`4. Check the network: ${server} didn't answer.
   Start a local server from this repository instead, in the background (it keeps running):
     npm --prefix "${join(repo, 'server')}" install
     npm --prefix "${repo}" run server
   Then add --server=http://localhost:8787 to the selftest and open commands below.`);
}

// ---------------------------------------------------------------- 5. git

const git = (gitArgs) => spawnSync('git', gitArgs, { cwd: dir, encoding: 'utf8' });
if (git(['--version']).status !== 0) {
  say("5. Commit: git isn't installed, so this folder isn't a git repository. That's fine.");
} else {
  if (!existsSync(join(dir, '.git'))) git(['init', '-q']);
  git(['add', '-A']);
  const hasIdentity = git(['config', 'user.email']).status === 0;
  const hasChanges = git(['diff', '--cached', '--quiet']).status === 1;
  if (!hasChanges) say('5. Commit: nothing new to commit.');
  else if (!hasIdentity) {
    say("5. Commit: git doesn't know the user's name and email, so nothing was committed.");
    say("   That's fine; don't change their git settings.");
  } else if (git(['commit', '-qm', `Start ${name} from the Fork starter client`]).status === 0) {
    say('5. Commit: done.');
  } else say('5. Commit: git commit failed; carry on without it.');
}

// ---------------------------------------------------------------- next steps

const flag = online ? '' : ' --server=http://localhost:8787';
say(`
Done. "${name}" is in ${dir}

Next (AGENTS.md steps 5 to 7):
  a. Personalise it: src/config.js (mark, a board palette of its own),
     src/styles.css (the colour tokens at the top, dark and light), and
     backgroundColor in main.js. Keep every data-action attribute.
  b. Check it. From that folder, one after the other:
       cd "${dir}"
       npm run selftest -- --theme=dark${flag}
       npm run selftest -- --theme=light${flag}
     Each must print "Self-test passed". Then open and look at the PNGs in
     selftest/dark/ and selftest/light/, fix what looks off, and run them again.
  c. Open it for the user (this returns at once; the window stays open):
       npm run open${flag ? ' --' + flag : ''}
`);
