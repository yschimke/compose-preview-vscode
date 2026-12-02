import * as assert from "assert";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
    SimulatorProcessManager,
    buildSimulatorLaunchArgs,
    parseSimulatorDeviceEvent,
} from "../simulatorProcess";

describe("simulatorProcess", () => {
    describe("parseSimulatorDeviceEvent", () => {
        it("parses DeviceHost JSON ready events", () => {
            const line = JSON.stringify({
                event: "device",
                serial: "emulator-5554",
                adbPort: 5555,
                consolePort: 5554,
                grpcPort: 8554,
                avd: "Compose_Preview_Phone",
                formFactor: "phone",
            });
            assert.deepStrictEqual(parseSimulatorDeviceEvent(line), {
                serial: "emulator-5554",
                adbPort: 5555,
                consolePort: 5554,
                grpcPort: 8554,
                avdName: "Compose_Preview_Phone",
                formFactor: "phone",
            });
        });

        it("ignores non-JSON lines and non-device events", () => {
            assert.strictEqual(parseSimulatorDeviceEvent(""), null);
            assert.strictEqual(parseSimulatorDeviceEvent("starting..."), null);
            assert.strictEqual(
                parseSimulatorDeviceEvent(JSON.stringify({ event: "ready" })),
                null,
            );
            assert.strictEqual(
                parseSimulatorDeviceEvent(
                    JSON.stringify({ event: "device", serial: "" }),
                ),
                null,
            );
        });
    });

    describe("buildSimulatorLaunchArgs", () => {
        it("builds phone and wear CLI args", () => {
            assert.deepStrictEqual(buildSimulatorLaunchArgs("phone"), [
                "android-simulator",
                "--adb",
                "--control",
                "stdio",
            ]);
            assert.deepStrictEqual(
                buildSimulatorLaunchArgs("wear", { apiLevel: 35 }),
                [
                    "android-simulator",
                    "--adb",
                    "--control",
                    "stdio",
                    "--form-factor",
                    "wear",
                    "--sdk",
                    "35",
                ],
            );
        });
    });

    describe("SimulatorProcessManager", () => {
        it("starts, reports ready device, cancels in-flight launches, and stops cleanly on stopAll", async function () {
            if (process.platform === "win32") {
                this.skip();
            }
            const dir = fs.mkdtempSync(
                path.join(os.tmpdir(), "compose-preview-sim-"),
            );
            const phoneScript = path.join(dir, "phone-sim.sh");
            const wearSlowScript = path.join(dir, "wear-slow.sh");
            fs.writeFileSync(
                phoneScript,
                [
                    "#!/usr/bin/env bash",
                    "set -euo pipefail",
                    'echo \'{"event":"device","serial":"emulator-5564","adbPort":5565,"consolePort":5564,"grpcPort":8564,"avd":"Sim_Phone","formFactor":"phone"}\'',
                    "cat > /dev/null",
                ].join("\n") + "\n",
                { mode: 0o755 },
            );
            fs.writeFileSync(
                wearSlowScript,
                [
                    "#!/usr/bin/env bash",
                    "set -euo pipefail",
                    "cat > /dev/null",
                ].join("\n") + "\n",
                { mode: 0o755 },
            );

            const manager = new SimulatorProcessManager();
            try {
                const phoneInfo = await manager.start({
                    cliExecutable: phoneScript,
                    profile: "phone",
                    buildArgs: () => [],
                    startupTimeoutMs: 5_000,
                });
                assert.strictEqual(phoneInfo.serial, "emulator-5564");
                assert.strictEqual(
                    manager.findProfileBySerial("emulator-5564"),
                    "phone",
                );

                // Kick off a slow wear launch that stays in-flight until stopAll().
                const wearPromise = manager
                    .start({
                        cliExecutable: wearSlowScript,
                        profile: "wear",
                        buildArgs: () => [],
                        startupTimeoutMs: 10_000,
                    })
                    .then(
                        () => null,
                        (err: Error) => err,
                    );

                // Give spawn a moment to register the in-flight process.
                await new Promise((r) => setTimeout(r, 100));
                assert.strictEqual(manager.isActiveOrStarting("wear"), true);

                await manager.stopAll();
                const wearErr = await wearPromise;
                assert.ok(wearErr instanceof Error);
                assert.strictEqual(manager.runningInfo("phone"), null);
                assert.strictEqual(manager.runningInfo("wear"), null);
                assert.strictEqual(manager.isActiveOrStarting("phone"), false);
                assert.strictEqual(manager.isActiveOrStarting("wear"), false);
            } finally {
                await manager.dispose();
                fs.rmSync(dir, { recursive: true, force: true });
            }
        });
    });
});
