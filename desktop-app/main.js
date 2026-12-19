// Teleprompter — programa para computador (Windows e Mac)
// Serenidade Lab por @carolinereisg
const { app, BrowserWindow, ipcMain, dialog, shell, session, systemPreferences, protocol, net } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

// Testes automáticos: câmera e microfone simulados
if (process.env.TP_FAKE_MEDIA) {
  app.commandLine.appendSwitch('use-fake-device-for-media-stream');
  app.commandLine.appendSwitch('use-fake-ui-for-media-stream');
}

// Endereço interno seguro (tp://app/...) para a tela, o gesto e os vídeos gravados
protocol.registerSchemesAsPrivileged([{
  scheme: 'tp',
  privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true }
}]);
const APP_DIR = path.join(__dirname, 'app');
const playable = new Set();

let win = null;
const files = new Map();
let nextId = 1;

const settingsPath = () => path.join(app.getPath('userData'), 'pastas.json');
function readSettings() {
  try { return JSON.parse(fs.readFileSync(settingsPath(), 'utf8')); } catch { return {}; }
}
function writeSettings(s) {
  try { fs.writeFileSync(settingsPath(), JSON.stringify(s, null, 2)); } catch {}
}
function currentFolder() {
  const s = readSettings();
  if (s.folder && fs.existsSync(s.folder)) return s.folder;
  const d = path.join(app.getPath('videos'), 'Teleprompter');
  fs.mkdirSync(d, { recursive: true });
  return d;
}
function uniquePath(dir, name) {
  let p = path.join(dir, name);
  const ext = path.extname(name), base = path.basename(name, ext);
  for (let i = 2; fs.existsSync(p); i++) p = path.join(dir, `${base}_${i}${ext}`);
  return p;
}

async function createWindow() {
  if (process.platform === 'darwin') {
    try {
      await systemPreferences.askForMediaAccess('camera');
      await systemPreferences.askForMediaAccess('microphone');
    } catch {}
  }
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#f6f3fa',
    title: 'Teleprompter',
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });
  win.setMenuBarVisibility(false);
  win.loadURL('tp://app/index.html');

  // Links externos (Instagram) abrem no navegador
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (/^https?:/.test(url)) { e.preventDefault(); shell.openExternal(url); }
  });
  // Fechar durante uma gravação: pergunta antes
  win.webContents.on('will-prevent-unload', e => {
    const r = dialog.showMessageBoxSync(win, {
      type: 'warning',
      buttons: ['Continuar gravando', 'Fechar mesmo assim'],
      defaultId: 0,
      cancelId: 0,
      message: 'Há uma gravação em andamento.',
      detail: 'Se fechar agora, o vídeo pode ficar incompleto.'
    });
    if (r === 1) e.preventDefault();
  });
}

app.whenReady().then(() => {
  // Cabeçalhos de isolamento: deixam a transcrição usar vários núcleos do processador
  const withHeaders = async (resP, extra) => {
    const res = await resP;
    const h = new Headers(res.headers);
    for (const [k, v] of Object.entries(extra)) h.set(k, v);
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
  };
  protocol.handle('tp', req => {
    const u = new URL(req.url);
    if (u.host === 'app') {
      const p = path.normalize(path.join(APP_DIR, decodeURIComponent(u.pathname)));
      if (!p.startsWith(APP_DIR)) return new Response('Proibido', { status: 403 });
      return withHeaders(net.fetch(pathToFileURL(p).toString()), {
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'credentialless',
        'Cross-Origin-Resource-Policy': 'same-origin'
      });
    }
    if (u.host === 'video') {
      const p = decodeURIComponent(u.pathname.slice(1));
      if (!playable.has(p)) return new Response('Proibido', { status: 403 });
      return withHeaders(net.fetch(pathToFileURL(p).toString(), { headers: req.headers }), {
        'Access-Control-Allow-Origin': '*',
        'Cross-Origin-Resource-Policy': 'cross-origin'
      });
    }
    return new Response('Não encontrado', { status: 404 });
  });
  const allowed = ['media', 'fullscreen', 'clipboard-sanitized-write', 'speaker-selection'];
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(allowed.includes(perm)));
  session.defaultSession.setPermissionCheckHandler((wc, perm) => allowed.includes(perm) || perm === 'media');
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => app.quit());

// ---------- Pasta e arquivos de vídeo ----------
ipcMain.handle('folder:get', () => currentFolder());
ipcMain.handle('folder:choose', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Onde salvar os vídeos',
    defaultPath: currentFolder(),
    properties: ['openDirectory', 'createDirectory']
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const s = readSettings();
  s.folder = r.filePaths[0];
  writeSettings(s);
  return s.folder;
});
ipcMain.handle('folder:open', () => shell.openPath(currentFolder()));
ipcMain.handle('file:open', (e, name) => {
  const p = uniquePath(currentFolder(), String(name).replace(/[\\/:*?"<>|]/g, '_'));
  const id = nextId++;
  files.set(id, { fd: fs.openSync(p, 'w'), path: p });
  return { id, path: p, name: path.basename(p) };
});
ipcMain.handle('file:write', (e, id, data) => {
  const f = files.get(id);
  if (!f) throw new Error('Arquivo de gravação não está aberto.');
  fs.writeSync(f.fd, Buffer.from(data));
  return true;
});
ipcMain.handle('file:writeAt', (e, id, pos, data) => {
  const f = files.get(id);
  if (!f) throw new Error('Arquivo de gravação não está aberto.');
  const b = Buffer.from(data);
  fs.writeSync(f.fd, b, 0, b.length, pos);
  return true;
});
ipcMain.handle('file:close', (e, id) => {
  const f = files.get(id);
  if (!f) return null;
  fs.closeSync(f.fd);
  files.delete(id);
  playable.add(f.path);
  return { path: f.path, url: 'tp://video/' + encodeURIComponent(f.path), size: fs.statSync(f.path).size };
});
ipcMain.handle('file:show', (e, p) => { if (p && fs.existsSync(p)) shell.showItemInFolder(p); });
