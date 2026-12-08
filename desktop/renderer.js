const byId = id => document.getElementById(id);
let mode = 'embed';
let selected = false;
function setMode(next) {
  mode = next;
  const adding = mode === 'embed';
  byId('embed').setAttribute('aria-pressed', adding);
  byId('verify').setAttribute('aria-pressed', !adding);
  byId('sourceLabel').textContent = adding ? '原始图片' : '待验证图片';
  byId('messageLabel').textContent = adding ? '水印文字' : '预期水印文字（需完全一致）';
  byId('submit').textContent = adding ? '添加并另存为 PNG' : '验证水印';
  byId('status').textContent = '';
}
byId('embed').onclick = () => setMode('embed');
byId('verify').onclick = () => setMode('verify');
byId('choose').onclick = async () => {
  const file = await window.watermark.choose();
  if (file) {
    selected = true;
    byId('filename').textContent = file;
    byId('status').textContent = '';
  }
};
const form = document.querySelector('form');
form.oninput = () => { byId('status').textContent = ''; };
form.onsubmit = async event => {
  event.preventDefault();
  const status = byId('status');
  if (!selected) {
    status.textContent = '请先选择图片。';
    byId('choose').focus();
    return;
  }
  byId('controls').disabled = true;
  status.textContent = '正在处理…';
  try {
    const result = await window.watermark.process({
      mode, text: byId('message').value, imageKey: byId('imageKey').valueAsNumber,
      markKey: byId('markKey').valueAsNumber
    });
    if (result.error) status.textContent = result.error;
    else if (result.canceled) status.textContent = '已取消保存。';
    else if (mode === 'embed') status.textContent = '已保存至 ' + result.path + '（水印长度 ' + result.bits + ' 位）';
    else status.textContent = result.match ? '验证通过，提取的水印与预期文字一致。' : '验证未通过，提取的水印与预期文字不匹配。';
  } catch (error) {
    status.textContent = error.message;
  } finally {
    byId('controls').disabled = false;
  }
};
