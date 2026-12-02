# Compose Preview Simulator

Run Compose Preview Simulator phone and Wear devices from VS Code, backed by the
[`compose-preview`](https://preview.coo.ee/simulator/) CLI.

Each simulator runs `compose-preview android-simulator --adb --control stdio`
and registers itself with ADB, so anything that talks to ADB can use it. The
extension stops every simulator it started when VS Code closes.

## Commands

| Command                                                              | Description                                            |
| -------------------------------------------------------------------- | ------------------------------------------------------ |
| `Compose Preview Simulator: Start Compose Preview Simulator (Phone)` | Start the phone simulator and wait for its ADB device. |
| `Compose Preview Simulator: Start Compose Preview Simulator (Wear)`  | Start the Wear simulator.                              |
| `Compose Preview Simulator: Stop Compose Preview Simulators`         | Stop every simulator this extension started.           |

## With Compose Preview

When the
[Compose Preview](https://marketplace.visualstudio.com/items?itemName=yuri-schimke.compose-preview)
extension is installed too, its **Select Android Device / Simulator…** picker
and **Launch on Device** offer the Phone and Wear simulators beside your ADB
devices, and start them on demand.

## Settings

| Setting                            | Description                                                                                                                                                                            |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `composePreview.simulator.cliPath` | Path to the `compose-preview` CLI. Empty falls back to a user-level `composePreview.bundleCliPath`, then `$COMPOSE_PREVIEW_CLI`, then `compose-preview` on `PATH`. User settings only. |

## Coming from Compose Preview

Up to Compose Preview 1.52.0 the simulators were built into the Compose Preview
extension. They are now this separate extension, the way the IntelliJ
simulator is its own plugin. A `composePreview.bundleCliPath` you set in user
settings is still honoured.

## License

Apache 2.0. Source: <https://github.com/yschimke/compose-preview-vscode/tree/main/packages/simulator>
