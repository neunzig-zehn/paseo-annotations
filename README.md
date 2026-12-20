# Annotations for Paseo

A [Paseo](https://paseo.sh) plugin for reviewing an agent's answer like a doc. Select any passage, leave a comment, and every waiting comment goes out with your next message, or ask about the passage in a new chat. See [OVERVIEW.md](OVERVIEW.md) for what it does and what it stores.

## Install

Enable plugins on the target host under **Settings → Plugins**, then:

```bash
paseo plugin add git:neunzig-zehn/paseo-annotations
```

Use `--host <url>` to install on another daemon. It installs as `annotations`.

## Develop

```bash
npm install
npm run typecheck
paseo plugin install "$PWD"
paseo plugin reload annotations
```

`npm run hero` renders `assets/hero.png`, the first listing image, from `assets/hero.html` with Chrome; set `CHROME` to use another Chromium binary.

| Path                     | Runtime | Role                                                                            |
| ------------------------ | ------- | ------------------------------------------------------------------------------- |
| `index.client.tsx`       | App     | Wires the store, the composer pills, and the chat features                      |
| `client/store.ts`        | App     | Client copy of the annotations; changes apply locally, then persist             |
| `client/pill.tsx`        | App     | "N annotations" composer pill and its panel, on every platform                  |
| `client/shortcut.tsx`    | App     | Native Paseo actions, scoped keybindings, and Command Center items (>0.19.2)    |
| `client/shortcuts-config.ts` | App | Default shortcut combos shared across client modules                            |
| `client/web/`            | App     | Desktop and browser only: selection toolbar, annotation card, badges, send hook |
| `client/actions.ts`      | App     | Sending messages and starting a new chat through the Paseo SDK                  |
| `index.server.ts`        | Daemon  | RPC handlers                                                                    |
| `server/store.ts`        | Daemon  | `<PASEO_HOME>/plugin-data/annotations/annotations.json`, mode 0600              |
| `shared/annotations.ts`  | Both    | Annotation schema and RPC contracts                                             |

Paseo 0.11.1 has no plugin API for chat selections, the message box, or chat decorations, so `client/web/` drives the app's DOM. Every host selector and internal it relies on is listed at the top of `client/web/dom.ts`; check that file first when a Paseo release breaks the plugin.

- `popover.ts` draws the selection toolbar and the annotation card, styled after Paseo's browser annotation card, in a shadow root on `document.body`.
- `markers.ts` tints annotated passages through the CSS Custom Highlight API and pins numbered badges to waiting ones, styled after Paseo's browser annotation badges.
- `send-hook.ts` appends waiting annotations to the composer on Enter or the send button, and takes them back out when the key did not send.

With the plugin on several hosts, each installation only handles chats of agents on its own host (`client/agents.ts`).

## Shortcuts

On Paseo apps newer than 0.19.2, every annotation action is registered through Paseo's native shortcut API and can be rebound or cleared under **Settings → Shortcuts**. Older apps skip registration and keep working without shortcuts.

`Mod` is `Cmd` on macOS and `Ctrl` on Windows and Linux.

| Action                           | Scope      | Default                 | Command Center |
| -------------------------------- | ---------- | ----------------------- | -------------- |
| Add selection to chat            | Selection  | `Mod+L`                 | No             |
| Ask about selection in new chat  | Selection  | `Mod+Shift+L`           | No             |
| Copy selection as Markdown       | Selection  | `Mod+Shift+C`           | No             |
| Delete open annotation           | Annotation | `Mod+Shift+X`           | No             |
| Send pending annotations         | Pending    | `Mod+Shift+Enter`       | Yes            |
| Clear pending annotations        | Pending    | `Alt+Shift+Backspace`   | Yes            |
| Next pending annotation          | Pending    | `Mod+Alt+]`             | Yes            |
| Previous pending annotation      | Pending    | `Mod+Alt+[`             | Yes            |

`Mod+L` is scoped to an active chat selection, so Paseo's default focus-composer shortcut keeps working whenever no chat text is selected. While a card is open, `Enter` (in the comment field) or `Mod+Enter` submits, `Shift+Enter` inserts a newline, and `Escape` closes it.

## Credits

Parts of the selection handling are adapted from [paseo-quote](https://github.com/keefeere/paseo-quote) by Chechulin Serhii, under the MIT License; see [NOTICE.md](NOTICE.md).

## License

MIT
