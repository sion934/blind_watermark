"""Assemble a portable x64 Electron distribution from the installed runtimes."""
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile
import zipfile

DESKTOP = Path(__file__).resolve().parent
ROOT = DESKTOP.parent
BUILD = ROOT / "build" / "win-x64"


def check_x64(executable):
    with executable.open("rb") as stream:
        stream.seek(0x3C)
        stream.seek(struct.unpack("<I", stream.read(4))[0])
        if stream.read(6) != b"PE\0\0\x64\x86":
            raise RuntimeError(f"Windows x64 executable required: {executable}")


def main():
    check_x64(Path(sys.executable))
    runtime = DESKTOP / "node_modules" / "electron" / "dist"
    check_x64(runtime / "electron.exe")
    BUILD.mkdir(parents=True, exist_ok=True)
    subprocess.run([
        sys.executable, "-m", "PyInstaller", "--noconfirm", "--onedir",
        "--paths", str(ROOT), "--specpath", str(BUILD),
        "--workpath", str(BUILD / "cache"), "--distpath", str(BUILD / "backend"),
        str(DESKTOP / "worker.py"),
    ], cwd=ROOT, check=True)
    worker = BUILD / "backend" / "worker"
    check_x64(worker / "worker.exe")
    output = ROOT / "dist" / "BlindWatermark-win-x64.zip"
    output.parent.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as temp:
        archive = Path(temp) / output.name
        with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED, compresslevel=1) as bundle:
            for file in runtime.rglob("*"):
                if file.is_file() and file.relative_to(runtime).as_posix() != "resources/default_app.asar":
                    name = "BlindWatermark.exe" if file == runtime / "electron.exe" else file.relative_to(runtime)
                    bundle.write(file, name)
            for name in ("package.json", "main.js", "preload.js", "renderer.js", "index.html", "style.css"):
                bundle.write(DESKTOP / name, f"resources/app/{name}")
            for file in worker.rglob("*"):
                if file.is_file():
                    bundle.write(file, Path("resources/worker") / file.relative_to(worker))
            bundle.write(ROOT / "LICENSE", "LICENSE-blind-watermark")
        os.replace(archive, output)
    print(f"Built {output}", flush=True)


if __name__ == "__main__":
    main()
