// Electron main process: one window, plus the few things a web page can't do
// alone (save files, bounce the Dock icon, take screenshots for the self-test).
//
// Flags:
//   --selftest            play a short game against the house bot, save screenshots
//                         and report.json to selftest/<theme>/, and exit 0 or 1
//   --theme=dark|light    force a color scheme (otherwise it follows the system)
//   --server=<url>        use this server instead of the one in src/config.js
//                         (the FORK_SERVER environment variable does the same)

import { app, BrowserWindow, dialog, ipcMain, nativeTheme, shell } from 'electron';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLIENT } from './src/config.js';

const here = dirname(fileURLToPath(import.meta.url));
const selftest = process.argv.includes('--selftest');
const flag = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const theme = flag('theme');
if (theme === 'dark' || theme === 'light') nativeTheme.themeSource = theme;

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 960,
    minHeight: 660,
    title: CLIENT.name,
    show: false,
    // What shows for a moment before the page paints: keep it equal to --bg in
    // src/styles.css (dark first, then light).
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0a0a0a' : '#ffffff',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: {
      preload: join(here, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // The self-test gets a throwaway session, so it never touches your login.
      partition: selftest ? 'selftest' : 'persist:fork',
    },
  });
  // The self-test window shows without taking focus from whatever you're doing.
  win.once('ready-to-show', () => (selftest ? win.showInactive() : win.show()));
  win.loadFile(join(here, 'src', 'index.html'));

  // Links open in the real browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (url.startsWith('file:')) return;
    e.preventDefault();
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
  });
}

const windowOf = (e) => BrowserWindow.fromWebContents(e.sender);

ipcMain.handle('flags', () => ({
  selftest,
  server: flag('server') || process.env.FORK_SERVER || null,
  platform: process.platform,
}));

ipcMain.handle('savePgn', async (e, { filename, text }) => {
  const r = await dialog.showSaveDialog(windowOf(e), {
    defaultPath: filename,
    filters: [{ name: 'PGN', extensions: ['pgn'] }],
  });
  if (r.canceled || !r.filePath) return false;
  writeFileSync(r.filePath, text);
  return true;
});

ipcMain.handle('attention', (e) => {
  const win = windowOf(e);
  if (!win || win.isFocused()) return;
  if (process.platform === 'darwin') app.dock?.bounce('informational');
  else win.flashFrame(true);
});

// Each theme gets its own folder, so a dark run and a light run don't overwrite
// each other's screenshots.
function selftestDir() {
  const dir = join(here, 'selftest', nativeTheme.shouldUseDarkColors ? 'dark' : 'light');
  mkdirSync(dir, { recursive: true });
  return dir;
}

ipcMain.handle('snap', async (e, name) => {
  const image = await windowOf(e).webContents.capturePage();
  const file = join(selftestDir(), `${name}.png`);
  writeFileSync(file, image.toPNG());
  return file;
});

ipcMain.handle('selftestDone', (e, report) => {
  const dir = selftestDir();
  const shown = `selftest/${basename(dir)}/`;
  writeFileSync(join(dir, 'report.json'), JSON.stringify(report, null, 2));
  for (const s of report.steps) console.log(`${s.ok ? 'ok  ' : 'FAIL'} ${s.name}${s.error ? `: ${s.error}` : ''}`);
  console.log(report.ok ? `\nSelf-test passed. Screenshots are in ${shown}` : `\nSelf-test failed. See ${shown}report.json and the screenshots next to it.`);
  app.exit(report.ok ? 0 : 1);
});

// The self-test reuses one account per server, kept in selftest/accounts.json
// (git-ignored), instead of making a new account every run.
const accountsFile = join(here, 'selftest', 'accounts.json');
const readAccounts = () => {
  try {
    return JSON.parse(readFileSync(accountsFile, 'utf8'));
  } catch {
    return {};
  }
};
ipcMain.handle('selftestAccount', (e, server, account) => {
  const all = readAccounts();
  if (!account) return all[server] ?? null;
  mkdirSync(join(here, 'selftest'), { recursive: true });
  writeFileSync(accountsFile, JSON.stringify({ ...all, [server]: account }, null, 2));
  return account;
});

if (selftest) {
  setTimeout(() => {
    console.error('Self-test timed out after 120 seconds. Is the server reachable? (--server=..., or DEFAULT_SERVER in src/config.js)');
    app.exit(1);
  }, 120_000).unref();
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
