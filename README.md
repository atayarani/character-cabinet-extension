# Character Cabinet Browser Companion

Search your local character cards, preview linked lorebooks and export PNGs from your browser. You can also save cards from supported websites and drag cards into local SillyTavern.

## Requirements

- **Chromium 144 or later** with support for unpacked Manifest V3 extensions. The extension uses `Blob.bytes()` for PNG imports and transfers.
- The [Character Cabinet companion](https://github.com/atayarani/character-cabinet) on the same computer. It stores your library and must run while you use the extension.

The extension needs no build step or package installation. Node.js is only for the [checks](#checks).

## Install and pair

1. Save this repository in a permanent directory. Moving an unpacked extension can change its ID.
2. Open `chrome://extensions`.
3. Enable **Developer mode**.
4. Select **Load unpacked**.
5. Select the [`extension/`](extension/) directory, not the repository root.
6. Copy the full `chrome-extension://…` origin from **Settings → Local companion**. The extension opens Settings on first install.

### Start the companion

**If the companion already runs**, set `-origin` to the copied value in its launch configuration. Keep the existing data and configuration directories. Restart that service instead of starting a second process.

**If you run the companion from source**, use this command in the [companion repository](https://github.com/atayarani/character-cabinet). Replace the quoted example with the full origin from Settings.

```sh
go run ./cmd/ccm-companion -origin 'chrome-extension://REPLACE_WITH_YOUR_ID'
```

### Pair the extension

1. Enter the companion port in **Settings → Local companion**. The default is `8765`.
2. Paste the contents of the companion’s `pairing-token` file into **Pairing token**.
3. Select **Pair**.
4. Open **Library**.

The companion creates the token on first start. Its default path is `~/.config/character-card-manager/pairing-token`. If you set an absolute `XDG_CONFIG_HOME`, the path is `$XDG_CONFIG_HOME/character-card-manager/pairing-token`. The `-config-dir` option overrides both locations.

### If pairing fails

- **Origin:** Compare `-origin` with the value in Settings. They must match exactly, without a trailing slash. The companion accepts one browser origin at a time. After a directory move, check the ID again.
- **Port:** Check that the companion listens on `127.0.0.1` at the port in Settings.
- **Token:** Use the token from the running companion’s configuration directory. After token rotation, select **Forget pairing** before pairing again. This removes the saved connection, not your library or the server token.

## Browse and export

- **Search titles** matches all words you enter. The popup shows up to nine cards per page. The full library shows up to 24.
- Open **Tag filters** to find tags by partial name. Each suggestion counts cards with that tag across the current results. A card must match every included tag and none of the excluded tags. **Clear tags** leaves the title search unchanged. If the companion does not supply tags, title search still works.
- Select **Explore tags** to see all tags with their card counts for the whole library. Sort by **Most popular** or **A–Z**. Tags on only one card stay hidden until you search for them. Selecting a tag clears the title search and other filters, then shows the cards with that tag. The popup has the same explorer in a compact layout.
- Select a tag in a card preview to open the library with that tag. **← Back** or the browser's Back button returns to the card, and then to the library with its previous search, filters and page. Reloading the library page also keeps them. Closing the popup clears them.
- **Often together** appears while a tag filter is active. It shows tags that are more common in the matching cards than in the whole library. Selecting one adds it to the current filters. A very broad filter can have no such tags.
- Select a cover to open a read-only preview of the card and its linked lorebook. The preview displays card text as plain text.
- **Similar cards** under the cover shows up to eight cards with the rarest tags that both cards have. **Show more** expands the list to at most 24 cards. Rare shared tags count more than common ones. A match needs at least two shared tags that are not on more than half of the cards. Use the browser's Back button to return to the previous card. The section appears after the card text. It stays hidden if there are no matches, or if the card list cannot load.
- **Similar concepts** is a separate section in the full card preview. It compares card text, not tags. It stays hidden until the companion has indexed matches. See [companion setup](https://github.com/atayarani/character-cabinet#similar-concepts).
- **Download PNG** exports the working card. **Creator name for PNG exports** changes the creator in downloads and SillyTavern drops without editing the library. Leave it blank to keep the original creator.
- **Settings → Display and export** offers English, Japanese, Russian, Simplified Chinese and Traditional Chinese. You can select a light, dark or system theme and hide card titles.
- **Import Ghostty theme** applies a local theme file, including a file with no extension. On macOS, Ghostty includes themes in `/Applications/Ghostty.app/Contents/Resources/ghostty/themes`. The extension saves the palette locally. Without a valid palette, Light, Dark and System still work.

### Send a card to SillyTavern

Drops start disabled. Enter the exact **SillyTavern origin** in **Settings**, for example `http://localhost:8000`. Drag a card onto the trusted SillyTavern page. Clear the origin to disable drops. If your browser cancels the drag, use **Download PNG** for manual import.

## Save cards, lorebooks and presets from websites

Web imports start disabled. **Offline mode** blocks new web imports without blocking the local library.

1. Enable **Allow imports from websites** in **Settings → Web imports**.
2. Choose which sites to enable under **Allowed sites**.
3. Select **Save to Cabinet** on a supported card, lorebook or preset page.

### Standalone lorebooks and presets

These saves require a companion that reports `site_documents: 1`. Back up the library before the first start of the updated companion. It upgrades the database to version 6.

| Site | Lorebook page | Preset page |
| --- | --- | --- |
| Chub and CharacterHub | `/lorebooks/author/name` or `/lorebooks/ID` | `/presets/author/name` or `/presets/ID` |
| BotBooru | `/lorebook/ID` | Not supported |

- Open **Lorebooks** in the desktop app to view a saved book. The extension uses the SillyTavern JSON file when available. If Chub returns 404 for that file, the extension uses the published embedded lorebook.
- Open **Presets** in the extension to search saved presets. Select a preset to download its Chub definition as JSON. The extension does not apply settings or run preset content.
- The companion saves the source page and project ID. It keeps one copy of each identical JSON download per type. Changed files create separate records without replacing edits.
- The JSON limit is 4 MiB. These saves do not create character cards or open card previews.

### Character cards

By default, a new card opens in a preview tab. Clear **Open a preview after import** to disable this. The companion checks for duplicates. Saving a card again can add gallery images without opening another preview. A failed import can leave unused assets in the companion.

| Character site | Import source | Additional images |
| --- | --- | --- |
| AICharacterCards | SillyTavern PNG or legacy card link | Site artwork and description images |
| BotBooru | Published character PNG or APNG | Alternate images, embedded images and direct image links in creator notes and character text |
| Character Tavern | Card PNG and available API fields, or API data alone | None |
| Chub and CharacterHub | Character PNG and available API fields | Chub gallery |
| JannyAI | Character API and cover | None |
| Wyvern | Character API and cover | Wyvern gallery |

**Import limits:** Each card PNG or APNG can contain up to 256 MiB. Each separate cover or gallery image can contain up to 32 MiB. Each import supports up to 240 gallery images.

Site formats, permissions, quotas and sign-in requirements can change. Only import content you have permission to use. The extension does not grant redistribution rights to downloaded cards or images.

## Privacy and permissions

- The extension stores the pairing token in its own IndexedDB. Only extension pages and the worker use it. They send it to `http://127.0.0.1` on the selected port, without redirects. Each successful authenticated request must confirm the paired library ID.
- **Trust boundary:** The companion uses a bearer token, not mutual authentication. A credential-free `OPTIONS` check catches a wrong port or origin before the first authenticated request. It cannot identify a malicious local service that imitates the companion. Use this extension only on a trusted machine where you control the companion port.
- `storage` holds preferences and change notifications. The extension does not sync them to a cloud account. No telemetry or remote scripts run.
- Site scripts check the current page address locally to decide whether to show the save button. They do not download files on page load. A save sends the source site, page address without query or fragment, and the selected document or card with artwork to the companion.
- A save can use the current site session. On BotBooru, the content script sends the site login token only to the current BotBooru origin. On AICharacterCards, it sends the site token only to `https://api.aicharactercards.com` for card downloads. The script does not forward either token to the worker or companion.
- Public API and image requests from the worker omit credentials and reject redirects. Image hosts include `avatars.charhub.io`, `image.jannyai.com`, `imagedelivery.net`, Character Tavern storage, `i.imgur.com` and `files.catbox.moe`. These services can see your IP address and the requested resource.
- Local drop scripts run on `localhost`, `127.0.0.1` and `[::1]`. The worker checks the saved scheme, host and port before transferring PNG data. A genuine drop on the approved origin sends the file to the page’s character import input. The extension cannot verify which program runs there.
- [`extension/manifest.json`](extension/manifest.json) lists the requested host permissions and the pages where content scripts run. It does not list every address a content script can contact. The extension does not request access to all websites.

Keep tokens, libraries, profile directories, card exports and private notes outside the repository. Do not include them in bug reports.

## Checks

`extension/tagsearch.js` is a copy of `cmd/cabinet-desktop/web/tagsearch.js` in the Character Cabinet repository. Update the desktop source first, then copy it here. The extension still runs from its own checkout without a build step.

Run `node check.mjs` with Node.js 26 or later. GitHub Actions runs the same check on Ubuntu with Node.js 26. It runs for pull requests, pushes to `main` and manual requests. The check uses in-memory responses for all seven site names. It does not use a real account or library. It checks package restrictions, routing, request isolation, the pairing handshake, pagination, pinned lorebook reads, standalone lorebook saves and preset downloads. These fixtures do not prove live site compatibility.

For a browser check, use a disposable profile and a companion with separate `-data-dir` and `-config-dir` paths. Verify pairing, a known test card, PNG export, offline mode and **Forget pairing** before using a personal library.

## Compatibility and rights

This extension uses the `X-CCM-Library-ID` header and `ardia_*` capability names to communicate with the Character Cabinet companion.

The project has no affiliation with SillyTavern or the supported websites.

This repository does not grant an open-source license. Public visibility alone does not grant a general right to redistribute the implementation.
