# TP2 - Analysis of Blob, Memory, Buffering, and Streaming

## Complete upload flow

The expected flow is:

```text
file selection
  -> TracksPageComponent.choose()
  -> TrackService.upload(file, title)
  -> FormData(audio, title)
  -> HttpClient.post('/api/tracks')
  -> authInterceptor
  -> backend auth + Multer
  -> file on disk + metadata in MongoDB
```

In the starter, the entry points are
[tracks-page.ts](frontend-starter/src/app/components/tracks-page/tracks-page.ts)
for selection and component state, then
[track.service.ts](frontend-starter/src/app/shared/services/track.service.ts)
for the HTTP call.

## Complete playback flow

```text
click Play
  -> TracksPageComponent.play(track)
  -> TrackService.audio(track.id)
  -> HttpClient.get(..., responseType: 'blob')
  -> authInterceptor adds Authorization
  -> GET /api/tracks/:id/audio
  -> backend checks ownership
  -> audio response
  -> Blob in the browser
  -> URL.createObjectURL(blob)
  -> [src]="audioUrl()" on <audio>
```

The file can be played because the player receives a temporary local URL, not
because it directly calls the private route.

## Why use `Blob` and `ObjectURL`?

`Blob` represents the bytes received by the browser together with their MIME
type. With `responseType: 'blob'`, Angular controls the request and the
interceptor can add the JWT.

`URL.createObjectURL(blob)` creates a local URL that can be used by the
`audio` element. This URL is not a public copy of the file and does not contain
the token. It remains valid until it is revoked or the document is destroyed.

Call `URL.revokeObjectURL(url)` before replacing the URL and in `ngOnDestroy`.
Otherwise, the browser may keep resources associated with the Blobs longer than
necessary. Keep the old URL value, revoke it, then store the new URL.

## Why is `src="/api/tracks/:id/audio"` not enough?

An HTML `<audio>` element makes its own network request. That request does not
pass through `HttpClient`, so the interceptor in
[auth.interceptor.ts](frontend-starter/src/app/shared/interceptors/auth.interceptor.ts)
cannot add the `Authorization` header. With a protected route, the direct
request is rejected or does not provide application-level control over
authentication errors.

## Does the backend load the entire file into memory?

For uploads, `multer.diskStorage` writes the file to
`backend/data/uploads`: the backend does not store the audio content in
MongoDB and does not use `memoryStorage`.

For playback, `res.sendFile(audioPath)` serves the file from disk. Express and
the HTTP server can send the content progressively; the code does not
intentionally create a huge JSON response or load the complete file into an
application-level JavaScript buffer.

This does not mean that every layer is always instantly streaming: the
operating system, HTTP server, and browser may use buffers, and exact behavior
also depends on HTTP headers and the player's range requests.

## When does the component receive a `Blob`?

With Angular `HttpClient` and `responseType: 'blob'`, the observable generally
emits when the response body is available as a complete Blob. The browser may
receive bytes progressively during the transfer, but the component does not
receive a partial Blob for every packet.

Consequences:

- the play action should be able to display a loading state;
- a large file may have to finish downloading before playback starts;
- `Blob` is simple and compatible with interceptor-based authentication;
- this is not the same experience as a player connected directly to an HTTP
  URL that can buffer and request ranges.

## What happens with 100 tracks?

The `GET /api/tracks` response contains only the metadata for the current page.
The service requests audio content only in `play(track)`. Therefore, displaying
100 tracks does not trigger 100 audio downloads or put all 100 files in
memory.

With an implementation using a single `audioUrl`, the interface loads one
track at a time. When another track is played, the previous URL is revoked
before the new one replaces it.

## What is different with 100 `<audio>` elements using direct URLs?

With 100 `<audio src="...">` elements, each element has a remote source.
Depending on the browser, the `preload` attribute, visibility, and user
actions, several requests or buffers may be opened. The files are not
necessarily all downloaded completely, but the browser manages 100 sources
instead of one.

In addition, a direct URL does not benefit from the Angular interceptor. It
therefore cannot directly use this private API without another authentication
mechanism, such as server-managed temporary URLs.

## Answers about security and ownership

- The list is restricted to the owner with
  `Track.find({ ownerId: req.auth.sub })`.
- Playback also checks both `_id` **and** `ownerId`.
- An authenticated user should not be able to play another user's track by
  simply changing the identifier in the URL.
- The frontend can display a clear `404`, `401`, or `403` error, but the real
  protection must remain in the backend.
