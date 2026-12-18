import { describe, it, expect, afterAll, afterEach, beforeEach, vi } from "vitest";
import crypto from "crypto";
import request from "supertest";
import { app } from "../src/server";
import { prisma } from "../src/prisma";
import { uniqueEmail } from "./helpers";
import { resetApkMirrorCache } from "../src/services/apkMirror.service";

const password = "correct-horse-battery-staple";

async function admin() {
  const email = uniqueEmail("apk");
  await request(app).post("/auth/register").send({ email, password, fullName: "Apk Admin" });
  await prisma.user.update({ where: { email }, data: { role: "ADMIN" } });
  const login = await request(app).post("/auth/login").send({ email, password });
  return { Authorization: `Bearer ${login.body.token}` };
}

// a stand-in for an .apk: a zip header followed by the manifest name (what the server checks)
function fakeApk(size = 4096) {
  const buf = Buffer.alloc(size, 7);
  buf.writeUInt32LE(0x04034b50, 0);
  buf.write("AndroidManifest.xml", 100, "latin1");
  return buf;
}

// what GitHub answers about the release (nothing is asked over the internet in the tests)
const github = vi.fn<(url: string) => Promise<Response>>();
beforeEach(() => {
  resetApkMirrorCache();
  github.mockReset().mockResolvedValue(new Response("{}", { status: 404 }));
  vi.stubGlobal("fetch", github);
});
afterEach(() => { vi.unstubAllGlobals(); });

afterAll(async () => {
  await prisma.appRelease.deleteMany({});
  await prisma.platformSetting.deleteMany({ where: { key: "appDownloadVisible" } });
  await prisma.$disconnect();
});

describe("the Android app as a file on the website", () => {
  it("is offered to nobody until the admin uploads a file and switches the link on", async () => {
    const auth = await admin();
    expect((await request(app).get("/app-download")).body.available).toBe(false);
    expect((await request(app).get("/download/dalilacom.apk")).status).toBe(404);

    await request(app).put("/admin/app-download/file?version=0.1.3").set("Content-Type", "application/octet-stream").send(fakeApk()).expect(401); // not an admin
    const notApk = await request(app).put("/admin/app-download/file?version=0.1.3").set(auth).set("Content-Type", "application/octet-stream").send(Buffer.from("just text, not an app"));
    expect(notApk.status).toBe(400);
    const noVersion = await request(app).put("/admin/app-download/file?version=").set(auth).set("Content-Type", "application/octet-stream").send(fakeApk());
    expect(noVersion.status).toBe(400);
    // the link cannot be switched on before there is a file
    expect((await request(app).put("/admin/app-download/visible").set(auth).send({ visible: true })).status).toBe(400);

    const apk = fakeApk();
    const up = await request(app).put("/admin/app-download/file?version=0.1.3").set(auth).set("Content-Type", "application/octet-stream").send(apk);
    expect(up.status).toBe(200);
    expect(up.body).toMatchObject({ hasFile: true, version: "0.1.3", sizeBytes: apk.length });

    // uploaded but still switched off: not offered, not downloadable
    expect((await request(app).get("/app-download")).body.available).toBe(false);
    expect((await request(app).get("/download/dalilacom.apk")).status).toBe(404);

    expect((await request(app).put("/admin/app-download/visible").set(auth).send({ visible: true })).status).toBe(200);
    const info = (await request(app).get("/app-download")).body;
    expect(info).toMatchObject({ available: true, version: "0.1.3" });

    const file = await request(app).get("/download/dalilacom.apk").buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => cb(null, Buffer.concat(chunks)));
    });
    expect(file.status).toBe(200);
    expect(file.headers["content-type"]).toContain("application/vnd.android.package-archive");
    expect(file.headers["content-disposition"]).toContain("Dalilacom.apk");
    expect(crypto.createHash("sha256").update(file.body as Buffer).digest("hex")).toBe(info.sha256);

    // switched off again: gone from both
    await request(app).put("/admin/app-download/visible").set(auth).send({ visible: false }).expect(200);
    expect((await request(app).get("/download/dalilacom.apk")).status).toBe(404);
  });

  it("sends people to the GitHub copy only when it is exactly the same file", async () => {
    const auth = await admin();
    const apk = fakeApk(5000);
    const sha = crypto.createHash("sha256").update(apk).digest("hex");
    await request(app).put("/admin/app-download/file?version=0.2.0").set(auth).set("Content-Type", "application/octet-stream").send(apk).expect(200);
    const url = "https://github.com/anasabdul10001-art/dalilacom/releases/download/app-v0.2.0/Dalilacom.apk";
    const release = (digest: string, link = url) => async () => new Response(JSON.stringify({ assets: [{ state: "uploaded", digest, browser_download_url: link }] }), { status: 200 });
    const get = () => request(app).get("/download/dalilacom.apk").redirects(0);

    // the link is switched off: nothing, and GitHub is not even asked
    github.mockImplementation(release(`sha256:${sha}`));
    await request(app).put("/admin/app-download/visible").set(auth).send({ visible: false }).expect(200);
    expect((await get()).status).toBe(404);
    expect(github).not.toHaveBeenCalled();
    await request(app).put("/admin/app-download/visible").set(auth).send({ visible: true }).expect(200);

    const sent = await get();
    expect(sent.status).toBe(302);
    expect(sent.headers.location).toBe(url);
    expect(github.mock.calls[0][0]).toContain("/releases/tags/app-v0.2.0");
    await get();
    expect(github).toHaveBeenCalledTimes(1); // remembered
    // the other link always gives the website's own copy
    expect((await request(app).get("/download/dalilacom.apk?direct=1").redirects(0)).status).toBe(200);

    // another file, a strange address, or GitHub not answering: the website's own copy
    for (const answer of [release(`sha256:${"0".repeat(64)}`), release(`sha256:${sha}`, "https://example.com/x.apk"), async () => { throw new Error("offline"); }]) {
      resetApkMirrorCache();
      github.mockImplementation(answer);
      expect((await get()).status).toBe(200);
    }
  });

  it("keeps only the newest few uploads", async () => {
    const auth = await admin();
    for (const v of ["1.0.0", "1.0.1", "1.0.2", "1.0.3"]) {
      await request(app).put(`/admin/app-download/file?version=${v}`).set(auth).set("Content-Type", "application/octet-stream").send(fakeApk(2048 + v.length)).expect(200);
    }
    expect(await prisma.appRelease.count()).toBe(3);
    expect((await request(app).get("/admin/app-download").set(auth)).body.version).toBe("1.0.3");
  });
});
