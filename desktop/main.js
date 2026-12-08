const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const { spawn } = require('node:child_process');
const { existsSync } = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const windows = process.platform === 'win32';
const venv = path.join(root, '.venv', windows ? 'Scripts/python.exe' : 'bin/python');

function runWorker(job) {
  const python = process.env.BWM_PYTHON || (existsSync(venv) ? venv : windows ? 'python' : 'python3');
  return new Promise((resolve, reject) => {
    const child = spawn(python, [path.join(__dirname, 'worker.py')], {
      windowsHide: true, env: { ...process.env, PYTHONUTF8: '1' }
    });
    let output = '';
    let errors = '';
    child.stdout.setEncoding('utf8').on('data', chunk => output += chunk);
    child.stderr.setEncoding('utf8').on('data', chunk => errors += chunk);
    child.on('error', () => reject(new Error('无法启动 Python，请检查解释器路径。')));
    child.stdin.on('error', reject);
    child.on('close', code => {
      try {
        if (code !== 0) throw new Error(errors.trim() || 'Python 进程意外退出。');
        resolve(JSON.parse(output));
      } catch (error) {
        reject(error);
      }
    });
    child.stdin.end(JSON.stringify(job));
  });
}

function openWindow() {
  const win = new BrowserWindow({
    width: 760, height: 760, minWidth: 460, minHeight: 520, autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true }
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
  win.loadFile(path.join(__dirname, 'index.html'));
}

let source;
ipcMain.handle('choose-image', async event => {
  const { filePaths } = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
    properties: ['openFile'], filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'bmp', 'webp'] }]
  });
  if (filePaths.length) source = filePaths[0];
  return filePaths.length ? source : null;
});

ipcMain.handle('process-image', async (event, { mode, text, imageKey, markKey }) => {
  if (!source || !['embed', 'verify'].includes(mode) || typeof text !== 'string' || !text.trim()
      || ![imageKey, markKey].every(n => Number.isInteger(n) && n >= 0 && n <= 4294967295)) {
    return { error: '请选择图片，并输入水印文字和有效密钥。' };
  }
  const job = { source, mode, text, imageKey, markKey };
  if (mode === 'embed') {
    const { dir, name } = path.parse(source);
    const { canceled, filePath } = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), {
      defaultPath: path.join(dir, name + '-watermarked.png'), filters: [{ name: 'PNG', extensions: ['png'] }]
    });
    if (canceled) return { canceled: true };
    if (path.extname(filePath).toLowerCase() !== '.png') return { error: '请使用 .png 文件扩展名。' };
    job.target = filePath;
  }
  try {
    return await runWorker(job);
  } catch (error) {
    return { error: error.message };
  }
});

app.whenReady().then(openWindow);
app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) openWindow(); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
