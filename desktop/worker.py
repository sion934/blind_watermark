import json
import os
from pathlib import Path
import sys
import struct
import tempfile
import zlib

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

# Private PNG ancillary chunk containing the bit count, never the watermark text.
LENGTH_CHUNK = b"bwML"


def stored_length(data):
    if bytes(data[:8]) != b"\x89PNG\r\n\x1a\n":
        return None
    offset = 8
    while offset + 12 <= len(data):
        size, kind = struct.unpack_from(">I4s", data, offset)
        end = offset + 12 + size
        if end > len(data) or kind == b"IEND":
            break
        if kind == LENGTH_CHUNK and size == 4:
            length, crc = struct.unpack_from(">II", data, offset + 8)
            if crc == zlib.crc32(data[offset + 4:end - 4]):
                return length
        offset = end
    return None


def process(job, trace=None):
    import cv2
    import numpy as np
    from blind_watermark import WaterMark, bw_notes
    from blind_watermark.bwm_core import one_dim_kmeans

    bw_notes.close()
    if trace is None:
        trace = {}
    trace.update(python=sys.version.split()[0], opencv=cv2.__version__,
                 input_utf8=job["text"].encode("utf-8")[:128].hex(" "))
    source = Path(job["source"])
    data = np.fromfile(source, dtype=np.uint8)
    image = cv2.imdecode(data, cv2.IMREAD_UNCHANGED)
    if image is None or image.dtype != np.uint8:
        raise ValueError("请选择可读取的 8 位图片。")
    if image.ndim == 2:
        image = cv2.cvtColor(image, cv2.COLOR_GRAY2BGR)
    trace["image_shape"] = list(image.shape)
    mark = WaterMark(password_img=job["imageKey"], password_wm=job["markKey"])
    if job["text"]:
        mark.read_wm(job["text"], mode="str")
    if job["mode"] == "verify":
        length = stored_length(data)
        trace.update(png_bits=length, manual_bits=job.get("bits"), expected_bits=int(mark.wm_size))
        if length is None:
            length = job.get("bits") or mark.wm_size
        if not isinstance(length, int) or length < 1:
            raise ValueError("图片没有水印长度记录。请输入嵌入时的位数，或填写预期文字。")
        mark.wm_size = length
    height, width = image.shape[:2]
    trace["used_bits"] = int(mark.wm_size)
    if mark.wm_size >= ((height + 1) // 8) * ((width + 1) // 8):
        raise ValueError("图片容量不足，请缩短水印文字或选择更大的图片。")
    if job["mode"] == "verify":
        # read_wm and extract both use the same shuffled bit order in the core.
        scores = mark.bwm_core.extract(image, mark.wm_size)
        shuffled = scores >= 0.5
        trace.update(score_min=float(scores.min()), score_max=float(scores.max()), decision="fixed")
        # Nonempty text encoded by read_wm always contains a set bit (except NUL).
        # When clipping pushes both signal levels below 0.5, separate them using
        # the same clustering routine as the library's text extractor.
        if not shuffled.any() and scores.min() < scores.max():
            shuffled = one_dim_kmeans(scores)
            trace["decision"] = "adaptive"
        match = bool(np.array_equal(shuffled, mark.wm_bit)) if job["text"] else None
        bits = mark.extract_decrypt(shuffled)
        # The string encoder drops leading zero bits. Restore byte alignment.
        packed = np.packbits(np.pad(bits, ((-bits.size) % 8, 0))).tobytes()
        trace.update(extracted_utf8_hex=packed[:128].hex(" "), byte_count=len(packed))
        try:
            decoded = packed.decode("utf-8")
            trace["decoded_points"] = ["U+%04X" % ord(char) for char in decoded[:64]]
            return {"match": match, "text": decoded}
        except UnicodeDecodeError as exc:
            trace["decode_error"] = str(exc)
            return {"match": match, "hex": packed.hex(" ")}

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
        payload = LENGTH_CHUNK + struct.pack(">I", mark.wm_size)
        chunk = struct.pack(">I", 4) + payload + struct.pack(">I", zlib.crc32(payload))
        with temp_path.open("wb") as stream:
            # Insert immediately after the PNG signature and fixed-size IHDR.
            stream.write(encoded[:33])
            stream.write(chunk)
            stream.write(encoded[33:])
        os.replace(temp_path, target)
    finally:
        temp_path.unlink(missing_ok=True)
    return {"path": str(target), "bits": int(mark.wm_size)}


if __name__ == "__main__":
    trace = {}
    try:
        result = process(json.loads(sys.stdin.buffer.read().decode("utf-8")), trace)
    except ModuleNotFoundError as exc:
        result = {"error": f"缺少 Python 模块 {exc.name}，请安装 requirements.txt 中的依赖。"}
    except Exception as exc:
        result = {"error": str(exc)}
    print(json.dumps({**result, "diagnostics": trace}))
