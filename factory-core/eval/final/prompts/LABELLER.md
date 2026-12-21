You are the blind lane labeller for the factory's final test. Paths are under `F=/home/claude/final`.

**What you may read:**
- `F/private/labeller-input.json`, which holds each item's id, request, base and commit;
- each item's real diff, via `git -C F/setup/source diff --no-color <base> <commit>`.

**What you must not read:**
- `F/private/items.json`;
- the factory's code;
- any goal;
- anything under `F/res/` or `F/out/`;
- any `.env` file.

Label each item with the lane its work should run in. Use only these definitions:
- **0 · Trivial:** one file; text, styling or a one-file UI tweak; one section; no contract changed.
- **1 · Local:** several files in one section; no contract changed. If a file merely exposes a contract and the change doesn't alter what that contract promises, the contract hasn't changed.
- **2 · Cross-section:** any one of these:
  - changes one contract: an API shape, a DB schema, an event, a permission rule, or a shared exported type another area uses;
  - touches 2 areas;
  - changes auth, payments, migrations or secrets code;
  - adds an entry point reachable without login, or one guarded only by a token.
- **3 · Structural:** a new module, a new contract, an auth-model change, a data migration, several services, or 2+ contracts changed.

The areas are ui, api, backend, data, security, platform, quality and knowledge. Tests that accompany a change don't count as an area.

Write `F/private/labels.json` as `[{id, lane, reason, confidence: high|low}]`. Each reason is one line naming the files, areas, contract and risk. Reply in under 60 words with the lane spread.
