# GET RICH

A React + Express finance learning dashboard for importing statements, explaining tickers, tracking dividends, and summarizing income, spending, and portfolio signals.

## What it does

- Upload any number of local CSV account statements
- Point the desktop app at a local folder and import all CSV files directly
- Connect Google Drive and read CSV files directly from a folder link or folder ID
- Track dividend transaction count, CAD dividends, USD dividends, and total value converted to CAD
- Visualize monthly dividend trends and top dividend sources

## Local setup

1. Install dependencies:
   `npm install`
2. Copy `.env.example` to `.env.local`
3. Fill in these Google OAuth values in `.env.local`:
   - `GOOGLE_CLIENT_ID`
   - `GOOGLE_CLIENT_SECRET`
   - `SESSION_SECRET`
4. In your Google Cloud OAuth app settings, add this redirect URI:
   `http://localhost:3000/auth/callback`
5. Start the app:
   `npm run dev`
6. Open [http://localhost:3000](http://localhost:3000)

## Run As A Windows Desktop App

1. Install dependencies:
   `npm install`
2. Keep the same `.env.local` values used by the web app
3. Start the Electron desktop app:
   `npm run desktop`
4. The app will open as a local Windows desktop window and start the Express server automatically

For Google Drive OAuth in Electron, add this redirect URI to your Google Cloud OAuth app:
`http://localhost:3000/auth/callback`

## Build A Portable EXE

If you want a single-file Windows app that opens by double-clicking and does not require installation:

1. Install dependencies:
   `npm install`
2. Build the portable package:
   `npm run dist:portable`
3. Find the generated EXE in:
   `release/`
4. Double-click the portable `.exe` to launch the app

If you prefer an unpacked folder version instead of a single EXE:

1. Run:
   `npm run dist:unpacked`
2. Open:
   `release/win-unpacked/GET RICH.exe`

For the portable EXE, place your `.env.local` next to the generated EXE if you want the packaged app to read local Google OAuth settings.

## Notes

- The dashboard is prefilled with your Google Drive folder link, so once OAuth is configured you can import directly from it.
- The app accepts either a full Google Drive folder URL or a raw folder ID.
- Exchange rates are fetched from `https://open.er-api.com/v6/latest/USD` and can also be edited manually in the UI.
- If port `3000` is already occupied, close the other process first before launching the Electron app.
