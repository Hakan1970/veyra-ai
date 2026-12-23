@echo off
rem Baut das J2534-Hilfsprogramm (bin\veyra-j2534-x86.exe und -x64.exe). Mit "test" zusaetzlich den nachgebauten Treiber.
setlocal
cd /d "%~dp0"
if not exist bin mkdir bin
for /f "usebackq delims=" %%i in (`"%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe" -latest -products * -property installationPath`) do set "VS=%%i"
call :one x86 %1 || exit /b 1
call :one x64 %1 || exit /b 1
exit /b 0

:one
setlocal
call "%VS%\VC\Auxiliary\Build\vcvarsall.bat" %1 >nul || exit /b 1
cl /nologo /O2 /W3 /MT /Fobin\ /Fe:bin\veyra-j2534-%1.exe helper.c advapi32.lib || exit /b 1
if "%2"=="test" (
  cl /nologo /O2 /W3 /MT /LD /Fobin\ /Fe:bin\fake-%1.dll test\fake-driver.c /link /DEF:test\fake-driver.def || exit /b 1
)
exit /b 0
