import json
import os
from pathlib import Path
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


def process(job):
    import cv2
    import numpy as np
    from blind_watermark import WaterMark, bw_notes

    bw_notes.close()
    source = Path(job["source"])
    image = cv2.imdecode(np.fromfile(source, dtype=np.uint8), cv2.IMREAD_UNCHANGED)
    if image is None or image.dtype != np.uint8:
        raise ValueError("请选择可读取的 8 位图片。")
    if image.ndim == 2:
        image = cv2.cvtColor(image, cv2.COLOR_GRAY2BGR)
    mark = WaterMark(password_img=job["imageKey"], password_wm=job["markKey"])
    mark.read_wm(job["text"], mode="str")
    height, width = image.shape[:2]
    if mark.wm_size >= ((height + 1) // 8) * ((width + 1) // 8):
        raise ValueError("图片容量不足，请缩短水印文字或选择更大的图片。")
    if job["mode"] == "verify":
        # read_wm and extract both use the same shuffled bit order in the core.
        scores = mark.bwm_core.extract(image, mark.wm_size)
        return {"match": bool(np.array_equal(scores >= 0.5, mark.wm_bit))}

    target = Path(job["target"])
    if target.resolve() == source.resolve() or target.exists() and target.samefile(source):
        raise ValueError("请选择其他文件名，以保留输入图片。")
    mark.read_img(img=image)
    pixels = np.rint(mark.embed()).clip(0, 255).astype(np.uint8)
    ok, encoded = cv2.imencode(".png", pixels)
    if not ok:
        raise ValueError("PNG 编码失败。")
    with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as tmp:
        temp_path = Path(tmp.name)
    try:
        encoded.tofile(temp_path)
        os.replace(temp_path, target)
    finally:
        temp_path.unlink(missing_ok=True)
    return {"path": str(target), "bits": int(mark.wm_size)}


if __name__ == "__main__":
    try:
        print(json.dumps(process(json.load(sys.stdin))))
    except ModuleNotFoundError as exc:
        print(json.dumps({"error": f"缺少 Python 模块 {exc.name}，请安装 requirements.txt 中的依赖。"}))
    except Exception as exc:
        print(json.dumps({"error": str(exc)}))
