// The public API of the Compose Preview Simulator extension
// (`yuri-schimke.compose-preview-simulator`), returned from its `activate()`.
//
// This file is the whole contract between the simulator and the Compose Preview
// extension, which reaches it through `vscode.extensions.getExtension(...)` and
// only ever with `import type` — the two extensions share no code at runtime and
// either can be installed without the other. Compose Preview treats the
// simulator as one more launch target for "Launch on Device"; everything else
// (the processes, the CLI, its setting, its output channel) belongs here.
//
// Change it compatibly: add members, never repurpose one. A change a consumer
// built against an older version cannot read must bump `apiVersion`, and the
// consumer must check it before using anything else.

export type SimulatorProfileId = "phone" | "wear";

export interface SimulatorProfile {
    readonly id: SimulatorProfileId;
    readonly displayName: string;
    readonly formFactorArg?: string;
}

/**
 * Metadata emitted by `compose-preview android-simulator --adb --control stdio`
 * once the virtual ADB/console/gRPC ports are listening and registered with ADB.
 */
export interface SimulatorDeviceInfo {
    readonly serial: string;
    readonly adbPort: number;
    readonly consolePort: number;
    readonly grpcPort: number | null;
    readonly avdName: string | null;
    readonly formFactor: string;
}

export interface SimulatorStartRequest {
    /** Working directory for the CLI, typically the Gradle workspace root. */
    readonly cwd?: string;
    /** Receives every stdout/stderr line, in addition to the simulator's own output channel. */
    readonly onLog?: (line: string) => void;
}

export interface ComposePreviewSimulatorApi {
    readonly apiVersion: 1;
    readonly profiles: ReadonlyArray<SimulatorProfile>;
    runningInfo(profile: SimulatorProfileId): SimulatorDeviceInfo | null;
    runningSnapshot(): ReadonlyMap<SimulatorProfileId, SimulatorDeviceInfo>;
    startingProfiles(): ReadonlySet<SimulatorProfileId>;
    /**
     * Starts [profile] (or returns the one already running) and resolves once its
     * ADB device is registered. Rejects with a user-presentable message when the
     * CLI cannot be found or the simulator fails to come up.
     */
    start(
        profile: SimulatorProfileId,
        request?: SimulatorStartRequest,
    ): Promise<SimulatorDeviceInfo>;
    stopAll(): Promise<void>;
    onDidChange(listener: () => void): { dispose(): void };
}
