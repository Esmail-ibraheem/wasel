# Wasel Display — Windows

The Windows display is the web page `/display` running in a browser kiosk. No install is needed beyond Microsoft Edge (preinstalled on Windows 10/11).

1. Double-click `wasel-display.bat`. Edge opens full screen on the pairing page and shows a 6-character code.
2. In the Wasel panel (`/app/devices`) enter the code → the display goes live within seconds.
3. Auto-start: press `Win+R`, type `shell:startup`, and drop a shortcut to `wasel-display.bat` there.
4. Keys on the display: **Enter** acknowledges a pinned card, **S** opens display settings, **F** toggles full screen, **Esc** closes settings.

The pairing token is kept in the Edge profile at `%LOCALAPPDATA%\WaselDisplay`; deleting that folder un-pairs the PC. Revoking the display from the panel takes effect immediately.
