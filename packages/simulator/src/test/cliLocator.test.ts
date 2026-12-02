import * as assert from "assert";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { SimulatorCliNotFoundError, locateSimulatorCli } from "../cliLocator";

describe("locateSimulatorCli", () => {
    let dir: string;
    const exe = (name: string): string => {
        const file = path.join(dir, name);
        fs.writeFileSync(file, "#!/bin/sh\n", { mode: 0o755 });
        return file;
    };

    beforeEach(function () {
        if (process.platform === "win32") this.skip();
        dir = fs.mkdtempSync(path.join(os.tmpdir(), "compose-preview-cli-"));
    });

    afterEach(() => {
        if (dir) fs.rmSync(dir, { recursive: true, force: true });
    });

    it("prefers its own setting, then the legacy Compose Preview setting, then the environment", async () => {
        const own = exe("own");
        const legacy = exe("legacy");
        const env = exe("env");
        assert.strictEqual(
            await locateSimulatorCli({
                simulatorCliPath: own,
                legacyBundleCliPath: legacy,
                env: { COMPOSE_PREVIEW_CLI: env, PATH: "" },
            }),
            own,
        );
        assert.strictEqual(
            await locateSimulatorCli({
                legacyBundleCliPath: legacy,
                env: { COMPOSE_PREVIEW_CLI: env, PATH: "" },
            }),
            legacy,
        );
        assert.strictEqual(
            await locateSimulatorCli({
                env: { COMPOSE_PREVIEW_CLI: env, PATH: "" },
            }),
            env,
        );
    });

    it("skips a configured path that is not executable and falls back to PATH", async () => {
        const onPath = exe("compose-preview");
        assert.strictEqual(
            await locateSimulatorCli({
                simulatorCliPath: path.join(dir, "missing"),
                env: { PATH: dir },
            }),
            onPath,
        );
    });

    it("names everything it tried when nothing resolves", async () => {
        await assert.rejects(
            locateSimulatorCli({
                simulatorCliPath: path.join(dir, "missing"),
                env: { PATH: "" },
            }),
            (e: unknown) =>
                e instanceof SimulatorCliNotFoundError &&
                e.message.includes("composePreview.simulator.cliPath") &&
                e.message.includes("PATH"),
        );
    });
});
