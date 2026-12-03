/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
export * from "./address";
export * from "./adapters";
export * from "./resolve";
export * from "./references";
export * from "./page-adapter";
export * from "./fuzzy";
export * from "./insert-registry";
export * from "./mention-registry";
export * from "./ink-layer";
export * from "./default-adapters";
export * from "./react-snapshots";

// The defaults are installed from a file of their own, which first-screen code imports directly
// (this index re-exports everything, the ink layer included: CONTRACTS 11.2.1).
export { installWorkspaceObjectDefaults, loadWorkspaceObjectExtras, setWorkspaceTodoLabelsWhenLoaded } from "./install";

export { WORKSPACE_TODOS_KIND, registerWorkspaceTodos, setWorkspaceTodoLabels } from "./todos-collection";
export { publishPage, publishState, publishedPageUrl, unpublishPage } from "./publish";
