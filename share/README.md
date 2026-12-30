# localscribe-share

An optional server for share links. The packaged app has sharing turned off and never contacts it. For now it is only used in development.

The meeting is encrypted on the Mac before it is uploaded. The server stores only the encrypted file. The key is in the part of the link after `#`, which browsers don't send to the server.

## Run it locally

```sh
pnpm share:dev            # http://localhost:8787, data in share/.data
```

Set `SHARE_API_URL=http://localhost:8787` in `be/.env` and start the API with `pnpm be:dev` to connect to it. With `share/.env.example` copied to `share/.env`, links expire after a minute, which makes that part easy to try.

## How it is put together

| File | |
|---|---|
| `src/app.ts` | Request handling: `/api/shares` for uploads and `/s/:id` for the viewer |
| `src/store.ts` | Encrypted files and their expiry dates on disk |
| `src/limits.ts` | Limits per client and per day, and the total storage limit |
| `src/main.ts` | Starts the server and deletes expired files |
| `viewer/` | The page that decrypts and shows a shared meeting |
