# Character Cabinet Browser Companion

A Chromium extension for the [Character Cabinet](https://github.com/atayarani/character-cabinet) local library. The companion stores the cards. The extension searches titles, shows read-only previews and exports PNGs. It can also save cards from supported sites and send PNGs to local SillyTavern.

## Install and pair

Use Chromium 140 or later with support for unpacked Manifest V3 extensions. The extension needs no build step or package installation.

**Existing users:** This extension has a new browser identity. It cannot read another extension’s cards, settings or pairing. Keep the old installation until you verify your library and backup. Do not replace another extension’s ID or copy its key.

1. Save this repository in a permanent directory.
2. Open `chrome://extensions` in your browser.
3. Enable **Developer mode**.
4. Select **Load unpacked**.
5. Select the `extension/` directory, not the repository root.
6. Copy the `chrome-extension://…` origin from **Settings**. The origin has no trailing slash.
7. Start the current Character Cabinet companion with that exact `-origin` value. Example from the companion repository:

   ```sh
   go run ./cmd/ccm-companion -origin 'chrome-extension://REPLACE_WITH_YOUR_ID'
   ```

8. Enter the companion port in **Settings**. The default is `8765`.
9. Paste the private `pairing-token` from the companion’s configuration directory into the password field.
10. Select **Pair**.
11. Open **Library**.

If a companion already runs, change its launch configuration instead of starting a second process. Keep the existing data and configuration directories. The companion accepts one browser origin at a time. The old extension loses access when you change that origin.

An unpacked extension’s ID can change when you move its directory. **Forget pairing** removes this extension’s saved connection, not the library or server token. To revoke a token, follow the companion’s rotation instructions.

## Use

- The popup shows nine cards per page. The library shows 24. Select a cover to read the card and its linked lorebook.
- **Download PNG** exports the working card. A creator override changes the exported file only. Card text displays as text, not executable HTML.
- Drops start disabled. Enter the exact **SillyTavern origin** in **Settings**, for example `http://localhost:8000`. Drag a card onto the trusted SillyTavern page. Clear the origin to disable drops. If your browser cancels the drag, use **Download PNG** for manual import.
- Web imports start disabled. Enable **Allow imports from websites** in **Settings**. Select **Save to Cabinet** on a supported character page. **Offline mode** blocks new web imports without blocking the local library.
- The companion checks for duplicates. Saving a card again can add gallery images. A failed import can leave unused assets in the companion.

| Character site | Import source | Additional images |
| --- | --- | --- |
| AICharacterCards | SillyTavern PNG or legacy card link | Site artwork and description images |
| BotBooru | Published character PNG or APNG | Alternate images and supported embedded images |
| Character Tavern | Card PNG and available API fields, or API data alone | None |
| Chub and CharacterHub | Character PNG | Chub gallery |
| JannyAI | Character API and cover | None |
| Wyvern | Character API and cover | Wyvern gallery |

Site formats, permissions, quotas and sign-in requirements can change. Only import content you have permission to use. The extension does not grant redistribution rights to downloaded cards or images.

## Privacy and permissions

- The extension stores the pairing token in its own IndexedDB. Only extension pages and the worker use it. They send it to `http://127.0.0.1` on the selected port, without redirects. Each successful authenticated request must confirm the paired library ID.
- **Trust boundary:** The companion uses a bearer token, not mutual authentication. A credential-free `OPTIONS` check catches a wrong port or origin before the first authenticated request. It cannot identify a malicious local service that imitates the companion. Use this extension only on a trusted machine where you control the companion port.
- `storage` holds preferences and change notifications. The extension does not sync them to a cloud account. No telemetry or remote scripts run.
- Site scripts check the current page address locally to decide whether to show the save button. They do not download cards on page load. A save sends the source site, page address without query or fragment, card data and artwork to the companion.
- A save can use the current site session. BotBooru and AICharacterCards can use a login token from the site’s own storage. The site script sends it only to that site’s download service. It never sends the token to the extension worker or companion.
- Public API and image requests from the worker omit credentials and reject redirects. Image hosts include `avatars.charhub.io`, `image.jannyai.com`, `imagedelivery.net`, Character Tavern storage, `i.imgur.com` and `files.catbox.moe`. These services can see your IP address and the requested resource.
- Local drop scripts run on `localhost`, `127.0.0.1` and `[::1]`. The worker checks the saved scheme, host and port before transferring PNG data. A genuine drop on the approved origin sends the file to the page’s character import input. The extension cannot verify which program runs there.
- The complete host and content script lists appear in [`extension/manifest.json`](extension/manifest.json). No wildcard access to all websites is required.

Keep tokens, libraries, profile directories, card exports and private notes outside the repository. Do not include them in bug reports.

## Checks

Run `node check.mjs` with Node.js 26 or later. The check uses in-memory responses for all seven site names. It does not use a real account or library. It checks package restrictions, routing, request isolation, pairing, pagination and pinned lorebook reads. These fixtures do not prove live site compatibility.

For a browser check, use a disposable profile and a companion with separate `-data-dir` and `-config-dir` paths. Verify pairing, a known test card, PNG export, offline mode and **Forget pairing** before using a personal library.

## Origin and rights

An earlier private prototype used Character Card Manager for Silly Tavern as its starting point. This repository contains replacement code, artwork and interface text. It does not distribute the earlier extension package or use its store identity. The project has no affiliation with that extension, SillyTavern or the supported websites.

The companion protocol retains the `X-CCM-Library-ID` header and `ardia_*` capability names for interoperability. Site names identify the services their users can access.

This repository does not grant an open-source license. Public visibility alone does not grant a general right to redistribute the implementation.
