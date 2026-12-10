const byId = id => document.getElementById(id);
let mode = 'embed';
let singleFile = '';
let batchFiles = [];
const records = [];
function recordResult(file, result) {
  const points = value => Array.from(value || '').slice(0, 64)
    .map(char => 'U+' + char.codePointAt(0).toString(16).toUpperCase().padStart(4, '0'));
  records.push({ time: new Date().toISOString(), mode, file: file.split(/[\\/]/).pop(),
    inputPoints: points(byId('message').value), worker: result.diagnostics || null,
    receivedPoints: points(result.text), match: result.match, error: result.error,
    displayed: byId('status').textContent.slice(0, 512) });
  if (records.length > 50) records.shift();
  byId('exportLog').disabled = false;
  byId('exportStatus').textContent = '';
}
byId('exportLog').onclick = async () => {
  try {
    const saved = await window.watermark.exportDiagnostics(records);
    byId('exportStatus').textContent = saved ? '诊断日志已保存。' : '';
  } catch (error) {
    byId('exportStatus').textContent = '日志导出失败：' + error.message;
  }
};
function showSelection() {
  byId('filename').textContent = (mode === 'batch'
    ? batchFiles.length && '已选择 ' + batchFiles.length + ' 张图片'
    : singleFile) || '尚未选择文件';
}
function setMode(next) {
  mode = next;
  const adding = mode !== 'verify';
  for (const name of ['embed', 'batch', 'verify']) byId(name).setAttribute('aria-pressed', mode === name);
  byId('choose').textContent = mode === 'batch' ? '选择多张图片…' : '选择图片…';
  showSelection();
  byId('results').replaceChildren();
  byId('sourceLabel').textContent = adding ? '原始图片' : '待验证图片';
  byId('messageLabel').textContent = adding ? '水印文字' : '预期文字（可选，填写后同时比对）';
  byId('message').required = adding;
  byId('lengthField').hidden = adding;
  byId('bits').disabled = adding;
  byId('submit').textContent = adding ? '添加并另存为 PNG' : '提取水印';
  if (mode === 'batch') byId('submit').textContent = '选择输出目录并开始';
  byId('status').textContent = '';
}
byId('embed').onclick = () => setMode('embed');
byId('batch').onclick = () => setMode('batch');
byId('verify').onclick = () => setMode('verify');
byId('choose').onclick = async () => {
  const files = await window.watermark.choose(mode === 'batch');
  if (files) {
    if (mode === 'batch') batchFiles = files;
    else singleFile = files[0];
    showSelection();
    byId('results').replaceChildren();
    byId('status').textContent = '';
  }
};
window.watermark.onProgress(item => {
  const list = byId('results');
  const follow = list.scrollHeight - list.clientHeight - list.scrollTop <= 2;
  byId('status').textContent = '已处理 ' + item.done + ' / ' + item.total;
  recordResult(item.file, item);
  const row = document.createElement('li');
  row.textContent = item.error ? item.file + '：失败，' + item.error : '已保存：' + item.path;
  list.append(row);
  if (follow) list.scrollTop = list.scrollHeight;
});
const form = document.querySelector('form');
form.oninput = () => { byId('status').textContent = ''; };
form.onsubmit = async event => {
  event.preventDefault();
  const status = byId('status');
  if (!(mode === 'batch' ? batchFiles.length : singleFile)) {
    status.textContent = '请先选择图片。';
    byId('choose').focus();
    return;
  }
  byId('controls').disabled = true;
  byId('results').replaceChildren();
  status.textContent = '正在处理…';
  try {
    const result = await window.watermark.process({
      mode, text: byId('message').value, imageKey: byId('imageKey').valueAsNumber,
      markKey: byId('markKey').valueAsNumber, bits: byId('bits').valueAsNumber || null
    });
    if (result.error) status.textContent = result.error;
    else if (result.canceled) status.textContent = '已取消保存。';
    else if (mode === 'batch') status.textContent = '成功 ' + result.success + ' 张，失败 ' + result.failed + ' 张。输出目录：' + result.directory;
    else if (mode === 'embed') status.textContent = '已保存至 ' + result.path + '（水印长度 ' + result.bits + ' 位）';
    else {
      const verdict = result.match === null ? '已读取水印位' : result.match ? '验证通过' : '验证未通过';
      const value = result.text !== undefined
        ? '提取的水印文字：' + result.text
        : '提取值无法解码为 UTF-8，原始字节（十六进制）：' + result.hex;
      status.textContent = verdict + '\n' + value;
    }
    if (!result.canceled && mode !== 'batch') recordResult(singleFile, result);
  } catch (error) {
    status.textContent = error.message;
    recordResult(singleFile, { error: error.message });
  } finally {
    byId('controls').disabled = false;
  }
};
