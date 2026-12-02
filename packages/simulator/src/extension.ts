// Compose Preview Simulator for VS Code: starts and stops the
// `compose-preview android-simulator` phone and Wear devices. Split out of the
// Compose Preview extension the way compose-preview-ide ships its simulator as
// its own IntelliJ plugin — it needs no Gradle build and no preview panel.
//
// Compose Preview uses it as a launch target for "Launch on Device" through the
// API this returns (../api.d.ts); its commands work without Compose Preview.

import * as vscode from "vscode";
import type {
    ComposePreviewSimulatorApi,
    SimulatorDeviceInfo,
    SimulatorProfileId,
    SimulatorStartRequest,
} from "../api";
import { SimulatorCliNotFoundError, locateSimulatorCli } from "./cliLocator";
import {
    SIMULATOR_PROFILES,
    SimulatorProcessManager,
    getSimulatorProfile,
} from "./simulatorProcess";

let manager: SimulatorProcessManager | undefined;

export function activate(
    context: vscode.ExtensionContext,
): ComposePreviewSimulatorApi {
    const output = vscode.window.createOutputChannel(
        "Compose Preview Simulator",
    );
    const processes = new SimulatorProcessManager();
    manager = processes;
    context.subscriptions.push(output, {
        dispose: () => void processes.dispose(),
    });

    const start = async (
        profile: SimulatorProfileId,
        request?: SimulatorStartRequest,
    ): Promise<SimulatorDeviceInfo> => {
        const spec = getSimulatorProfile(profile);
        const running = processes.runningInfo(profile);
        if (running) return running;
        const cliExecutable = await locateCli();
        output.appendLine(`Starting ${spec.displayName} with ${cliExecutable}`);
        const info = await processes.start({
            cliExecutable,
            profile,
            cwd: request?.cwd ?? defaultCwd(),
            onLog: (line) => {
                output.appendLine(`[${profile}] ${line}`);
                request?.onLog?.(line);
            },
        });
        output.appendLine(
            `${spec.displayName} ready on ${info.serial} (adb:${info.adbPort})`,
        );
        return info;
    };

    const startCommand = (profile: SimulatorProfileId) => async () => {
        const spec = getSimulatorProfile(profile);
        await vscode.window.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: `Starting ${spec.displayName}…`,
            },
            async () => {
                try {
                    const info = await start(profile);
                    vscode.window.showInformationMessage(
                        `${spec.displayName} is ready on ${info.serial}.`,
                    );
                } catch (e) {
                    vscode.window.showErrorMessage(
                        `Cannot start ${spec.displayName}: ${messageOf(e)}`,
                    );
                }
            },
        );
    };

    context.subscriptions.push(
        vscode.commands.registerCommand(
            "composePreview.simulator.startPhone",
            startCommand("phone"),
        ),
        vscode.commands.registerCommand(
            "composePreview.simulator.startWear",
            startCommand("wear"),
        ),
        vscode.commands.registerCommand(
            "composePreview.stopSimulators",
            async () => {
                await processes.stopAll();
                vscode.window.showInformationMessage(
                    "Stopped running Compose Preview Simulators.",
                );
            },
        ),
    );

    return {
        apiVersion: 1,
        profiles: SIMULATOR_PROFILES,
        runningInfo: (profile) => processes.runningInfo(profile),
        runningSnapshot: () => processes.runningSnapshot(),
        startingProfiles: () => processes.startingProfiles(),
        start,
        stopAll: () => processes.stopAll(),
        onDidChange: (listener) => processes.onDidChange(listener),
    };
}

export async function deactivate(): Promise<void> {
    await manager?.dispose();
    manager = undefined;
}

function locateCli(): Promise<string> {
    const config = vscode.workspace.getConfiguration("composePreview");
    return locateSimulatorCli({
        simulatorCliPath: config.get<string>("simulator.cliPath"),
        legacyBundleCliPath:
            config.inspect<string>("bundleCliPath")?.globalValue,
        env: process.env,
    });
}

function defaultCwd(): string | undefined {
    return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
}

function messageOf(e: unknown): string {
    if (e instanceof SimulatorCliNotFoundError) return e.message;
    return e instanceof Error ? e.message : String(e);
}
