// Compose UI Builder for VS Code: the `.uid` custom editor and the Design
// Layers / Design Preview views. Split out of the Compose Preview extension the
// way compose-preview-ide ships the UI Builder as its own IntelliJ plugin: a
// design needs no Gradle build, no Compose Preview plugin and no daemon, so it
// shares nothing with the preview panel at runtime.

import * as vscode from "vscode";
import { registerUiBuilder } from "./uiBuilder";

export function activate(context: vscode.ExtensionContext): void {
    const output = vscode.window.createOutputChannel("Compose UI Builder");
    context.subscriptions.push(output);
    registerUiBuilder(context, (message) => output.appendLine(message));
}

export function deactivate(): void {}
