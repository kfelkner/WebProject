import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import mongoose from "mongoose";
import os from "node:os";
import path from "node:path";
import { createApp } from "../src/app.js";
import { User } from "../src/models/User.js";
import { Track } from "../src/models/Track.js";

let server, base;

test.before(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => server.close());

test("health sans dépendre de MongoDB", async () => {
  const r = await fetch(base + "/api/health");
  assert.equal(r.status, 200);
  assert.equal((await r.json()).status, "ok");
});

test("refuse l'accès aux pistes sans JWT", async () => {
  const r = await fetch(base + "/api/tracks");
  assert.equal(r.status, 401);
});

test("refuse un JWT invalide", async () => {
  const r = await fetch(base + "/api/tracks", {
    headers: { Authorization: "Bearer invalid-token" },
  });
  assert.equal(r.status, 401);
});

test("refuse un upload sans JWT avant le traitement du fichier", async () => {
  const r = await fetch(base + "/api/tracks", { method: "POST" });
  assert.equal(r.status, 401);
});

test("désactive les inscriptions en production", async () => {
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";

  try {
    const r = await fetch(base + "/api/auth/register", { method: "POST" });
    assert.equal(r.status, 403);
    assert.deepEqual(await r.json(), {
      message: "Les inscriptions sont désactivées en production",
    });
  } finally {
    if (previousNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = previousNodeEnv;
    }
  }
});

test("sert le frontend et ses routes côté client en production", async () => {
  const previousNodeEnv = process.env.NODE_ENV;
  const frontendDistDir = fs.mkdtempSync(
    path.join(os.tmpdir(), "gpc-frontend-test-"),
  );
  fs.writeFileSync(path.join(frontendDistDir, "index.html"), "<main>app</main>");
  fs.writeFileSync(path.join(frontendDistDir, "asset.js"), "window.app = true;");
  process.env.NODE_ENV = "production";

  const productionServer = createApp({ frontendDistDir }).listen(0);
  await new Promise((resolve) => productionServer.once("listening", resolve));
  const productionBase = `http://127.0.0.1:${productionServer.address().port}`;

  try {
    const home = await fetch(productionBase + "/", {
      headers: { Accept: "text/html" },
    });
    assert.equal(home.status, 200);
    assert.match(await home.text(), /<main>app<\/main>/);

    const clientRoute = await fetch(productionBase + "/testasem", {
      headers: { Accept: "text/html" },
    });
    assert.equal(clientRoute.status, 200);
    assert.match(await clientRoute.text(), /<main>app<\/main>/);

    const asset = await fetch(productionBase + "/asset.js");
    assert.equal(asset.status, 200);
    assert.equal(await asset.text(), "window.app = true;");

    const unknownApiRoute = await fetch(productionBase + "/api/not-found", {
      headers: { Accept: "text/html" },
    });
    assert.equal(unknownApiRoute.status, 404);
    assert.doesNotMatch(await unknownApiRoute.text(), /<main>app<\/main>/);
  } finally {
    await new Promise((resolve, reject) => {
      productionServer.close((error) => (error ? reject(error) : resolve()));
    });
    fs.rmSync(frontendDistDir, { recursive: true, force: true });
    if (previousNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = previousNodeEnv;
    }
  }
});

test("schémas Mongoose et relation", () => {
  const u = new User({
    name: "Test",
    email: "TEST@example.com",
    password: "12345678",
  });

  assert.equal(u.email, "test@example.com");
  assert.equal(u.isDemo, false);
  assert.equal(u.toPublic().isDemo, false);
  const t = new Track({
    ownerId: new mongoose.Types.ObjectId(),
    title: "Blues",
    originalName: "b.mp3",
    storedName: "x.mp3",
    mimeType: "audio/mpeg",
    size: 42,
  });
  
  assert.equal(t.title, "Blues");
  assert.equal(Track.schema.path("ownerId").options.ref, "User");
});
