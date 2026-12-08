@echo off
setlocal
pushd "%~dp0desktop" || goto :failed
if not exist "node_modules\.bin\electron.cmd" (
    echo Installing desktop dependencies...
    call npm.cmd ci
    if errorlevel 1 goto :failed
)
call npm.cmd start
if errorlevel 1 goto :failed
popd
exit /b 0

:failed
echo Startup failed. See the error above and README_cn.md for setup.
pause
exit /b 1
