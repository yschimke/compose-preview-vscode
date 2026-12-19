// Plays the compose-ui-builder web editor's side of the host bridge
// (HostBridgeApp.kt there) for the Electron suite, so the custom editor can be
// driven in a real VS Code without the ~90 MB Wasm archive.
//
// On every `compose-ui-builder/open` it answers with one edit, as a person
// changing the design on the canvas would: the title gains " (edited)". A
// design that already carries the suffix is left alone, so an echo can never
// loop.
(() => {
    const host = globalThis.composeUiBuilderHost;
    if (!host) {
        throw new Error(
            "the host bootstrap did not define composeUiBuilderHost",
        );
    }
    const SUFFIX = " (edited)";
    window.addEventListener("message", (event) => {
        const data = event.data;
        if (!data || data.type !== "compose-ui-builder/open") return;
        const design = JSON.parse(data.document);
        const capabilities = JSON.parse(data.capabilities);
        if (!Array.isArray(capabilities.components)) {
            host.postMessage({
                type: "compose-ui-builder/error",
                message: "open carried no catalog capabilities",
            });
            return;
        }
        if (design.title.endsWith(SUFFIX)) return;
        design.title += SUFFIX;
        host.postMessage({
            type: "compose-ui-builder/changed",
            document: JSON.stringify(design, null, 4) + "\n",
        });
    });
    host.postMessage({ type: "compose-ui-builder/ready" });
})();
