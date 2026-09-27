# TP2 - Verification, Network, and Deliverables

## Functional checklist

- [ ] The user can log in before opening the library.
- [ ] The library displays a loading state.
- [ ] The library displays an empty state with `@empty`.
- [ ] Tracks are rendered with `@for`.
- [ ] “Previous” is disabled on page 1.
- [ ] “Next” is disabled on the last page.
- [ ] A page change starts a new HTTP request.
- [ ] The request sends `page` and `limit`.
- [ ] No local `slice` replaces server-side pagination.
- [ ] Selecting a file over 25 MB displays an error.
- [ ] Selecting an unsupported MIME type displays an error.
- [ ] The upload button is disabled during upload.
- [ ] A double click does not create two uploads.
- [ ] `FormData` contains exactly `audio` and `title`.
- [ ] A server error is visible.
- [ ] A success message is visible.
- [ ] After success, the form is cleared and page 1 is reloaded.
- [ ] Cards are keyboard accessible and usable on mobile.
- [ ] The track currently being played is identified.
- [ ] An audio error is explained to the user.
- [ ] The previous ObjectURL is revoked.
- [ ] The final ObjectURL is revoked when the component is destroyed.

## Verification in the Network tab

### Pagination

1. Open DevTools, open the **Network** tab, and filter for `tracks`.
2. Click “Next”.
3. Confirm a request such as `GET /api/tracks?page=2&limit=5` (the parameter
   order may vary).
4. Click “Previous” and confirm that the request returns to `page=1`.
5. Check that the response contains `items`, `page`, `limit`, `total`, and
   `pages`.

### Upload

1. Choose a valid file and enter a title.
2. Observe a `POST /api/tracks` request.
3. In **Payload**, verify `multipart/form-data`.
4. Verify the exact presence of `audio` and `title`.
5. Verify the `201` response and the track metadata.
6. Test an oversized or unsupported file and verify a `400` response, with no
   new track added to the list.

### Playback

1. Click the play button.
2. Observe `GET /api/tracks/<id>/audio`.
3. Verify that the request contains an `Authorization` header with the
   authenticated token (do not expose the token in the screenshot).
4. Verify an audio response type such as `audio/mpeg` or `audio/wav`.
5. Confirm that the player is populated after the Blob is received.
6. Log in with another account and try to use the identifier: the API must
   reject access to a track that does not belong to that account.

Do not include a real JWT in a shared screenshot. Mask tokens, sensitive
addresses, and personal data before submitting evidence.

## Error scenarios to test

| Scenario | Expected result |
| --- | --- |
| No file selected | No request, selection message |
| File over 25 MB | Frontend message, no request |
| Unsupported MIME type | Frontend message, no request |
| Backend stopped during loading | Loading error message |
| Upload rejected by backend | Server message visible, button usable again |
| Expired JWT | Understandable authentication message |
| Track owned by another user | Rejected response, no audio displayed |
| Audio player error | Understandable playback message |

## Deliverables

- Completed frontend code.
- Responsive and accessible library cards.
- A Network capture of pagination or upload.
- A capture or demonstration of authenticated playback.
- A written explanation of the choice of `Blob` and `ObjectURL`.
- Answers to the memory, buffering, and streaming questions.

The documents
[TP2_IMPLEMENTATION_GUIDE.md](TP2_IMPLEMENTATION_GUIDE.md) and
[TP2_ANALYSE_MEMOIRE_STREAMING.md](TP2_ANALYSE_MEMOIRE_STREAMING.md) can form
the written part, while this checklist supports final validation.

## Recommended two-hour schedule

| Duration | Work |
| --- | --- |
| 10 min | Verify login, proxy, and backend |
| 45 min | Complete Signals, service, and pagination |
| 50 min | Complete validation, upload, and playback |
| 15 min | Cards, errors, Network captures, and cleanup |
