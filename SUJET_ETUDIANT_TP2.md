# TP2 — Audio Upload and Playback Library

## Objective

Build a pleasant and robust audio library using server-side pagination and authenticated audio playback.

Maximum duration: 2 hours. The backend already provides the necessary endpoints: do not modify it for the main tasks.

## Prerequisites

TP1 must be functional. The backend must be running, the frontend must use the correct target in `proxy.conf.json`, and the test account must be able to log in. Prepare a few royalty-free audio files smaller than 25 MB. Two are available in `fichiers-audio-de-test`.

The contract is: `GET /api/tracks?page=1&limit=5`, `POST /api/tracks` with the multipart fields `audio` and `title`, and `GET /api/tracks/:id/audio` with a JWT.

## Suggested schedule

| Time | Activity | Expected output |
|---|---|---|
| 0:00–0:10 | Authentication flow verification | logged-in user |
| 0:10–0:55 | Paginated library | functional server-side pages |
| 0:55–1:45 | Audio upload and playback | track uploaded and played |
| 1:45–2:00 | Cards, errors, and Network verification | presentable interface and evidence |

## Task 2 — Paginated library

The backend already provides `GET /api/tracks?page=1&limit=5`. Do not modify the backend for this task.

Implement or verify `TrackService.list(page, limit)` so that it actually passes `page` and `limit`. The expected flow is:

```text
library component → TrackService → HttpClient → GET /api/tracks?page=...&limit=...
```

Represent the following with Signals:

- the `tracks` list;
- the current `page`;
- the total number of pages, `pages`;
- the loading state, `loading`;
- any error.

Display the results with `@for`, the empty state with `@empty`, and the loading state with `@if`. Add “Previous” and “Next” buttons, disabled at the boundaries.

After each page change, make a new HTTP request. Fetching all tracks and then slicing them locally in Angular is prohibited.

### ADVANCED — Angular Material

Use the Paginator component from the Angular Material UI library. See it in action at https://material.angular.dev/components/paginator/overview.

### ADVANCED — Mongoose pagination

This option is optional. There is a powerful Mongoose plugin, `aggregate-paginate-v2`, described in the Angular slides in the back-end section. This task consists of making the backend implement pagination using this plugin. Note that the plugin returns much more complete data to the client, so `API_CONTRACT.md` and the frontend will also need to be updated.

## Task 3 — Analysis and improvement of audio upload and playback

The backend and `frontend-starter` already provide the main upload and secure playback mechanism. Do not reimplement what already exists and do not modify the HTTP contract.

Begin by identifying which files and methods contain: file selection, `FormData` construction, the upload HTTP call, `Blob` retrieval, `ObjectURL` creation, assignment to the `<audio>` player, and revocation of the previous URL. Explain the component → service → `HttpClient` → API flow, then the API → `Blob` → `ObjectURL` → audio player flow.

In your browser's debugger Network tab and in the code, also locate the interceptor that adds the JWT to the audio request. Explain why a URL placed directly in `src` does not automatically receive this header.

The backend already checks that the multipart data contains the `audio` file, reads the `title` field, accepts the expected audio formats, and rejects files larger than 25 MB. Identify these checks in the backend code and verify that the frontend correctly builds the `FormData` with exactly `audio` and `title`.

Complete only what is missing on the frontend: also perform these checks before the HTTP call, then display a clear error message if the file is invalid. Explain why frontend validation improves the user experience but can never replace backend validation.

Add or complete only the interface elements missing during upload:

- display a loading state;
- disable the button and prevent duplicate submissions;
- display server errors;
- display a success message;
- clear the form and reload the first page after success.

Present the tracks as responsive and accessible cards. A card may display the title, original name, format, size, date added, and a playback action.

Check the existing playback mechanism and complete what is missing: display the current track, display an understandable audio error, and revoke the final `ObjectURL` when the component is destroyed. Distinguish between downloading a complete `Blob`, browser buffering, and server-side streaming.

### Questions about memory, buffering, and streaming

- Does the backend load the entire file into memory, or can it send it progressively from disk?
- With `HttpClient` and `responseType: "blob"`, when does the component generally receive the file?
- If the library contains 100 tracks, are all 100 audio files loaded into memory as soon as the list is displayed? Justify the answer based on the code.
- What difference would there be with 100 `<audio>` elements using a direct HTTP URL?
- Why must the URL created by `URL.createObjectURL` be revoked?

## Optional improvements

- upload progress bar;
- deletion with confirmation via `DELETE /api/tracks/:id`;
- refresh after deletion;
- human-readable size and date formatting;
- title filter.

## ADVANCED — Cover image

Add a cover image for each track. Two approaches are possible:

- allow the user to upload an image associated with the track;
- search for an image on the Web, as well as other metadata available from ID3 tags or the file name (title, author, etc.). Find out what ID3 tags provide and which public web services can be used for this task.

This option requires identifying the data and API changes before any implementation. Follow security, accessibility, and image usage rights rules.

## Network checkpoint

Verify:

- that each page change modifies the `page` parameter;
- that the upload is multipart and contains `audio` and `title`;
- that the playback response is an audio stream;
- that a `400` error is displayed for an invalid file;
- that a track can only be played by its owner.

## TP2 deliverables

- completed frontend code;
- readable library cards;
- Network capture of pagination or upload;
- capture or demonstration of authenticated audio playback;
- written explanation of the choice of `Blob` and `ObjectURL`;
- answers to the questions about memory, buffering, and audio streaming.
