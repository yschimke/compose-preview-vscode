import * as assert from "assert";
import type {
    SimulatorDeviceInfo,
    SimulatorProfile,
    SimulatorProfileId,
} from "../../packages/simulator/api";
import {
    SimulatorView,
    buildDevicePickerItems,
    formatSelectedDeviceStatus,
    parseAdbDevicesOutput,
} from "../deviceTarget";

// What the Compose Preview Simulator extension reports as its profiles.
const PROFILES: ReadonlyArray<SimulatorProfile> = [
    { id: "phone", displayName: "Compose Preview Simulator (Phone)" },
    {
        id: "wear",
        displayName: "Compose Preview Simulator (Wear)",
        formFactorArg: "wear",
    },
];

describe("deviceTarget", () => {
    describe("parseAdbDevicesOutput", () => {
        it("parses online, offline, and emulator rows from adb devices -l", () => {
            const stdout = [
                "* daemon not running; starting now at tcp:5037",
                "* daemon started successfully",
                "List of devices attached",
                "emulator-5554          device product:sdk_gphone64 model:Pixel_8 device:emu64a transport_id:1",
                "R5CR123456A            device usb:1-1 product:panther model:Pixel_7 device:panther transport_id:2",
                "192.168.1.5:5555       offline",
                "",
            ].join("\n");

            assert.deepStrictEqual(parseAdbDevicesOutput(stdout), [
                {
                    serial: "emulator-5554",
                    state: "device",
                    model: "Pixel 8",
                    device: "emu64a",
                    product: "sdk_gphone64",
                },
                {
                    serial: "R5CR123456A",
                    state: "device",
                    model: "Pixel 7",
                    device: "panther",
                    product: "panther",
                },
                {
                    serial: "192.168.1.5:5555",
                    state: "offline",
                    model: null,
                    device: null,
                    product: null,
                },
            ]);
        });
    });

    describe("buildDevicePickerItems", () => {
        it("always exposes Phone and Wear simulators, deduplicates owned ADB serials, and shows Stop when active", () => {
            const running = new Map<SimulatorProfileId, SimulatorDeviceInfo>([
                [
                    "phone",
                    {
                        serial: "emulator-5554",
                        adbPort: 5555,
                        consolePort: 5554,
                        grpcPort: 8554,
                        avdName: "Compose_Preview_Phone",
                        formFactor: "phone",
                    },
                ],
            ]);
            const adbDevices = [
                {
                    serial: "emulator-5554",
                    state: "device",
                    model: "Compose Preview Simulator",
                    device: "emu",
                    product: "sim",
                },
                {
                    serial: "R5CR123456A",
                    state: "device",
                    model: "Pixel 7",
                    device: "panther",
                    product: "panther",
                },
                {
                    serial: "offline-1",
                    state: "offline",
                    model: "Offline Phone",
                    device: null,
                    product: null,
                },
            ];

            const simulator: SimulatorView = {
                profiles: PROFILES,
                running,
                starting: new Set(),
            };
            const items = buildDevicePickerItems({
                adbDevices,
                simulator,
                selectedTarget: { kind: "simulator", profile: "phone" },
            });

            assert.strictEqual(items.length, 4);
            assert.deepStrictEqual(items[0].target, {
                kind: "simulator",
                profile: "phone",
            });
            assert.strictEqual(items[0].picked, true);
            assert.ok(items[0].description.includes("emulator-5554"));

            assert.deepStrictEqual(items[1].target, {
                kind: "simulator",
                profile: "wear",
            });
            assert.ok(items[1].description.includes("starts on demand"));

            assert.deepStrictEqual(items[2].target, {
                kind: "adb",
                serial: "R5CR123456A",
                label: "Pixel 7",
            });

            assert.deepStrictEqual(items[3].target, {
                kind: "stopSimulators",
            });

            const status = formatSelectedDeviceStatus(
                { kind: "simulator", profile: "phone" },
                simulator,
            );
            assert.ok(
                status.text.includes("Compose Preview Simulator (Phone)"),
            );
            assert.ok(status.tooltip.includes("emulator-5554"));
        });
        it("offers to install the simulator extension when it is absent", () => {
            const items = buildDevicePickerItems({
                adbDevices: [
                    {
                        serial: "R5CR123456A",
                        state: "device",
                        model: "Pixel 7",
                        device: "panther",
                        product: "panther",
                    },
                ],
                simulator: null,
                selectedTarget: null,
            });
            assert.deepStrictEqual(
                items.map((item) => item.target.kind),
                ["adb", "installSimulator"],
            );
        });

        it("still names a saved simulator target after its extension is uninstalled", () => {
            const status = formatSelectedDeviceStatus(
                { kind: "simulator", profile: "wear" },
                null,
            );
            assert.ok(status.text.includes("Compose Preview Simulator (Wear)"));
            assert.ok(status.tooltip.includes("not installed"));
        });
    });
});
