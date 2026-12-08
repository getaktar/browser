# Aktar for Chrome, Edge and Firefox

Upload images, files and screenshots to **your own** S3, Cloudflare R2, Backblaze B2, DigitalOcean Spaces or MinIO bucket, and get the link. No image host in between, no account, no server of ours.

## What it does

- **Right-click an image** and choose **Upload Image with Aktar**: it goes to your bucket and the link is copied.
- **Right-click a link** to upload the file it points to.
- **Capture the visible area** of a tab from the toolbar button, the right-click menu or <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>U</kbd>.
- **Capture the full page** the same way, or with <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd>: the tab scrolls one screen at a time and the screens become one tall PNG. Fixed headers show once, and the page scrolls back when it's done. Very long pages end at 32 000 pixels (browsers can't make a taller picture), and the notification says so.
- **Drop, paste or pick files** on the extension's page.
- **Recent uploads** to copy a link again.
- **Same naming as the Aktar apps:** path templates, `{short}` codes that never replace another file, UTF-8 text, and location removed from photos.

## Setup

Open the extension's options and add a destination:

1. **From an Aktar app:** in Aktar on your Mac, PC or phone, open a destination, choose **Share** and paste the transfer link here with its 12-character code.
2. **By hand:** endpoint, bucket, public URL and keys. The extension uploads a test file before saving.

## Permissions

- **Your bucket's address** (and its public URL), asked for when you add a destination. The extension never asks for every site up front.
- **An image's site**, asked for the first time you upload an image from it. Options has **Allow All Sites** to skip that question; it's off by default.
- `activeTab` to capture the tab you're on, `scripting` to read an image through the page when its site isn't allowed and to scroll the page for a full-page capture, `contextMenus`, `notifications`, `storage`, and on Chrome `offscreen` to copy links (on Firefox, `clipboardWrite`).

## Keys and privacy

Keys are kept in the browser's local extension storage on this device. They're never synced. Files go straight from the browser to your bucket: there's no Aktar server, no analytics and no telemetry.

## Development

```bash
pnpm install
pnpm dev        # dist/chrome and dist/firefox, unminified
pnpm check      # typecheck, production build and zips, tests, shared-code check
pnpm test:e2e   # the Chrome build in Chrome for Testing against a throwaway MinIO
```

Load `dist/chrome` with **Load unpacked** in `chrome://extensions` (Developer mode), or `dist/firefox/manifest.json` from `about:debugging` in Firefox.

The S3 tests start a throwaway MinIO when the `minio` binary is installed, and are skipped otherwise. Some code (`src/s3/sigv4.ts`, `xml.ts`, `endpoint.ts`, and parts of `src/core`) is shared with the other Aktar apps and has to stay the same as theirs; `pnpm check:ported` compares it with their source when it's available.

## About Aktar

[Aktar](https://getaktar.com) is a free uploader for your own bucket on macOS, Windows, Linux, iOS and Android, with a CLI, an MCP server, and extensions for Raycast, Obsidian and VS Code.
