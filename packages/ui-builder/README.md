# Compose UI Builder

Design Jetpack Compose screens and Wear widgets visually, in VS Code.

`.uid` design files open in the
[Compose UI Builder](https://github.com/yschimke/compose-ui-builder) editor: a
canvas and inspector in the editor tab, with two views in the **Compose UI
Builder** side bar that follow the focused design:

- **Design Layers** — the design's layer tree.
- **Design Preview** — the design rendered live.

The design file is an ordinary text document, so save, revert, undo, hot exit
and source-control diffs all behave as they do for any file. **Open Design as
Text** shows the JSON beside the visual editor.

Start with **Compose UI Builder: New Design…** from the Command Palette or the
Design Layers title bar.

More: <https://ui.coo.ee/start>

## The editor archive

The editor is a Kotlin/Wasm application, about 20 MB zipped. It is not bundled
in this extension: the first design you open downloads the release this
extension is pinned to, once, and verifies its sha256 before unpacking it.

To run an editor you built yourself, point `composePreview.uiBuilder.webDistPath`
at a `compose-ui-builder` checkout's `:ui-builder-web:webArchive` zip or an
unpacked directory.

## Settings

| Setting                                | Description                                                                     |
| -------------------------------------- | ------------------------------------------------------------------------------- |
| `composePreview.uiBuilder.webDistPath` | A local editor archive (zip or directory) to use instead of the pinned release. |
| `composePreview.uiBuilder.catalogsUrl` | Where the editor's published component catalogs are fetched from.               |

## Coming from Compose Preview

Up to Compose Preview 1.52.0 the UI Builder was an early feature of the
[Compose Preview](https://marketplace.visualstudio.com/items?itemName=yuri-schimke.compose-preview)
extension, behind `composePreview.earlyFeatures.enabled`. It is now its own
extension, the way the IntelliJ UI Builder is its own plugin, and installing it
is the opt-in. Your `composePreview.uiBuilder.*` settings carry over unchanged.

## License

Apache 2.0. Source: <https://github.com/yschimke/compose-preview-vscode/tree/main/packages/ui-builder>
