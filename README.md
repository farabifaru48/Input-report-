# DSF Fashion Ltd – Daily Input Report

Mobile-first garment ERP daily line input app with exact WhatsApp PNG report generation, Line 1–15 assignment, keyboard-style predictive Style/Color autocomplete, Daily/Monthly/Line-wise reports, and optional local Wi-Fi server sync.

---

## Option 1: Fastest Free HTTPS Link (2 Minutes via Netlify Drop)

1. The clean static bundle is already prepared in the `www/` folder (or run `node scripts/prepare-www.js`).
2. Open **https://app.netlify.com/drop** on your phone or PC.
3. Drag and drop (or select) the `www/` folder.
4. Netlify gives you a permanent `https://...netlify.app` link.
5. Share that link with every input man — they open it in **Chrome**, tap **Install / Add to Home Screen**, and **Share to WhatsApp** opens Android's WhatsApp share picker with both the **PNG report + automatic message**!

---

## Option 2: Free HTTPS + Automatic Android APK (via GitHub)

Push this entire `ds-daily-input` folder to a GitHub repository (`main` branch):

1. **Free HTTPS Web App (GitHub Pages)**:
   - In your GitHub repo: go to **Settings → Pages → Build and deployment → Source** and select **GitHub Actions**.
   - Every push automatically deploys `www/` to `https://<your-username>.github.io/<repo-name>/`.
2. **Downloadable Android `.apk` (GitHub Actions)**:
   - Open the **Actions** tab in your GitHub repo and click the latest **Build Android APK** run.
   - Download the **DSF-Daily-Input-APK** artifact (`app-debug.apk`) and install it on your team's Android phones!
   - Inside the APK, **Share to WhatsApp** uses native Android file sharing (`@capacitor/share` + `@capacitor/filesystem`) to send the PNG + message directly to your chosen WhatsApp group even offline.

---

## Option 3: Local Factory Wi-Fi Server (Optional Multi-Officer Sync)

Run the zero-dependency Node.js server on a PC or Termux connected to factory Wi-Fi:

```bash
node server.js
```

- All officers' daily reports are saved in `data/reports.json`.
- If officers open the HTTPS app or APK and enter the server URL (e.g. `http://192.168.0.105:3000`) in **Settings → Local Server URL**, they can sync and view **Daily**, **Monthly**, and **Line-wise** reports across the whole team.
