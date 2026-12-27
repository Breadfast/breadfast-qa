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
