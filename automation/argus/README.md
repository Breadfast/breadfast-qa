# automation/argus

Scripts for Argus, the tracker that new bugs go to since 2026-12-23.

## attach_files.js: put evidence from disk on an issue

```bash
npm run argus-attach -- BS-414 ~/Downloads/BS-414/actual-spend-tracker-missing-then-shown.png ~/Downloads/BS-414/F-01-spend-tracker-missing-then-shown.mp4 --dry
npm run argus-attach -- BS-414 ~/Downloads/BS-414/actual-spend-tracker-missing-then-shown.png ~/Downloads/BS-414/F-01-spend-tracker-missing-then-shown.mp4
```

- `--dry` resolves the issue, lists what is already attached and prints the plan. Nothing is sent.
- A file already on the issue with the same name and size is skipped, so a re-run never duplicates.
- Same name with a different size is refused. `--replace` swaps the file inside the existing attachment.
- After sending, it reads the attachment list back and downloads every file to compare bytes with disk.
  Exit 0 means every file was verified. An HTTP 201 on its own is not treated as success.

The claude.ai Argus connector cannot do this. Its `add_attachment` takes the file as base64 inside
the tool call or as a public URL, so a local screenshot or recording cannot reach an issue through it.

## The adapter (D4): reads, phase 2

`createArgus()` is the only way active workflows read Argus. Skills will reach it through the tracker contract
(`automation/tracker/`, phase 3), not directly. Writes (phase 4) are described below.

```js
const argus = require('./automation/argus').createArgus();
await argus.requireAuth();                        // fails unless /me says authenticated: true
const { ref, item } = await argus.getIssue('BS-31'); // or 'breadfast.BS-31', or the numeric id
await argus.jiraBlock(item.id);                   // the Jira snapshot of an imported issue, or null
await argus.listComments(item.id);                // every comment, following the feed cursor
await argus.prdContext(233);                      // stories, comments, attachments and the spec
await argus.whereIs('B10-57635');                 // { status: 'prd', prdId: 233, … }
```

`whereIs` statuses: `issue` (with project), `prd`, `not-imported` (Jira knows the key, Argus holds no copy),
`restricted` (Argus has it, this key gets 403), `no-record` (nothing came back after retries; never read as
"absent"). A PRD's spec comes back as `{ kind: 'argus', markdown }`, `{ kind: 'external', url }` (a Google Doc:
read it with the Google Drive connector) or `null`.

Tests: `adapter.test.js` runs against a scripted fake API in `npm test`. Live read-only checks on real data:

```bash
ARGUS_LIVE=1 node --test automation/argus/live.test.js
```

More API facts (checked 27 Dec 2026): `GET /projects/{key}/issues/{n}` returns the full issue; `/issues/{id}/jira`
answers `{ panel: null }` for a native issue; the issue feed is paginated (`items`, `nextCursor`, `cursor=`);
`jira/search` can answer empty or HTTP 500 transiently, so reads retry; a PRD's `document` is `{ id, projectRef }`
or null and its `url` is an external link.

## Writes, phase 4

`writes.js` has one function per write route of the published reference (create and update an issue, set a field,
comment, checklist and items, link). It only sends. The tracker contract checks the write allowlist (D11) before
calling it and `verify.js` re-reads the item afterwards. A `POST` is never retried after it may have reached Argus
(a retry could create a duplicate); `PATCH`, `PUT` and `DELETE` retry on 5xx and 429.

- `file_bug.js` (`npm run file-bug`): the bug filer. It keeps the Jira filer's checks (no AC numbers, Environment
  block for mobile only, marked and named evidence, operator voice), builds the report into the description,
  resolves every field and option **by name** from the target project (ids differ per project), refuses duplicates,
  attaches the evidence through `attach_files.js` and re-reads every value.
- `post_hls.js` (`npm run post-hls`): the HLS as a native checklist, one item per scenario; the file may hold
  nothing but the HLS; at most 20 scenarios unless `--max`.
- `attach_files.js` also checks the allowlist now.
- Read-back traps: the create answer lists `fieldValues: []`, and an issue read keeps custom field values in
  `fields` (`fieldId`, `optionIds`, `value`), so verification reads `fields`.
- `live-write.test.js` runs only with `ARGUS_SANDBOX=<sandbox key>` (access item A7) and refuses any squad project.

## Argus API facts (checked 2026-12-23)

| | |
|---|---|
| API host | `https://argus-api.breadfast.app`, open to scripts. The web app `argus.breadfast.app` sits behind Google IAP, so scripts cannot use it. |
| Reference | `/docs` (OpenAPI 3.0.3, API 1.5.0); JSON at `/docs/json` |
| Auth | Personal API key in the `x-api-key` header. Create it at `argus.breadfast.app/account/api-keys`; it is shown once and has your own permissions. Store it as env `ARGUS_API_KEY` or `argusApiKey` in `automation/config/credentials.local.js`, never anywhere else. |
| Project in a path | `KEY` (e.g. `BS`), or `team.KEY` (e.g. `breadfast.BS`) when several of your teams use the same key |
| Issue by key | `GET /projects/{projectKey}/issues/{n}` returns the numeric `id` that other routes take |
| Attachments | `GET /issues/{id}/attachments` returns `[{id, filename, contentType, sizeBytes, createdAt, url}]`. `POST /issues/{id}/attachments` takes multipart field `file`. `PUT /attachments/{publicId}` replaces the file. `DELETE /attachments/{publicId}` cannot be undone. `POST /issues/{id}/attachments/import` takes JSON `{filename, url \| contentBase64, contentType}`. |
| Download | `GET /attachments/{publicId}/raw` needs no auth. Anyone with the link can open the file. |
| Errors | `{ "error": "...", "code"?: "..." }`; `413` = file too large |
| Who am I | `GET /me`; without a valid key it answers `200 {"authenticated": false}` instead of failing |
