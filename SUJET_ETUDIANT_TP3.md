# TP3 — Frontend Reliability and Enhancement

## Objective

Evolve an existing Angular application without breaking the functionality from TP1 and TP2. You will add a business feature, handle an asynchronous operation more precisely, and write automated tests.

Maximum duration: 2 hours. Work in pairs. The use of an AI assistant is permitted, but each member must be able to explain the code and tests produced.

## Prerequisites

TP1 and TP2 must be functional: login, profile, pagination, upload, and audio playback. The provided backend remains unchanged for the mandatory tasks.

Review `API_CONTRACT.md`. The flows studied in this TP are:

```text
track card → TrackService → HttpClient → DELETE /api/tracks/:id
upload form → TrackService → HttpClient → progress events
tests → isolated services/components → simulated HTTP responses
```

## Suggested schedule

| Time | Activity | Expected outcome |
|---|---|---|
| 0:00–0:15 | Review of the existing code and tests | Gaps identified |
| 0:15–0:50 | Deleting a track | Deletion confirmed and interface refreshed |
| 0:50–1:20 | Upload progress | Percentage and states visible |
| 1:20–1:50 | Automated tests | Reproducible tests |
| 1:50–2:00 | Build, Network, and presentation | Final evidence |

## Mission 5 — Deleting a Track

The backend already provides the following endpoint:

```http
DELETE /api/tracks/:id
```

Add the following on the frontend:

- a “Delete” action in each card;
- a confirmation before deletion;
- a deletion state to prevent double-clicks;
- a success or error message (Angular SnackBar component);
- update the page content after deletion;
- handling of the case where the track no longer exists (it is displayed on screen but was deleted in the meantime, for example in another tab) or does not belong to the user.

First identify the relevant component and service. The component must not call `HttpClient` directly: the call must go through `TrackService`.

Explain why the Angular guard and the interface are not sufficient to secure deletion. The backend is what actually verifies the JWT and the track owner.

## Mission 6 — Upload Progress

Adapt the existing upload to display its progress. Use Angular HTTP events and distinguish at least:

- no upload in progress;
- upload in progress with a percentage;
- success;
- failure.

During the upload, disable the relevant controls and prevent a second submission. Never display the password or JWT in the console or interface.

Explain why an upload with progress cannot be handled exactly like an HTTP request that emits only a final response.

## Mission 7 — Automated Tests

The frontend starter does not yet provide a real component and service test suite. The backend contains only health and schema tests. Add focused tests without replacing the existing tests.

### Required Frontend Tests

Write at least three tests from the following list:

- `AuthService.login()` uses `POST /api/auth/login` with the correct body;
- `TrackService.list()` passes `page` and `limit`;
- the interceptor adds `Authorization` when a token exists;
- the guard redirects a user without a token;
- the component displays an error after an HTTP failure;
- deletion calls `DELETE /api/tracks/:id` and reloads the list;
- the upload updates the progress state and handles the error.

The tests must verify URLs, methods, parameters, headers, and simulated results. They must not depend on a running backend or MongoDB database.

### Optional Backend Extension

Starting from `backend/test/api.test.js`, add contract or security tests for:

- a `401` response without a JWT;
- a `401` response with an invalid JWT;
- an upload without a file;
- a rejected MIME type;
- pagination with `page` and `limit`;
- forbidden access to another user's track.

This extension does not require modifying the backend routes. It verifies that the contract remains respected.

## Final Checks

Run the available frontend and backend tests, then:

```bash
npm run build
```

In the Network tab of the browser's developer tools, verify at least:

- a `DELETE` request after confirmation;
- an upload request and its progress events.

In the console, verify that no unexpected errors remain displayed and that no sensitive data is logged.

## Oral Presentation

Each member must be able to explain:

1. why deletion goes through a service;
2. how the backend protects deletion;
3. how Angular calculates the upload percentage;
4. why HTTP tests do not need MongoDB;
5. what an interceptor or guard test verifies;
6. the difference between a unit test and an integration test.

## TP3 Deliverables

- functional track deletion;
- upload progress or, failing that, a correctly managed upload state;
- at least three frontend tests;
- test report with expected and observed results;
- Network capture of a deletion and an upload;
- `npm run build` executed;
- AI report based on `RAPPORT_IA_MODELE.md`.

A feature that is not explained, or a test that does not verify any useful assertion, is not sufficient to validate the mission.
