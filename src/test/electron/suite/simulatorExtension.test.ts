import * as assert from "assert";
import * as fs from "fs/promises";
import * as os from "os";
import * as path from "path";
import * as vscode from "vscode";
import type { ComposePreviewSimulatorApi } from "../../../../packages/simulator/api";

/**
 * The Compose Preview Simulator extension (`packages/simulator`) in a real
 * VS Code: its settings, commands and the API Compose Preview consumes, against
 * a fake `compose-preview` CLI that speaks the `android-simulator --adb
 * --control stdio` handshake. The unit tests cover the process manager with an
 * injected spawner; this covers the wiring from settings to processes.
 */

const EXTENSION_ID = "yuri-schimke.compose-preview-simulator";

/**
 * A stand-in for `compose-preview`. Records each launch, then either announces
 * an ADB device on stdout and stays up until it is killed, or (`crash`) writes
 * to stderr and exits before announcing one.
 */
function fakeCli(mode: "device" | "crash", logFile: string): string {
    return `#!/usr/bin/env node
const fs = require("fs");
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(logFile)},
    JSON.stringify({ args, cwd: process.cwd(), pid: process.pid }) + "\\n");
if (${JSON.stringify(mode)} === "crash") {
    console.error("fake simulator: no Android SDK");
    process.exit(3);
}
const wear = args.includes("--form-factor") && args[args.indexOf("--form-factor") + 1] === "wear";
console.log("starting fake simulator");
console.log(JSON.stringify({
    event: "device",
    serial: wear ? "emulator-5556" : "emulator-5554",
    adbPort: wear ? 5557 : 5555,
    grpcPort: 8554,
    avd: wear ? "fake_wear" : "fake_phone",
    formFactor: wear ? "wear" : "phone",
}));
setInterval(() => {}, 1000);
`;
}

interface Launch {
    args: string[];
    cwd: string;
    pid: number;
}

async function launches(logFile: string): Promise<Launch[]> {
    const text = await fs.readFile(logFile, "utf8").catch(() => "");
    return text
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line) as Launch);
}

function isAlive(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
}

async function waitFor(
    what: string,
    condition: () => boolean,
    timeoutMs = 10_000,
): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (!condition()) {
        if (Date.now() > deadline) {
            throw new Error(
                `timed out after ${timeoutMs}ms waiting for ${what}`,
            );
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
    }
}

const describeOnPosix = process.platform === "win32" ? describe.skip : describe;

describeOnPosix("Compose Preview Simulator extension", function () {
    let api: ComposePreviewSimulatorApi;
    let scratch: string;
    let logFile: string;
    let deviceCli: string;
    let crashCli: string;

    async function useCli(cli: string | undefined): Promise<void> {
        await vscode.workspace
            .getConfiguration("composePreview")
            .update(
                "simulator.cliPath",
                cli,
                vscode.ConfigurationTarget.Global,
            );
    }

    before(async () => {
        const ext =
            vscode.extensions.getExtension<ComposePreviewSimulatorApi>(
                EXTENSION_ID,
            );
        assert.ok(ext, `${EXTENSION_ID} is side-loaded`);
        api = await ext.activate();
        scratch = await fs.mkdtemp(path.join(os.tmpdir(), "simulator-e2e-"));
        logFile = path.join(scratch, "launches.jsonl");
        deviceCli = path.join(scratch, "compose-preview-device");
        crashCli = path.join(scratch, "compose-preview-crash");
        await fs.writeFile(deviceCli, fakeCli("device", logFile), {
            mode: 0o755,
        });
        await fs.writeFile(crashCli, fakeCli("crash", logFile), {
            mode: 0o755,
        });
    });

    afterEach(async () => {
        await api.stopAll();
        await fs.rm(logFile, { force: true });
    });

    after(async () => {
        await useCli(undefined);
        if (scratch) await fs.rm(scratch, { recursive: true, force: true });
    });

    it("registers every command its manifest declares", async () => {
        const manifest = vscode.extensions.getExtension(EXTENSION_ID)!
            .packageJSON as {
            contributes: { commands: { command: string }[] };
        };
        const registered = new Set(await vscode.commands.getCommands(true));
        const missing = manifest.contributes.commands
            .map((c) => c.command)
            .filter((command) => !registered.has(command));
        assert.deepStrictEqual(missing, [], "commands without a handler");
    });

    it("starts a phone from composePreview.simulator.cliPath", async () => {
        await useCli(deviceCli);
        let changes = 0;
        const sub = api.onDidChange(() => changes++);
        const logged: string[] = [];
        try {
            const info = await api.start("phone", {
                onLog: (line) => logged.push(line),
            });
            assert.deepStrictEqual(info, {
                serial: "emulator-5554",
                adbPort: 5555,
                consolePort: 5554,
                grpcPort: 8554,
                avdName: "fake_phone",
                formFactor: "phone",
            });
            assert.deepStrictEqual(api.runningInfo("phone"), info);
            assert.deepStrictEqual(
                [...api.runningSnapshot().keys()],
                ["phone"],
            );
            assert.strictEqual(api.startingProfiles().size, 0);
            assert.ok(changes > 0, "onDidChange fired");
            assert.ok(logged.includes("starting fake simulator"));
        } finally {
            sub.dispose();
        }

        const [launch] = await launches(logFile);
        assert.deepStrictEqual(launch.args, [
            "android-simulator",
            "--adb",
            "--control",
            "stdio",
        ]);
        assert.strictEqual(
            await fs.realpath(launch.cwd),
            await fs.realpath(vscode.workspace.workspaceFolders![0].uri.fsPath),
            "the CLI runs in the workspace folder",
        );
    });

    it("reuses a running simulator instead of launching another", async () => {
        await useCli(deviceCli);
        const first = await api.start("phone");
        const second = await api.start("phone");
        assert.deepStrictEqual(second, first);
        assert.strictEqual((await launches(logFile)).length, 1);
    });

    it("passes the Wear form factor and runs both profiles at once", async () => {
        await useCli(deviceCli);
        const [phone, wear] = await Promise.all([
            api.start("phone"),
            api.start("wear"),
        ]);
        assert.strictEqual(phone.serial, "emulator-5554");
        assert.strictEqual(wear.serial, "emulator-5556");
        assert.strictEqual(wear.formFactor, "wear");
        const wearLaunch = (await launches(logFile)).find((l) =>
            l.args.includes("--form-factor"),
        );
        assert.ok(wearLaunch, "the wear launch was recorded");
        assert.deepStrictEqual(wearLaunch.args.slice(-2), [
            "--form-factor",
            "wear",
        ]);
        assert.deepStrictEqual([...api.runningSnapshot().keys()].sort(), [
            "phone",
            "wear",
        ]);
    });

    it("stops every simulator from composePreview.stopSimulators", async () => {
        await useCli(deviceCli);
        await Promise.all([api.start("phone"), api.start("wear")]);
        const pids = (await launches(logFile)).map((l) => l.pid);
        assert.ok(pids.every(isAlive), "both simulators are running");

        await vscode.commands.executeCommand("composePreview.stopSimulators");

        assert.strictEqual(api.runningSnapshot().size, 0);
        await waitFor("both processes to exit", () => !pids.some(isAlive));
    });

    it("reports a CLI that exits before announcing a device", async () => {
        await useCli(crashCli);
        await assert.rejects(api.start("phone"), (error: Error) => {
            assert.match(error.message, /exited \(3\) before announcing/);
            assert.match(error.message, /no Android SDK/);
            return true;
        });
        assert.strictEqual(api.runningInfo("phone"), null);
    });

    it("names the setting when no CLI can be found", async () => {
        const missing = path.join(scratch, "does-not-exist");
        await useCli(missing);
        const saved = {
            PATH: process.env.PATH,
            COMPOSE_PREVIEW_CLI: process.env.COMPOSE_PREVIEW_CLI,
        };
        // The extension host is one process: the simulator reads this env.
        process.env.PATH = scratch;
        delete process.env.COMPOSE_PREVIEW_CLI;
        try {
            await assert.rejects(api.start("phone"), (error: Error) => {
                assert.match(
                    error.message,
                    /could not find the `compose-preview` CLI/,
                );
                assert.ok(
                    error.message.includes(
                        `composePreview.simulator.cliPath=${missing}`,
                    ),
                    error.message,
                );
                return true;
            });
        } finally {
            process.env.PATH = saved.PATH;
            if (saved.COMPOSE_PREVIEW_CLI !== undefined) {
                process.env.COMPOSE_PREVIEW_CLI = saved.COMPOSE_PREVIEW_CLI;
            }
        }
        assert.strictEqual((await launches(logFile)).length, 0);
    });
});
