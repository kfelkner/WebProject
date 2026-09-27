# TP2 - Implementation Guide

This document explains how to complete TP2 in `frontend-starter` without
changing the HTTP contract provided by the backend.

## 1. Prepare and verify the project

1. Start MongoDB and the backend.
2. Check that `frontend-starter/proxy.conf.json` points to the backend URL.
3. Start Angular with `npm start`.
4. Create an account or use the test account, then log in.
5. Keep two royalty-free audio files smaller than 25 MB available.

The routes to keep are:

| Action | Request |
| --- | --- |
| List tracks | `GET /api/tracks?page=1&limit=5` |
| Upload | `POST /api/tracks` as `multipart/form-data` |
| Play | `GET /api/tracks/:id/audio` with a JWT |

The upload form must contain exactly the multipart fields `audio` and `title`.

## 2. Server-side pagination

### Service

The file [track.service.ts](frontend-starter/src/app/shared/services/track.service.ts)
already has the right idea: use `HttpClient` with query parameters. Keep an
explicit signature and pass both values on every request:

```ts
list(page = 1, limit = 5) {
  return this.http.get<Page<Track>>('/api/tracks', {
    params: { page, limit },
  });
}
```

Do not fetch the complete list and slice it locally. Every page change must
trigger a new HTTP request.

### Component state

In [tracks-page.ts](frontend-starter/src/app/components/tracks-page/tracks-page.ts),
represent the following with Signals:

```ts
readonly tracks = signal<Track[]>([]);
readonly page = signal(1);
readonly pages = signal(1);
readonly loading = signal(false);
readonly error = signal('');
```

Centralize loading in a method that:

1. sets `loading` to `true`;
2. clears the previous error message;
3. calls `service.list(this.page(), 5)`;
4. updates `tracks` and `pages` from the response;
5. sets `loading` back to `false` in both the `next` and `error` callbacks;
6. converts the error into a message that is understandable to the user.

The page-change method must reject values outside the valid range:

```ts
go(targetPage: number): void {
  if (targetPage < 1 || targetPage > this.pages() || targetPage === this.page()) {
    return;
  }
  this.page.set(targetPage);
  this.load();
}
```

After a successful upload, set `page` to `1`, then call `load()`.

### Template

In [tracks-page.html](frontend-starter/src/app/components/tracks-page/tracks-page.html):

- use `@if (loading())` for the loading indicator;
- use `@if (error())` for the error message;
- use `@for (track of tracks(); track track.id)` for results;
- use `@empty` when there are no tracks;
- disable “Previous” on the first page;
- disable “Next” on the last page.

Example structure:

```html
@if (loading()) {
  <p role="status">Loading...</p>
}
@if (error()) {
  <p role="alert">{{ error() }}</p>
}

@for (track of tracks(); track track.id) {
  <!-- accessible track card -->
} @empty {
  <p>No tracks.</p>
}

<button type="button" (click)="go(page() - 1)" [disabled]="loading() || page() === 1">
  Previous
</button>
<span>Page {{ page() }} / {{ pages() }}</span>
<button type="button" (click)="go(page() + 1)" [disabled]="loading() || page() === pages()">
  Next
</button>
```

### Angular Material option

This option is optional. Install `@angular/material`, add `MatPaginatorModule`
to the standalone component imports, and connect `(page)` to a method that
converts `event.pageIndex` (zero-based) into an API page (one-based):

```ts
goFromPaginator(event: PageEvent): void {
  this.page.set(event.pageIndex + 1);
  this.load();
}
```

The total number of items comes from `response.total`, and the page size must
remain consistent with the value sent to the backend.

## 3. Upload with validation and UI states

The service in [track.service.ts](frontend-starter/src/app/shared/services/track.service.ts)
must build `FormData` as follows:

```ts
const body = new FormData();
body.append('audio', file);
body.append('title', title);
return this.http.post<Track>('/api/tracks', body);
```

Do not set `Content-Type` manually: the browser adds the boundary required for
`multipart/form-data`.

In the component, add Signals such as `uploading`, `uploadError`, and
`uploadSuccess`. Before making the HTTP call:

1. check that a file has been selected;
2. check that `file.size <= 25 * 1024 * 1024`;
3. check the MIME type against `audio/mpeg`, `audio/wav`, `audio/x-wav`,
   `audio/ogg`, `audio/mp4`, and `audio/x-m4a`;
4. display an error and do not call the backend if a check fails;
5. reject the upload if `uploading()` is already `true`.

Disable the upload button when no file is selected or while the upload is in
progress. In `next`:

- display a confirmation;
- clear the title;
- clear the file reference;
- reset the page to 1;
- reload the library.

In `error`, display the backend message when available, otherwise show a
generic message. Frontend validation provides immediate feedback, but it never
replaces backend validation: a request can be constructed outside the UI.

## 4. Accessible and responsive cards

Replace the track rows with cards in
[tracks-page.html](frontend-starter/src/app/components/tracks-page/tracks-page.html).

Each card may display:

- the title;
- the original filename;
- the MIME format;
- a formatted file size;
- the date added;
- a playback button with an explicit `aria-label`.

Use a container with `display: grid`, adaptive columns, and mobile-friendly
dimensions in
[tracks-page.css](frontend-starter/src/app/components/tracks-page/tracks-page.css).
Buttons must be keyboard accessible, and error and success messages should use
`role="alert"` or `role="status"`.

## 5. Authenticated audio playback

The service should keep:

```ts
audio(id: string) {
  return this.http.get(`/api/tracks/${id}/audio`, {
    responseType: 'blob',
  });
}
```

In the component, keep track of the current track and current URL:

```ts
readonly currentTrack = signal<Track | null>(null);
readonly audioUrl = signal('');
readonly audioError = signal('');
```

When the user clicks “Play”:

1. clear the previous error;
2. call `service.audio(track.id)`;
3. revoke the previous ObjectURL if one exists;
4. create `URL.createObjectURL(blob)`;
5. store the current track and the new URL;
6. display the audio player.

The player should expose an understandable error with
`(error)="onAudioError()"`. Add `ngOnDestroy` and revoke the final URL:

```ts
ngOnDestroy(): void {
  const url = this.audioUrl();
  if (url) {
    URL.revokeObjectURL(url);
  }
}
```

A direct URL in `src` does not go through `HttpClient`, so the Angular
interceptor cannot automatically add `Authorization`. The
`HttpClient -> Blob -> ObjectURL` approach allows an authenticated request,
then gives the player a temporary local URL.

## 6. What the backend already validates

The checks are visible in [app.js](backend/src/app.js):

- `auth` requires an `Authorization` header containing the authenticated token;
- `multer.diskStorage` writes the file to disk;
- `limits.fileSize` enforces the 25 MB limit;
- `fileFilter` restricts MIME types;
- `upload.single("audio")` expects the `audio` file field;
- `req.body.title` reads the `title` text field;
- the list is filtered by `ownerId`;
- playback looks up the track using `_id` and `ownerId`.

The frontend should therefore complete the user experience, not reimplement
storage, authorization, or the routes.

## 7. Optional improvements

Implement these options only after the main requirements:

- upload progress with `observe: 'events'` and `reportProgress: true`;
- deletion with confirmation followed by a refresh;
- human-readable size and date formatting;
- title filtering;
- cover images.

For cover art, first document the new field, routes, and security/accessibility
rules. ID3 tags can provide the title, artist, album, year, and embedded artwork;
any remote image must respect usage rights and be validated before display.
