// Guards the two fields in package.json that decide whether VS Code will load
// this extension at all. Neither fails at compile time — the symptom is an
// editor silently refusing the extension, which no other test here can see —
// and one of them has already been got wrong once.
//
// Deliberately no `semver` dependency: it is not a direct dependency of this
// repository, and the two shapes being asserted are simple enough to read
// directly. Adding a package to assert a package manifest is backwards.

import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";

interface Manifest {
    name: string;
    publisher: string;
    version: string;
    engines: { vscode: string };
    devDependencies: Record<string, string>;
    contributes: {
        commands?: { command: string }[];
        configuration: { properties: Record<string, { scope?: string }> };
    };
}

const repoRoot = path.resolve(__dirname, "../..");
const read = (dir: string): Manifest =>
    JSON.parse(
        fs.readFileSync(path.join(repoRoot, dir, "package.json"), "utf8"),
    ) as Manifest;

const manifest = read(".");
// The extensions split out of this one, the way compose-preview-ide ships its
// UI Builder and Simulator as separate IntelliJ plugins.
const splitOut = {
    "ui-builder": read("packages/ui-builder"),
    simulator: read("packages/simulator"),
};

function parts(version: string): number[] {
    const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
    assert.ok(match, `not a MAJOR.MINOR.PATCH version: ${version}`);
    return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function compare(a: string, b: string): number {
    const [left, right] = [parts(a), parts(b)];
    for (let i = 0; i < 3; i += 1) {
        if (left[i] !== right[i]) return left[i] - right[i];
    }
    return 0;
}

describe("extension manifest", () => {
    // `engines.vscode` is a semver RANGE matched against the running editor,
    // not a version to pin. Renovate's `rangeStrategy: pin` pinned it to a bare
    // `1.135.0` in #11, which VS Code reads as "only 1.135.0"; the day stable
    // moved to 1.138.0 every editor refused to load the extension — "Extension
    // is not compatible with Code 1.138.0" — and CI's test host with it. A
    // range keeps the same floor and admits every later editor.
    it("declares a floor, not a single supported VS Code", () => {
        const range = manifest.engines.vscode;
        assert.ok(
            /^[\^>]/.test(range),
            `engines.vscode is "${range}" — a bare version is a pin, not a floor, and every VS Code newer than it refuses to load the extension. Use a caret range.`,
        );
    });

    // The other half of the same support-policy decision: typings newer than
    // the declared floor compile against APIs the oldest supported editor does
    // not have, and that failure lands on a user rather than in CI.
    it("does not type against APIs newer than the supported floor", () => {
        const floor = manifest.engines.vscode.replace(/^[\^~>=]+/, "");
        const types = manifest.devDependencies["@types/vscode"];
        assert.ok(
            compare(types, floor) <= 0,
            `@types/vscode ${types} is newer than the engines.vscode floor ${floor}; bumping the types alone compiles against APIs older editors lack`,
        );
    });

    // Settings that decide what receives the person's OpenRouter key, or how
    // much of it is spent, must not be settable from a repository's
    // `.vscode/settings.json`: `machine` and `application` settings are read
    // from user (or remote machine) settings only, and VS Code ignores a
    // workspace value for them.
    it("keeps the key's binary and spend limit out of workspace settings", () => {
        const properties = manifest.contributes.configuration.properties;
        assert.strictEqual(
            properties["composePreview.bundleCliPath"].scope,
            "machine",
            "the CLI at bundleCliPath is spawned with the OpenRouter key in its environment",
        );
        assert.strictEqual(
            properties["composePreview.guidelines.maxCost"].scope,
            "application",
            "maxCost caps spend on the person's own OpenRouter key",
        );
    });

    // The three extensions release together from one release-please package,
    // and VS Code refuses an extension that declares a command or setting
    // another installed extension already declares — so the split must never
    // leave one in two manifests.
    describe("split extensions", () => {
        const all = [manifest, ...Object.values(splitOut)];

        it("share one version, publisher and supported VS Code floor", () => {
            for (const m of Object.values(splitOut)) {
                assert.strictEqual(m.version, manifest.version, m.name);
                assert.strictEqual(m.publisher, manifest.publisher, m.name);
                assert.strictEqual(
                    m.engines.vscode,
                    manifest.engines.vscode,
                    m.name,
                );
            }
        });

        it("never declare the same command or setting twice", () => {
            const seen = new Map<string, string>();
            for (const m of all) {
                const ids = [
                    ...(m.contributes.commands ?? []).map((c) => c.command),
                    ...Object.keys(m.contributes.configuration.properties),
                ];
                for (const id of ids) {
                    assert.ok(
                        !seen.has(id),
                        `${id} is declared by both ${seen.get(id)} and ${m.name}`,
                    );
                    seen.set(id, m.name);
                }
            }
        });

        it("leave no UI Builder contribution in Compose Preview", () => {
            assert.ok(
                !JSON.stringify(manifest.contributes).includes("uiBuilder"),
                "UI Builder contributions belong to packages/ui-builder",
            );
        });

        it("keep the simulator's CLI out of workspace settings", () => {
            assert.strictEqual(
                splitOut.simulator.contributes.configuration.properties[
                    "composePreview.simulator.cliPath"
                ].scope,
                "machine",
                "the simulator extension spawns the binary at this path",
            );
        });
    });
});
