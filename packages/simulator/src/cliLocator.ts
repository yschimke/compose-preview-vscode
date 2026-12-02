import * as fs from "fs";
import * as path from "path";

/**
 * Where the `compose-preview` CLI might be configured, in lookup order. Kept
 * vscode-free so the order is unit-testable.
 */
export interface CliCandidates {
    /** `composePreview.simulator.cliPath` (machine-scoped). */
    readonly simulatorCliPath?: string;
    /**
     * A user-level `composePreview.bundleCliPath`: the setting Compose Preview
     * used for the simulator before it moved into this extension, so existing
     * setups keep working. Only the user (global) value is read — when Compose
     * Preview is not installed the key is undeclared, and VS Code would then
     * honour a workspace value for it, letting a checked-in
     * `.vscode/settings.json` choose the binary this extension spawns.
     */
    readonly legacyBundleCliPath?: string;
    readonly env: NodeJS.ProcessEnv;
}

export class SimulatorCliNotFoundError extends Error {
    constructor(readonly tried: ReadonlyArray<string>) {
        super(
            "could not find the `compose-preview` CLI. Install it (https://preview.coo.ee/simulator/) " +
                "or set `composePreview.simulator.cliPath`. Tried: " +
                tried.join(", "),
        );
        this.name = "SimulatorCliNotFoundError";
    }
}

export async function locateSimulatorCli(
    candidates: CliCandidates,
): Promise<string> {
    const tried: string[] = [];
    const configured: Array<[string, string | undefined]> = [
        ["composePreview.simulator.cliPath", candidates.simulatorCliPath],
        ["composePreview.bundleCliPath", candidates.legacyBundleCliPath],
        ["COMPOSE_PREVIEW_CLI", candidates.env.COMPOSE_PREVIEW_CLI],
    ];
    for (const [source, value] of configured) {
        if (!value || value.trim().length === 0) continue;
        tried.push(`${source}=${value}`);
        if (await isExecutable(value)) return value;
    }
    const fromPath = await findOnPath("compose-preview", candidates.env);
    if (fromPath) return fromPath;
    tried.push("PATH (no `compose-preview` entry)");
    throw new SimulatorCliNotFoundError(tried);
}

async function isExecutable(filePath: string): Promise<boolean> {
    try {
        const stat = await fs.promises.stat(filePath);
        if (!stat.isFile()) return false;
        await fs.promises.access(filePath, fs.constants.X_OK);
        return true;
    } catch {
        return false;
    }
}

async function findOnPath(
    binary: string,
    env: NodeJS.ProcessEnv,
): Promise<string | null> {
    const sep = process.platform === "win32" ? ";" : ":";
    const exts =
        process.platform === "win32"
            ? (env.PATHEXT ?? ".EXE;.CMD;.BAT").split(";")
            : [""];
    for (const dir of (env.PATH ?? "").split(sep)) {
        if (!dir) continue;
        for (const ext of exts) {
            const candidate = path.join(dir, binary + ext.toLowerCase());
            if (await isExecutable(candidate)) return candidate;
        }
    }
    return null;
}
