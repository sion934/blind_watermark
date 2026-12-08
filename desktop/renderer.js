const byId = id => document.getElementById(id);
let mode = 'embed';
let singleFile = '';
let batchFiles = [];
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
  byId('messageLabel').textContent = adding ? '水印文字' : '预期水印文字（需完全一致）';
  byId('submit').textContent = adding ? '添加并另存为 PNG' : '验证水印';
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
  byId('status').textContent = '已处理 ' + item.done + ' / ' + item.total;
  const row = document.createElement('li');
  row.textContent = item.error ? item.file + '：失败，' + item.error : '已保存：' + item.path;
  byId('results').append(row);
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
      markKey: byId('markKey').valueAsNumber
    });
    if (result.error) status.textContent = result.error;
    else if (result.canceled) status.textContent = '已取消保存。';
    else if (mode === 'batch') status.textContent = '成功 ' + result.success + ' 张，失败 ' + result.failed + ' 张。输出目录：' + result.directory;
    else if (mode === 'embed') status.textContent = '已保存至 ' + result.path + '（水印长度 ' + result.bits + ' 位）';
    else status.textContent = result.match ? '验证通过，提取的水印与预期文字一致。' : '验证未通过，提取的水印与预期文字不匹配。';
  } catch (error) {
    status.textContent = error.message;
  } finally {
    byId('controls').disabled = false;
  }
};
