# Kogwistar Workflow Studio

Standalone XYFlow editor for Kogwistar workflow designs. It edits ordinary
workflow nodes and edges through the existing runtime API; it is not another
workflow engine.

## Run

Requires Node 20.13+.

```powershell
npm install
npm run dev
```

By default, the Vite dev server proxies `/api/**` and `/auth/**` to
`http://127.0.0.1:28110`. Point the proxy at another local core server with:

```powershell
$env:KOGWISTAR_PROXY_TARGET = 'http://127.0.0.1:28110'
npm run dev
```

For a separate-origin deployment, set `VITE_KOGWISTAR_API_ROOT` to the backend
root instead. In that case, add the Studio origin to the backend
`ALLOWED_ORIGINS` setting.

Production checks:

```powershell
npm run build
npm run lint
```

Browser tests use deterministic Playwright fixtures:

```powershell
npm run e2e:install
npm run e2e
```

Playwright starts the local Vite server and intercepts every `/api/**` request.
These tests cover editor interactions against mocked API responses; they do
not verify live authentication, backend ACL behavior, or wire-format parity.

## Backend contract

The app uses these existing endpoints:

| UI action | Kogwistar endpoint |
| --- | --- |
| Load graph | `GET /api/workflow/design/{id}/graph` |
| Load resolver catalog | `GET /api/workflow/catalog/ops` |
| Load history | `GET /api/workflow/design/{id}/history` |
| Add or edit node | `POST /api/workflow/design/{id}/nodes` |
| Add or edit edge | `POST /api/workflow/design/{id}/edges` |
| Delete node or edge | `DELETE /api/workflow/design/{id}/nodes/{node}` or `/edges/{edge}` |
| Undo / redo | `POST /api/workflow/design/{id}/undo` or `/redo` |

XYFlow node positions are editor presentation state. They are stored in
browser `localStorage` by workflow ID and never become workflow execution
truth. Node labels, resolver operations, start/terminal flags, metadata, edge
predicates, and graph history remain Kogwistar data.

## Nested workflows and run routes

Selecting a node that references a child with `wf_child_workflow_id` or
`wf_subworkflow_id` opens that workflow in the same canvas. Breadcrumbs navigate
back through the current workflow path; a cycle already in that path is not
opened twice, and nesting is limited to eight canvases. Each workflow keeps its
own browser-local layout. Child graph reads and edits use the same server-side
ACL checks as top-level workflows; missing or unauthorized children surface as
errors rather than silently opening another graph.

Run-route overlay has an integration gap. The Studio requests
`GET /api/workflow/runs/{run_id}/events` and treats its response as JSON, but
the current Kogwistar endpoint streams Server-Sent Events. The Playwright test
mock returns JSON and therefore does not prove live run highlighting works.
All design edges remain visible regardless: edge predicates describe possible
routing, while `edge_selected` events would be execution evidence, not a
prediction for other predicate results.

## Authentication and authorization

Sign in uses Kogwistar's existing `/api/auth/login` flow. A returned token is
kept in browser session storage and sent as a Bearer token. The UI is not a
security boundary. Kogwistar enforces role, namespace, and workflow ACL on
design graph/history reads and design mutations; catalog reads require the
server's read role and namespace checks.

Security limitation: the current `GET /api/workflow/runs/{run_id}/events`
handler checks read role and namespace but does not apply the per-workflow ACL
guard used by the run-detail and design endpoints. Do not rely on this route
for confidential workflow provenance until the core endpoint enforces that
authorization. This also needs a real-backend test when the response contract
is aligned with Studio.

## Design semantics

The canvas exposes ordinary Kogwistar graph semantics: nodes, directed
`wf_next` edges, predicates, resolver operations, start/terminal metadata, and
reversible design history. Goal workflows are represented by their ordinary
cyclic graph and optional metadata, not by a second editor runtime.
