# Career Studio — Browser Extension (Chrome, Edge & Firefox — Manifest V3)

Analyze any job offer from **LinkedIn, Indeed, APEC, Welcome to the Jungle, Free-Work, Workable, Jobs.ch, Moovijob, Bayt**, or any web page directly inside your browser popup with your Career Studio profile.

---

## Build Browser Packages
Run from PowerShell:
```powershell
.\extension\build-packages.ps1
```
This generates ready-to-load unpacked folders and Store upload archives inside `extension/dist/`:
- `dist/chrome-edge/` + `dist/career-studio-chrome-edge-v1.4.0.zip` (Chrome Web Store & Microsoft Edge Add-ons)
- `dist/firefox/` + `dist/career-studio-firefox-v1.4.0.zip` (Firefox Add-ons / AMO)

---

## Load Locally (30 seconds)

### Google Chrome
1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and select `E:\career-studio\extension\dist\chrome-edge` (or `E:\career-studio\extension`).
4. Pin **Career Studio** to your toolbar.

### Microsoft Edge
1. Open `edge://extensions`.
2. Turn on **Developer mode** (left sidebar).
3. Click **Load unpacked** and select `E:\career-studio\extension\dist\chrome-edge`.
4. Pin **Career Studio** to your toolbar.

### Mozilla Firefox
1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…**.
3. Select `E:\career-studio\extension\dist\firefox\manifest.json`.
4. Pin **Career Studio** from the Extensions (puzzle) menu.

*(Note: For permanent installation in Firefox without Developer Edition, submit `dist/career-studio-firefox-v1.4.0.zip` to [addons.mozilla.org](https://addons.mozilla.org/developers/) — self-distribution signing is free and automatic!)*

---

## Permissions Used
- `activeTab` + `scripting`: reads the current page **only** when you click the extension icon.
- `storage`: saves your preferred language (`FR / EN`), Career Studio URL (`https://careerstudio.botsify.app`), and your most recent job-fit report locally.
- No background tracking, no data collection (`data_collection_permissions: ["none"]`).
