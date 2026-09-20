@echo off
rem  Wasel Display for Windows — opens the display page in Microsoft Edge kiosk mode (full screen, no UI).
rem  Put a shortcut to this file in  shell:startup  so it launches automatically after login.
rem  Change the URL below if you self-host the server.
set URL=https://wasel-sandy.vercel.app/display
set EDGE="%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not exist %EDGE% set EDGE="%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
start "" %EDGE% --kiosk %URL% --edge-kiosk-type=fullscreen --no-first-run --autoplay-policy=no-user-gesture-required --user-data-dir="%LOCALAPPDATA%\WaselDisplay"
