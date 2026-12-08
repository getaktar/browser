# Store listings

Text to paste into the Chrome Web Store, Microsoft Edge Add-ons and Firefox Add-ons (AMO) forms. Images are in this folder (`node scripts/store-images.mjs` remakes them).

## Name and summary

- **Name:** Aktar: Upload to S3, R2 and B2 (from `_locales`)
- **Summary (Chrome, up to 132 characters):** Right-click an image, capture the page or drop files, and get a link from your own S3, Cloudflare R2 or Backblaze B2 bucket.
- **Category:** Chrome: Productivity > Tools. Edge: Productivity. Firefox: Photos, Music & Videos (or Other).
- **Homepage:** https://getaktar.com
- **Support:** https://github.com/getaktar/browser/issues
- **Privacy policy:** https://getaktar.com/privacy/

## Description

Aktar uploads images, files and screenshots from your browser to your own storage: Amazon S3, Cloudflare R2, Backblaze B2, DigitalOcean Spaces, MinIO or any S3-compatible service. You get a plain link, and it's on your clipboard.

What it does:
• Right-click any image and choose "Upload Image with Aktar".
• Right-click a link to upload the file it points to.
• Capture the visible part of a tab from the toolbar, the right-click menu or Alt+Shift+U.
• Capture a whole web page as one tall picture (Alt+Shift+F).
• Drop, paste or pick files on the extension's page.
• Copy any of your recent links again.

Your storage, your rules:
• Files go straight from your browser to your bucket. There's no Aktar server, no account, no analytics and no telemetry.
• Keys stay in this browser's local extension storage and are never synced.
• The extension asks for access only to your bucket's address when you add it, and to an image's site the first time you upload from it.
• Names follow your destination's path template, with short codes that never overwrite another file. Location data is removed from photos before upload.

Set up in a minute: add a destination with a transfer link from the Aktar app on your Mac, PC or phone, or enter the endpoint, bucket and keys yourself.

Aktar is free and open source: https://github.com/getaktar/browser

## Single purpose (Chrome)

Upload images, files and screenshots the user chooses to the user's own S3-compatible storage bucket and give them the link.

## Permission justifications (Chrome, Edge)

- **contextMenus:** adds "Upload Image with Aktar", "Upload Linked File with Aktar" "Capture Visible Area with Aktar" and "Capture Full Page with Aktar" to the right-click menu.
- **storage:** keeps the user's destinations, their keys and the list of recent uploads locally on the device.
- **activeTab:** captures the visible area, or the full page, of the tab the user is on, only when they ask for it.
- **scripting:** when the extension has no access to an image's site, it reads the right-clicked image through that page instead, only on the user's click. For a full-page capture the user asks for, it scrolls that tab one screen at a time, hides fixed headers while it captures and puts the page back as it was.
- **notifications:** says when an upload is done (with its link) or why it failed.
- **offscreen:** copies the uploaded file's link to the clipboard (the service worker has no clipboard).
- **Optional host permissions (https://*/*, http://*/*):** requested at runtime only for the storage endpoint and public URL of a destination the user adds, and for an image's site the first time the user uploads an image from it. Needed to send files to the user's own bucket and to read the image the user right-clicked.
- **Remote code:** No, the extension runs no remote code.

## Data usage (Chrome privacy practices)

- The extension does not collect or transmit data to the developer or third parties. Files the user chooses are sent only to the storage endpoint the user configured.
- Data types: none collected by the developer. (If the form insists on a type for the files the user uploads to their own bucket, choose "Website content" and state that it goes only to the user's own storage.)
- Certify: not sold to third parties, not used or transferred for purposes unrelated to the single purpose, not used for creditworthiness or lending.

## Firefox

- **Add-on ID:** browser@getaktar.com (in the manifest).
- The Firefox build isn't minified, so no separate source upload is needed. `data_collection_permissions` is `none`: nothing is sent to the developer or third parties.
- **Notes for reviewers:** No remote code, no analytics. Host access is optional and requested per destination (the user's own S3-compatible bucket) and per image site at the moment of use. To test: open the options page, choose "Add manually", and enter any S3-compatible bucket (for example a MinIO server); or check the build with `pnpm install && node build.mjs production` (source: https://github.com/getaktar/browser).
