import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import JSZip from "jszip";
import { Octokit } from "@octokit/rest";
import crypto from "node:crypto";

const app = express();
const PORT = Number(process.env.PORT || 10000);
const OWNER = process.env.GITHUB_OWNER || "amic256";
const REPO = process.env.GITHUB_REPO || "APK-MASTER-NEW";
const WORKFLOW = process.env.GITHUB_WORKFLOW || "build-apk.yml";
const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || "https://amic256.github.io";
const APP_KEY = process.env.APP_KEY || "";
const TOKEN = process.env.GITHUB_TOKEN || "";

app.disable("x-powered-by");
app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
app.use(cors({
  origin(origin, callback) {
    if (!origin || origin === FRONTEND_ORIGIN || /^http:\/\/localhost(:\d+)?$/.test(origin)) return callback(null, true);
    return callback(new Error("Origin not allowed"));
  },
  methods: ["GET", "POST", "OPTIONS"],
  allowedHeaders: ["Content-Type", "x-key"]
}));
app.use(express.json({ limit: "28mb" }));
app.use("/api", rateLimit({ windowMs: 15 * 60 * 1000, limit: 12, standardHeaders: "draft-7", legacyHeaders: false }));

const octokit = TOKEN ? new Octokit({ auth: TOKEN }) : null;
const fail = (res, status, error) => res.status(status).json({ error });
function authorized(req, res, next) {
  const given = String(req.get("x-key") || "");
  if (!APP_KEY || APP_KEY.length < 24 || !given) return fail(res, 503, "Backend is not configured. Set APP_KEY in Render.");
  const a = Buffer.from(given), b = Buffer.from(APP_KEY);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return fail(res, 401, "Invalid APP_KEY");
  if (!octokit) return fail(res, 503, "GitHub connection is not configured. Set GITHUB_TOKEN in Render.");
  next();
}
function validPackage(pkg) {
  return typeof pkg === "string" && pkg.length <= 180 && /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(pkg);
}
function validId(id) { return /^[a-f0-9]{20}$/.test(String(id || "")); }
function branchFor(id) { return "apk-build-" + id; }

app.get("/", (_req, res) => res.type("text").send("APK MASTER build API"));
app.get("/health", (_req, res) => res.json({ ok: true, githubConfigured: !!octokit, keyConfigured: APP_KEY.length >= 24 }));
app.post("/api/build", authorized, async (req, res) => {
  try {
    const { zipBase64, name, pkg, versionName, versionCode, orientation, color } = req.body || {};
    if (typeof zipBase64 !== "string" || zipBase64.length < 20 || zipBase64.length > 25 * 1024 * 1024) return fail(res, 400, "ZIP is missing or exceeds the 18 MB limit.");
    if (!validPackage(pkg)) return fail(res, 400, "Invalid Android package name.");
    if (typeof name !== "string" || !name.trim() || name.length > 60) return fail(res, 400, "App name must be 1–60 characters.");
    if (!/^\d+\.\d+(\.\d+)?$/.test(String(versionName || "1.0.0"))) return fail(res, 400, "Invalid version name.");
    const vc = Number(versionCode || 1);
    if (!Number.isInteger(vc) || vc < 1 || vc > 2100000000) return fail(res, 400, "Invalid version code.");
    const zip = await JSZip.loadAsync(zipBase64, { base64: true, checkCRC32: false });
    const entries = Object.values(zip.files).filter(f => !f.dir);
    if (!entries.length || entries.length > 1000) return fail(res, 400, "ZIP must contain 1–1000 files.");
    const index = entries.find(f => /(^|\/)index\.html$/i.test(f.name));
    if (!index) return fail(res, 400, "index.html was not found in the ZIP.");
    const id = crypto.randomBytes(10).toString("hex");
    const branch = branchFor(id);
    const { data: baseRef } = await octokit.git.getRef({ owner: OWNER, repo: REPO, ref: "heads/main" });
    const { data: baseCommit } = await octokit.git.getCommit({ owner: OWNER, repo: REPO, commit_sha: baseRef.object.sha });
    const { data: createdRef } = await octokit.git.createRef({ owner: OWNER, repo: REPO, ref: "refs/heads/" + branch, sha: baseRef.object.sha });
    const { data: blob } = await octokit.git.createBlob({ owner: OWNER, repo: REPO, content: zipBase64, encoding: "base64" });
    const { data: tree } = await octokit.git.createTree({
      owner: OWNER, repo: REPO, base_tree: baseCommit.tree.sha,
      tree: [{ path: "build-input.zip", mode: "100644", type: "blob", sha: blob.sha }]
    });
    const { data: commit } = await octokit.git.createCommit({
      owner: OWNER, repo: REPO, message: "Queue APK build " + id, tree: tree.sha, parents: [baseRef.object.sha]
    });
    await octokit.git.updateRef({ owner: OWNER, repo: REPO, ref: "heads/" + branch, sha: commit.sha, force: false });
    await octokit.actions.createWorkflowDispatch({
      owner: OWNER, repo: REPO, workflow_id: WORKFLOW, ref: branch,
      inputs: {
        build_id: id,
        app_name: name.trim(),
        package_name: pkg,
        version_name: String(versionName || "1.0.0"),
        version_code: String(vc),
        orientation: ["portrait", "landscape", "unspecified"].includes(orientation) ? orientation : "unspecified",
        color: /^#[0-9a-fA-F]{6}$/.test(color || "") ? color : "#1d2a4a"
      }
    });
    res.json({ id });
  } catch (e) {
    console.error("build error", e);
    fail(res, 500, e?.response?.data?.message || e.message || "Build could not be queued.");
  }
});

async function findRun(id) {
  const { data } = await octokit.actions.listWorkflowRuns({
    owner: OWNER, repo: REPO, workflow_id: WORKFLOW, branch: branchFor(id), event: "workflow_dispatch", per_page: 10
  });
  return data.workflow_runs.find(r => r.head_branch === branchFor(id)) || null;
}
app.get("/api/status/:id", authorized, async (req, res) => {
  try {
    const id = req.params.id;
    if (!validId(id)) return fail(res, 400, "Invalid build ID.");
    const run = await findRun(id);
    if (!run) return res.json({ status: "queued" });
    res.json({ id, status: run.status, conclusion: run.conclusion, url: run.html_url });
  } catch (e) {
    console.error("status error", e);
    fail(res, 500, e?.response?.data?.message || e.message || "Could not read build status.");
  }
});
app.get("/api/download/:id", authorized, async (req, res) => {
  try {
    const id = req.params.id;
    if (!validId(id)) return fail(res, 400, "Invalid build ID.");
    const run = await findRun(id);
    if (!run || run.status !== "completed" || run.conclusion !== "success") return fail(res, 409, "APK is not ready yet.");
    const { data } = await octokit.actions.listWorkflowRunArtifacts({ owner: OWNER, repo: REPO, run_id: run.id, per_page: 20 });
    const artifact = data.artifacts.find(a => a.name === "apk-output" && !a.expired);
    if (!artifact) return fail(res, 404, "APK artifact was not found or has expired.");
    const url = `https://api.github.com/repos/${OWNER}/${REPO}/actions/artifacts/${artifact.id}/zip`;
    const download = await fetch(url, { headers: { Authorization: "Bearer " + TOKEN, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" }, redirect: "follow" });
    if (!download.ok) return fail(res, 502, "Could not download the build artifact from GitHub.");
    const artifactZip = await JSZip.loadAsync(await download.arrayBuffer());
    const apkPath = Object.keys(artifactZip.files).find(p => !artifactZip.files[p].dir && p.toLowerCase().endsWith(".apk"));
    if (!apkPath) return fail(res, 404, "The build artifact does not contain an APK.");
    const apk = await artifactZip.file(apkPath).async("uint8array");
    const output = new JSZip();
    output.file("app.apk", apk);
    const body = await output.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
    res.set({ "Content-Type": "application/zip", "Content-Disposition": 'attachment; filename="apk-master-output.zip"', "Content-Length": String(body.length) });
    res.send(body);
  } catch (e) {
    console.error("download error", e);
    fail(res, 500, e?.response?.data?.message || e.message || "Could not prepare APK download.");
  }
});
app.use((err, _req, res, _next) => {
  console.error("request error", err);
  if (!res.headersSent) res.status(403).json({ error: err.message || "Request rejected." });
});
app.listen(PORT, "0.0.0.0", () => console.log("APK MASTER API listening on " + PORT));
