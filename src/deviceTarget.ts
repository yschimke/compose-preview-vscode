import type {
    SimulatorDeviceInfo,
    SimulatorProfile,
    SimulatorProfileId,
} from "../packages/simulator/api";

/**
 * Pure-Node (vscode-free) Android launch-target picker for "Launch on Device".
 *
 * Connected ADB devices are always offered. Compose Preview Simulator targets
 * come from the separate Compose Preview Simulator extension, which owns the
 * simulator processes (see packages/simulator/api.d.ts); when it is not
 * installed the picker offers to install it instead.
 */

export const SIMULATOR_EXTENSION_ID = "yuri-schimke.compose-preview-simulator";

/** What the picker needs to know about the simulator extension, when it is installed. */
export interface SimulatorView {
    readonly profiles: ReadonlyArray<SimulatorProfile>;
    readonly running: ReadonlyMap<SimulatorProfileId, SimulatorDeviceInfo>;
    readonly starting: ReadonlySet<SimulatorProfileId>;
}

/**
 * Display name for a saved simulator target, including one whose extension has
 * since been uninstalled (the workspace still remembers the choice).
 */
export function simulatorDisplayName(
    profile: SimulatorProfileId,
    simulator: SimulatorView | null,
): string {
    const spec = simulator?.profiles.find((p) => p.id === profile);
    if (spec) return spec.displayName;
    return `Compose Preview Simulator (${profile === "wear" ? "Wear" : "Phone"})`;
}

export interface AdbDevice {
    readonly serial: string;
    readonly state: string;
    readonly model: string | null;
    readonly device: string | null;
    readonly product: string | null;
}

export type SelectedDeviceTarget =
    | { kind: "simulator"; profile: SimulatorProfileId }
    | { kind: "adb"; serial: string; label: string };

export interface DevicePickerEntry {
    readonly label: string;
    readonly description: string;
    readonly detail?: string;
    readonly target:
        | SelectedDeviceTarget
        | { kind: "stopSimulators" }
        | { kind: "installSimulator" };
    readonly picked: boolean;
}

/**
 * Parses `adb devices -l` output into structured entries. Ignores the header
 * line, daemon startup banners, and blank lines.
 */
export function parseAdbDevicesOutput(stdout: string): AdbDevice[] {
    const out: AdbDevice[] = [];
    for (const rawLine of stdout.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (
            !line ||
            line.startsWith("List of devices") ||
            line.startsWith("*")
        ) {
            continue;
        }
        const tokens = line.split(/\s+/);
        if (tokens.length < 2) {
            continue;
        }
        const [serial, state, ...rest] = tokens;
        let model: string | null = null;
        let device: string | null = null;
        let product: string | null = null;
        for (const token of rest) {
            const eq = token.indexOf(":");
            if (eq <= 0) continue;
            const key = token.slice(0, eq);
            const value = token.slice(eq + 1);
            if (!value) continue;
            if (key === "model") model = value.replace(/_/g, " ");
            else if (key === "device") device = value;
            else if (key === "product") product = value;
        }
        out.push({ serial, state, model, device, product });
    }
    return out;
}

export function formatAdbDeviceLabel(device: AdbDevice): string {
    return device.model || device.device || device.serial;
}

export function formatSelectedDeviceStatus(
    selected: SelectedDeviceTarget | null,
    simulator: SimulatorView | null,
): { text: string; tooltip: string } {
    if (!selected) {
        return {
            text: "$(device-mobile) Select Device",
            tooltip:
                "Compose Preview: choose a physical Android device, emulator, or on-demand Compose Preview Simulator",
        };
    }
    if (selected.kind === "simulator") {
        const name = simulatorDisplayName(selected.profile, simulator);
        if (!simulator) {
            return {
                text: `$(device-mobile) ${name}`,
                tooltip: `${name} needs the Compose Preview Simulator extension, which is not installed — click to switch`,
            };
        }
        const running = simulator.running.get(selected.profile);
        return {
            text: `$(device-mobile) ${name}`,
            tooltip: running
                ? `${name} running on ${running.serial} — click to switch or stop`
                : `${name} (starts on demand when launching) — click to switch`,
        };
    }
    return {
        text: `$(device-mobile) ${selected.label}`,
        tooltip: `Compose Preview target device: ${selected.label} (${selected.serial}) — click to switch`,
    };
}

/**
 * Builds the QuickPick items combining online ADB devices with on-demand
 * Compose Preview Simulator entries (Phone & Wear) and a Stop item whenever
 * at least one simulator is active or starting. With no simulator extension
 * ([simulator] null), the simulator entries become one "install" entry.
 */
export function buildDevicePickerItems(opts: {
    adbDevices: ReadonlyArray<AdbDevice>;
    simulator: SimulatorView | null;
    selectedTarget: SelectedDeviceTarget | null;
}): DevicePickerEntry[] {
    const items: DevicePickerEntry[] = [];
    const sim = opts.simulator;
    const runningSimulators =
        sim?.running ?? new Map<SimulatorProfileId, SimulatorDeviceInfo>();
    const starting = sim?.starting ?? new Set<SimulatorProfileId>();
    const ownedSerials = new Map<string, SimulatorProfileId>();
    for (const [profile, info] of runningSimulators.entries()) {
        ownedSerials.set(info.serial, profile);
    }

    // 1. Compose Preview Simulator virtual targets (always selectable, before or after launch).
    for (const spec of sim?.profiles ?? []) {
        const running = runningSimulators.get(spec.id);
        const isStarting = starting.has(spec.id);
        const picked =
            opts.selectedTarget?.kind === "simulator" &&
            opts.selectedTarget.profile === spec.id;
        items.push({
            label: `$(vm) ${spec.displayName}`,
            description: running
                ? `Running (${running.serial})`
                : isStarting
                  ? "Starting…"
                  : "Virtual — starts on demand",
            detail: running
                ? `ADB port ${running.adbPort}${running.grpcPort ? ` · gRPC ${running.grpcPort}` : ""}`
                : "Launches `compose-preview android-simulator --adb` automatically on launch",
            target: { kind: "simulator", profile: spec.id },
            picked,
        });
    }

    // 2. Other connected ADB devices / regular AVD emulators (excluding our own simulator serials).
    for (const device of opts.adbDevices) {
        if (ownedSerials.has(device.serial)) continue;
        if (device.state !== "device") continue;
        const friendly = formatAdbDeviceLabel(device);
        const picked =
            opts.selectedTarget?.kind === "adb" &&
            opts.selectedTarget.serial === device.serial;
        items.push({
            label: `$(device-mobile) ${friendly}`,
            description: device.serial,
            detail: device.product
                ? `ADB device (${device.product})`
                : "ADB device",
            target: { kind: "adb", serial: device.serial, label: friendly },
            picked,
        });
    }

    // 3. Stop action when any simulator is running or starting.
    if (runningSimulators.size > 0 || starting.size > 0) {
        items.push({
            label: "$(debug-stop) Stop Compose Preview Simulators",
            description: "Shut down running simulator ADB process(es)",
            target: { kind: "stopSimulators" },
            picked: false,
        });
    }

    // 4. Without the simulator extension, offer it (after the real devices).
    if (!sim) {
        items.push({
            label: "$(extensions) Get Compose Preview Simulator…",
            description: "Phone and Wear simulators, started on demand",
            detail: "Installs the separate Compose Preview Simulator extension",
            target: { kind: "installSimulator" },
            picked: false,
        });
    }

    return items;
}
