// Electron main process: one window, plus the few things a web page can't do
// alone (save files, bounce the Dock icon, take screenshots for the self-test).
//
// Flags:
//   --selftest            play a short game against the house bot, save screenshots
//                         to selftest/, write selftest/report.json, and exit 0 or 1
//   --theme=dark|light    force a color scheme (handy for screenshots)
// Environment:
//   FORK_SERVER           server to use instead of the one in src/config.js

import { app, BrowserWindow, dialog, ipcMain, nativeTheme, shell } from 'electron';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const selftest = process.argv.includes('--selftest');
const theme = process.argv.find((a) => a.startsWith('--theme='))?.split('=')[1];
if (theme === 'dark' || theme === 'light') nativeTheme.themeSource = theme;

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 960,
    minHeight: 660,
    title: 'Fork',
    show: false,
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
  server: process.env.FORK_SERVER || null,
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

ipcMain.handle('snap', async (e, name) => {
  const image = await windowOf(e).webContents.capturePage();
  mkdirSync(join(here, 'selftest'), { recursive: true });
  const file = join(here, 'selftest', `${name}.png`);
  writeFileSync(file, image.toPNG());
  return file;
});

ipcMain.handle('selftestDone', (e, report) => {
  mkdirSync(join(here, 'selftest'), { recursive: true });
  writeFileSync(join(here, 'selftest', 'report.json'), JSON.stringify(report, null, 2));
  for (const s of report.steps) console.log(`${s.ok ? 'ok  ' : 'FAIL'} ${s.name}${s.error ? `: ${s.error}` : ''}`);
  console.log(report.ok ? '\nSelf-test passed. Screenshots are in selftest/.' : '\nSelf-test failed. See selftest/report.json and the screenshots in selftest/.');
  app.exit(report.ok ? 0 : 1);
});

if (selftest) {
  setTimeout(() => {
    console.error('Self-test timed out after 120 seconds. Is the server running? (FORK_SERVER, or DEFAULT_SERVER in src/config.js)');
    app.exit(1);
  }, 120_000).unref();
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
