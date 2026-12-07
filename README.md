# Remote Browser - CloudCLI UI plugin

A tab for [CloudCLI UI](https://github.com/siteboon/claudecodeui) that shows the **live view of a remote
browser** - the one your agent drives over CDP / Playwright MCP - right next to the chat.

Agents get stuck on captchas, logins and 2FA prompts. With this tab you watch what the agent is doing
and take over in the same window, without leaving CloudCLI. The browser itself keeps running in its own
container; the plugin only embeds its web viewer.

![Remote Browser tab](docs/screenshot.png)

## Works with

Anything that renders the browser in a web page and allows being embedded, for example:

- **[CloakBrowser Manager](https://github.com/CloakHQ/cloakbrowser-manager)** - use the Manager URL, log in
  with the access token once, then click the profile to get its live view
- **KasmVNC**, **linuxserver/chromium**, **noVNC** - the viewer page
- **Neko**, **Selkies** and other WebRTC browser viewers

## Install

**From git (recommended):** open **Settings > Plugins** in CloudCLI UI, paste

```
https://github.com/sSpeaker/cloudcli-plugin-remote-browser
```

and click **Install**. CloudCLI clones the repo, runs `npm install` and `npm run build`, and enables it.

**Manual:**

```bash
git clone https://github.com/sSpeaker/cloudcli-plugin-remote-browser.git ~/.claude-code-ui/plugins/cloudcli-plugin-remote-browser
cd ~/.claude-code-ui/plugins/cloudcli-plugin-remote-browser
npm install && npm run build
```

## Use

Open the **Browser** tab and paste the viewer URL (for example `https://browser.example.com`).

The URL is stored by the plugin's small backend in `~/.config/cloudcli-remote-browser/config.json`
(mode 600) on the CloudCLI host, so every device you open CloudCLI from gets the same setting. You can
also provision it there directly:

```json
{ "url": "https://browser.example.com/" }
```

Toolbar: **reload** the viewer, **open** it in a new browser tab, **full screen**, **settings**.

## Embedding notes

- The viewer must not forbid framing (`X-Frame-Options: DENY/SAMEORIGIN` or a `frame-ancestors` CSP that
  excludes CloudCLI's origin).
- Logins inside the frame are cookies of the viewer's site. Browsers drop third-party cookies, and
  `SameSite=Strict` cookies are only sent when both pages are on the same site - so serve the viewer
  and CloudCLI under the same registrable domain (`cloudcli.example.com` + `browser.example.com`).
  Otherwise use **Open in new tab**.
- If CloudCLI is served over HTTPS, the viewer must be HTTPS too (mixed content is blocked; the tab warns
  you).
- Only `http(s)` URLs without embedded credentials are accepted. Never put tokens in the URL.

## Development

```bash
npm install
npm run dev     # tsc --watch
```

`src/index.ts` is the frontend (`mount` / `unmount`), `src/server.ts` the backend (`GET/PUT /config`),
`src/types.ts` the plugin API types from the
[CloudCLI plugin starter](https://github.com/cloudcli-ai/cloudcli-plugin-starter).

## License

MIT
