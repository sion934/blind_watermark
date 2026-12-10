const { app, BrowserWindow, dialog, ipcMain, screen } = require('electron');
const { spawn } = require('node:child_process');
const { existsSync } = require('node:fs');
const fs = require('node:fs/promises');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const windows = process.platform === 'win32';
const venv = path.join(root, '.venv', windows ? 'Scripts/python.exe' : 'bin/python');

function runWorker(job) {
  const python = process.env.BWM_PYTHON || (existsSync(venv) ? venv : windows ? 'python' : 'python3');
  return new Promise((resolve, reject) => {
    const bundled = app.isPackaged && windows;
    const command = bundled ? path.join(process.resourcesPath, 'worker', 'worker.exe') : python;
    const child = spawn(command, bundled ? [] : [path.join(__dirname, 'worker.py')], {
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
    // ASCII-only JSON also works with older Windows workers using the local code page.
    const request = JSON.stringify(job).replace(/[^\x00-\x7f]/g, char =>
      '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'));
    child.stdin.end(request, 'utf8');
  });
}

function openWindow() {
  const { width, height } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workAreaSize;
  const win = new BrowserWindow({
    width: Math.min(1000, width), height: Math.min(900, height),
    minWidth: Math.min(460, width), minHeight: Math.min(520, height), autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true }
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
  win.loadFile(path.join(__dirname, 'index.html'));
}

let source;
ipcMain.handle('export-diagnostics', async (event, records) => {
  const sender = event.sender;
  let fonts = null;
  if (!sender.debugger.isAttached()) {
    let attached = false;
    try {
      sender.debugger.attach();
      attached = true;
      const send = (method, params) => sender.debugger.sendCommand(method, params);
      await send('DOM.enable');
      await send('CSS.enable');
      const { root } = await send('DOM.getDocument');
      const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#status' });
      fonts = (await send('CSS.getPlatformFontsForNode', { nodeId })).fonts;
    } catch (error) {
      fonts = { error: error.message };
    } finally {
      if (attached) sender.debugger.detach();
    }
  }
  const { canceled, filePath } = await dialog.showSaveDialog(BrowserWindow.fromWebContents(sender), {
    title: '导出诊断日志', defaultPath: 'watermark-diagnostics.json',
    filters: [{ name: 'JSON 日志', extensions: ['json'] }]
  });
  if (!canceled) {
    await fs.writeFile(filePath, JSON.stringify({ version: app.getVersion(), packaged: app.isPackaged,
      electron: process.versions.electron, platform: process.platform, arch: process.arch,
      statusFontsAtExport: fonts, records }, null, 2), 'utf8');
  }
  return !canceled;
});
let batchFiles = [];
ipcMain.handle('choose-image', async (event, multiple) => {
  const { filePaths } = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
    properties: multiple ? ['openFile', 'multiSelections'] : ['openFile'],
    filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'bmp', 'webp'] }]
  });
  if (!filePaths.length) return null;
  if (multiple) batchFiles = filePaths;
  else source = filePaths[0];
  return filePaths;
});

async function reserveTarget(directory, sourceFile) {
  const stem = path.parse(sourceFile).name + '-watermarked';
  for (let n = 1; ; n++) {
    const target = path.join(directory, stem + (n === 1 ? '' : '-' + n) + '.png');
    try {
      const handle = await fs.open(target, 'wx');
      await handle.close();
      return target;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
}

async function processBatch(event, files, settings) {
  const { canceled, filePaths } = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
    title: '选择批量输出目录', properties: ['openDirectory', 'createDirectory']
  });
  if (canceled) return { canceled: true };
  let success = 0;
  for (const [index, file] of files.entries()) {
    let target;
    let result;
    try {
      target = await reserveTarget(filePaths[0], file);
      result = await runWorker({ ...settings, mode: 'embed', source: file, target });
      if (result.error) throw new Error(result.error);
      success++;
    } catch (error) {
      result = { diagnostics: result?.diagnostics, error: error.message };
      if (target) await fs.unlink(target).catch(() => {});
    }
    if (!event.sender.isDestroyed()) {
      event.sender.send('batch-progress', { file, ...result, done: index + 1, total: files.length });
    }
  }
  return { success, failed: files.length - success, directory: filePaths[0] };
}

ipcMain.handle('process-image', async (event, { mode, text, bits, imageKey, markKey }) => {
  if (!(mode === 'batch' ? batchFiles.length : source) || !['batch', 'embed', 'verify'].includes(mode) || typeof text !== 'string' || (mode !== 'verify' && !text.trim())
      || ![imageKey, markKey].every(n => Number.isInteger(n) && n >= 0 && n <= 4294967295)) {
    return { error: '请选择图片，并输入水印文字和有效密钥。' };
  }
  if (mode === 'batch') return processBatch(event, batchFiles, { text, imageKey, markKey });
  const job = { source, mode, text, bits, imageKey, markKey };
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
