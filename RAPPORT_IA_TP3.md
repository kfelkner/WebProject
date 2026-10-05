# AI Usage Report - TP3

## Mission 5 — Track Deletion

### Objective

Add reliable track deletion on the frontend without calling `HttpClient` directly from the component. Deletion must require confirmation, prevent double-clicks, inform the user of the result, and refresh the list.

### Main Prompt

Analyze the TP3 assignment and the existing Angular application, then implement and test track deletion through `TrackService`, including cases where the track has already been deleted (`404`) or access is denied (`401`/`403`).

### Plan Proposed by the Agent

1. Check the `DELETE /api/tracks/:id` contract.
2. Examine `TrackService` and `TracksPageComponent`.
3. Keep the HTTP call inside `TrackService`.
4. Verify confirmation, request locking, user feedback, and list refresh.
5. Test the URL, HTTP method, success, error, and refresh behavior.

### Checks Performed by the Team

- Verify that confirmation is requested before the call.
- Verify that a second click does not produce a second request.
- Verify that the list is refreshed after successful deletion.
- Verify messages for `404`, `401`, and `403` responses.
- Verify that the selected audio is cleaned up if the deleted track was playing.
- Manually verify in Network that only one `DELETE` request is sent after confirmation.

### Errors or Rejected Proposals

- The component must not inject `HttpClient` directly.
- An Angular guard or a disabled interface is not server-side protection.
- Complete HTTP error objects must not be written to the console because they may contain sensitive information.

### Files Actually Modified

- `frontend-starter/src/app/components/tracks-page/tracks-page.ts`
- `frontend-starter/src/app/components/tracks-page/tracks-page.html`
- `frontend-starter/src/app/components/tracks-page/tracks-page.spec.ts`

### Evidence of Functionality

- The deletion test verifies the service call, track ID, request lock, and list refresh.
- The frontend suite contains 6 passing tests.
- The Angular build passes.
- The Network capture of a confirmed deletion still needs to be completed manually in the browser.

### What Each Team Member Can Now Explain Without the Agent

- Why the component uses `TrackService`.
- Why the backend actually verifies the JWT and track ownership.
- Why a track visible in the interface may return `404` if it was deleted in another tab.
- Why a deletion state is needed to prevent duplicate requests.

## Mission 6 — Upload Progress

### Objective

Display upload states and progress percentage, disable the relevant controls during upload, and allow another attempt after a failure.

### Main Prompt

Extend the existing Angular upload to use the `UploadProgress` and `Response` HTTP events, then write a test that simulates progress, the final response, and an error.

### Plan Proposed by the Agent

1. Keep `observe: 'events'` and `reportProgress: true`.
2. Distinguish idle, uploading, success, and failure states.
3. Calculate the percentage with `loaded / total * 100`.
4. Disable the controls during upload.
5. Reset the controls after success and refresh the list.
6. Return to the idle state after an error without logging secrets.

### Checks Performed by the Team

- Verify that the form fields are disabled during upload.
- Verify that the button prevents a second submission.
- Verify that the progress bar displays the simulated percentage.
- Verify that the final response displays success and refreshes the list.
- Verify that an error allows another attempt.
- Manually verify upload events in Network.

### Errors or Rejected Proposals

- An upload with progress must not be handled like a request that only receives a final response.
- The percentage must not be calculated when the server does not provide a total size.
- The password and JWT must never be displayed in the console or interface.

### Files Actually Modified

- `frontend-starter/src/app/components/tracks-page/tracks-page.ts`
- `frontend-starter/src/app/components/tracks-page/tracks-page.html`
- `frontend-starter/src/app/components/tracks-page/tracks-page.spec.ts`

### Evidence of Functionality

- The test simulates a 50% progress event followed by a `201` response.
- The test verifies the transition to the completed state, progress reaching 100%, and list refresh.
- The Angular build passes.
- The Network capture of an upload and its progress events still needs to be completed manually.

### What Each Team Member Can Now Explain Without the Agent

- The difference between a progress event and the final response event.
- How the percentage is calculated from loaded bytes and total bytes.
- Why submission must be locked during upload.

## Mission 7 — Automated Tests

### Objective

Verify the HTTP contract and frontend behavior without depending on a running backend or MongoDB database.

### Main Prompt

Set up the missing Angular tests and add focused tests for services, the interceptor, the guard, deletion, and upload.

### Plan Proposed by the Agent

- Add the DOM environment required by Angular/Vitest.
- Add `HttpTestingController` to intercept requests.
- Test URLs, methods, parameters, bodies, and headers.
- Test component state transitions with a mocked `TrackService`.
- Add some backend tests that do not depend on MongoDB.

### Checks Performed

| Check | Result |
|---|---|
| Frontend tests | 6 passed |
| Backend tests | 5 passed |
| Frontend `npm run build` | Passed |
| `git diff --check` | Passed |
| MongoDB required for frontend tests | No |
| HTTP tests isolated from the backend | Yes |

### Files Actually Modified

- `frontend-starter/package.json`
- `frontend-starter/package-lock.json`
- `frontend-starter/angular.json`
- `frontend-starter/src/app/shared/services/services.spec.ts`
- `frontend-starter/src/app/components/tracks-page/tracks-page.spec.ts`
- `backend/test/api.test.js`

### Evidence of Functionality

Running `npm test` in `frontend-starter` produces:

```text
Test Files  2 passed
Tests       6 passed
```

Running `node --test` from the project root produces:

```text
tests 5
pass 5
fail 0
```

Running `npm run build` in `frontend-starter` completes successfully.

### What Each Team Member Can Now Explain Without the Agent

- A unit test isolates one unit and replaces its dependencies.
- An integration test verifies several real components working together.
- `HttpTestingController` verifies the HTTP contract without sending a real request.
- An interceptor test verifies header modification.
- A guard test verifies the navigation decision based on token presence.

## Deliverables Status

### Completed

- Frontend track deletion with confirmation, locking, messages, and refresh.
- Upload progress and success/failure state handling.
- Six focused frontend tests.
- Three backend authentication contract tests.
- Validated frontend build.

### To Be Completed Manually

- Network capture of a confirmed deletion.
- Network capture of an upload with progress.
- Final browser check for unexpected errors.
- Visual verification that no password or JWT is logged.
