import * as assert from "assert";
import * as fs from "fs/promises";
import * as http from "http";
import type { AddressInfo } from "net";
import * as os from "os";
import * as path from "path";
import * as vscode from "vscode";

/**
 * The Compose UI Builder extension (`packages/ui-builder`) in a real VS Code.
 *
 * The unit tests cover the sync logic, the page and the archive resolver in
 * isolation; this suite covers what only a workbench can: that `.uid` opens in
 * the custom editor, that the page the extension builds runs and reaches the
 * host over the bridge, and that an edit on the canvas becomes a real
 * TextDocument edit (dirty state and save are VS Code's).
 *
 * Nothing leaves the machine. `composePreview.uiBuilder.webDistPath` points at
 * `fixtures/fake-ui-builder-web` — a page that plays the Wasm editor's side of
 * the bridge — and `composePreview.uiBuilder.catalogsUrl` at a catalog server
 * this suite runs on loopback.
 */

const EXTENSION_ID = "yuri-schimke.compose-ui-builder";
const VIEW_TYPE = "composePreview.uiBuilder";
// `__dirname` is `out/test/electron/suite/`; fixtures stay in `src/`.
const FIXTURES = path.resolve(
    __dirname,
    "../../../../src/test/electron/fixtures",
);

/** Every setting this suite changes, so `after` can put them back. */
const SETTINGS = ["uiBuilder.webDistPath", "uiBuilder.catalogsUrl"] as const;

/** Answers `listCatalogs` with the catalog the fixture design pins. */
function startCatalogServer(): Promise<{
    server: http.Server;
    url: string;
    requests: () => number;
}> {
    let count = 0;
    const server = http.createServer((req, res) => {
        let body = "";
        req.on("data", (chunk) => (body += chunk));
        req.on("end", () => {
            count++;
            const { requestId } = JSON.parse(body) as { requestId: string };
            res.setHeader("content-type", "application/json");
            res.end(
                JSON.stringify({
                    requestId,
                    response: {
                        catalogs: [
                            {
                                schema: "compose-ui-builder-capabilities/v1-candidate",
                                benchmark: {
                                    catalogSystemId: "m3-catalog",
                                    catalogRevision: "candidate",
                                    nativeRuntimeId: "candidate",
                                },
                                components: [],
                            },
                        ],
                    },
                }),
            );
        });
    });
    return new Promise((resolve) => {
        server.listen(0, "127.0.0.1", () => {
            const { port } = server.address() as AddressInfo;
            resolve({
                server,
                url: `http://127.0.0.1:${port}/api/ui-builder/v1/requests`,
                requests: () => count,
            });
        });
    });
}

async function waitFor(
    what: string,
    condition: () => boolean,
    timeoutMs = 20_000,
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

function titleOf(document: vscode.TextDocument): string {
    return (JSON.parse(document.getText()) as { title: string }).title;
}

function activeCustomTab(): vscode.TabInputCustom | undefined {
    const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
    return input instanceof vscode.TabInputCustom ? input : undefined;
}

describe("Compose UI Builder extension", function () {
    let catalogs: Awaited<ReturnType<typeof startCatalogServer>>;
    let scratch: string;

    before(async () => {
        const ext = vscode.extensions.getExtension(EXTENSION_ID);
        assert.ok(ext, `${EXTENSION_ID} is side-loaded`);
        await ext.activate();
        catalogs = await startCatalogServer();
        const config = vscode.workspace.getConfiguration("composePreview");
        await config.update(
            "uiBuilder.webDistPath",
            path.join(FIXTURES, "fake-ui-builder-web"),
            vscode.ConfigurationTarget.Global,
        );
        await config.update(
            "uiBuilder.catalogsUrl",
            catalogs.url,
            vscode.ConfigurationTarget.Global,
        );
        scratch = await fs.mkdtemp(path.join(os.tmpdir(), "ui-builder-e2e-"));
    });

    after(async () => {
        await vscode.commands.executeCommand(
            "workbench.action.closeAllEditors",
        );
        const config = vscode.workspace.getConfiguration("composePreview");
        for (const key of SETTINGS) {
            await config.update(
                key,
                undefined,
                vscode.ConfigurationTarget.Global,
            );
        }
        catalogs?.server.close();
        if (scratch) await fs.rm(scratch, { recursive: true, force: true });
    });

    afterEach(async () => {
        // The designs live in a scratch directory: saving them is harmless, and
        // closing a dirty editor would otherwise wait on a "Save changes?" modal.
        await vscode.workspace.saveAll(false);
        await vscode.commands.executeCommand(
            "workbench.action.closeAllEditors",
        );
    });

    async function copyDesign(name: string): Promise<vscode.Uri> {
        const target = path.join(scratch, name);
        await fs.copyFile(path.join(FIXTURES, "state-actions.uid"), target);
        return vscode.Uri.file(target);
    }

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

    it("opens a .uid file in the UI Builder editor by default", async () => {
        const uri = await copyDesign("default-editor.uid");
        await vscode.commands.executeCommand("vscode.open", uri);
        await waitFor("the custom editor tab", () => !!activeCustomTab());
        const tab = activeCustomTab()!;
        assert.strictEqual(tab.viewType, VIEW_TYPE);
        assert.strictEqual(tab.uri.fsPath, uri.fsPath);
    });

    it("turns a canvas edit into a TextDocument edit that saves", async () => {
        const uri = await copyDesign("canvas-edit.uid");
        const document = await vscode.workspace.openTextDocument(uri);
        assert.strictEqual(titleOf(document), "State actions");

        await vscode.commands.executeCommand("vscode.openWith", uri, VIEW_TYPE);
        // ready → open (with the loopback catalog) → changed → WorkspaceEdit.
        await waitFor(
            "the editor's edit to reach the document",
            () => titleOf(document) === "State actions (edited)",
        );
        assert.ok(document.isDirty, "the edit leaves the document dirty");
        assert.ok(catalogs.requests() > 0, "the catalog came from the host");

        assert.ok(await document.save(), "the document saves");
        const onDisk = JSON.parse(await fs.readFile(uri.fsPath, "utf8")) as {
            title: string;
        };
        assert.strictEqual(onDisk.title, "State actions (edited)");
    });

    it("sends a change made outside the editor back to it", async () => {
        const uri = await copyDesign("external-edit.uid");
        const document = await vscode.workspace.openTextDocument(uri);
        await vscode.commands.executeCommand("vscode.openWith", uri, VIEW_TYPE);
        await waitFor(
            "the first edit",
            () => titleOf(document) === "State actions (edited)",
        );

        // As if typed in the text editor: the editor is sent a fresh `open`,
        // and the fake editor answers it with its one edit.
        const design = JSON.parse(document.getText()) as { title: string };
        design.title = "Renamed outside";
        const edit = new vscode.WorkspaceEdit();
        edit.replace(
            uri,
            new vscode.Range(
                document.positionAt(0),
                document.positionAt(document.getText().length),
            ),
            JSON.stringify(design, null, 4) + "\n",
        );
        assert.ok(await vscode.workspace.applyEdit(edit));
        await waitFor(
            "the editor to see the outside change",
            () => titleOf(document) === "Renamed outside (edited)",
        );
    });

    it("leaves a file that is not a design alone", async () => {
        const uri = await copyDesign("not-a-design.uid");
        await fs.writeFile(uri.fsPath, "{ this is not json");
        const document = await vscode.workspace.openTextDocument(uri);
        await vscode.commands.executeCommand("vscode.openWith", uri, VIEW_TYPE);
        await waitFor("the custom editor tab", () => !!activeCustomTab());
        // Give the page time to load and (wrongly) write something back.
        await new Promise((resolve) => setTimeout(resolve, 1_500));
        assert.strictEqual(document.getText(), "{ this is not json");
        assert.ok(!document.isDirty, "an unreadable design is not rewritten");
    });
});
