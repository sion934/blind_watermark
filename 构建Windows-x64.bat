@echo off
setlocal
pushd "%~dp0" || goto :failed
if not exist ".venv\Scripts\python.exe" (
    python -m venv .venv
    if errorlevel 1 goto :failed
)
".venv\Scripts\python.exe" -m pip install -r requirements.txt "pyinstaller>=6.12,<7"
if errorlevel 1 goto :failed
set "ELECTRON_INSTALL_ARCH=x64"
if not exist "desktop\node_modules\.bin\electron.cmd" (
    call npm.cmd --prefix desktop ci
    if errorlevel 1 goto :failed
)
node -e "require('./desktop/node_modules/electron')"
if errorlevel 1 goto :failed
".venv\Scripts\python.exe" desktop\build_windows.py
if errorlevel 1 goto :failed
popd
exit /b 0

:failed
echo Build failed. Check the error above.
pause
exit /b 1
