const API = "https://api.github.com";
const OWNER = "amic256";
const REPO = "APK-MASTER-NEW";
const WORKFLOW = "build-apk.yml";
const MAIN = "main";

function cors(env) {
  return {
    "Access-Control-Allow-Origin": env.FRONTEND_ORIGIN || "https://amic256.github.io",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, x-key, x-app-name, x-package-name, x-version-name, x-version-code, x-orientation, x-app-color",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}
function reply(data, status, env, extra={}) {
  return new Response(typeof data === "string" ? data : JSON.stringify(data), {
    status, headers: { ...cors(env), "Content-Type": typeof data === "string" ? "text/plain; charset=utf-8" : "application/json; charset=utf-8", ...extra }
  });
}
function fail(message, status, env) { return reply({error:message},status,env); }
function safeEqual(a,b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff=0; for(let i=0;i<a.length;i++) diff |= a.charCodeAt(i)^b.charCodeAt(i);
  return diff===0;
}
async function gh(env, path, method="GET", body) {
  const res = await fetch(API + path, {
    method,
    headers: {
      "Authorization": "Bearer " + env.GITHUB_TOKEN,
      "Accept": "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
      "User-Agent": "APK-MASTER-Cloudflare-Worker"
    },
    body
  });
  const text = await res.text();
  let data={}; try { data= text ? JSON.parse(text) : {}; } catch { data={message:text}; }
  if (!res.ok) throw new Error(data.message || ("GitHub API error " + res.status));
  return data;
}
function validPackage(pkg) {
  return typeof pkg==="string" && pkg.length<=180 && /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(pkg);
}
function validId(id) { return /^[a-f0-9]{20}$/.test(String(id||"")); }
function branchFor(id) { return "apk-build-" + id; }

async function createBlobFromStream(env, request) {
  const prefix = new TextEncoder().encode('{"content":"');
  const suffix = new TextEncoder().encode('","encoding":"base64"}');
  const source = request.body;
  if (!source) throw new Error("ZIP body is empty.");
  const reader = source.getReader();
  const stream = new ReadableStream({
    async pull(controller) {
      try {
        if (this.phase === undefined) { this.phase=1; controller.enqueue(prefix); return; }
        if (this.phase === 1) {
          const part=await reader.read();
          if (!part.done) { controller.enqueue(part.value); return; }
          this.phase=2;
        }
        if (this.phase === 2) { this.phase=3; controller.enqueue(suffix); return; }
        controller.close();
      } catch(e) { controller.error(e); }
    },
    async cancel(reason) { try { await reader.cancel(reason); } catch {} }
  });
  const data = await gh(env, "/repos/"+OWNER+"/"+REPO+"/git/blobs", "POST", stream);
  return data.sha;
}

async function build(request, env) {
  if (!safeEqual(request.headers.get("x-key") || "", env.APP_KEY || "") || (env.APP_KEY||"").length < 24)
    return fail("کلید اتصال نامعتبر است یا در Worker تنظیم نشده است.",401,env);
  if (!env.GITHUB_TOKEN) return fail("GITHUB_TOKEN در تنظیمات Worker ثبت نشده است.",503,env);
  const length=Number(request.headers.get("content-length")||0);
  if (length && length > 25*1024*1024) return fail("حجم فایل بیش از حد مجاز است (حداکثر ۱۸ مگابایت ZIP).",413,env);
  const name=request.headers.get("x-app-name")||"";
  const pkg=request.headers.get("x-package-name")||"";
  const versionName=request.headers.get("x-version-name")||"1.0.0";
  const versionCode=Number(request.headers.get("x-version-code")||1);
  const orientation=request.headers.get("x-orientation")||"unspecified";
  const color=request.headers.get("x-app-color")||"#1d2a4a";
  if (!name.trim() || name.length>60) return fail("نام برنامه باید بین ۱ تا ۶۰ نویسه باشد.",400,env);
  if (!validPackage(pkg)) return fail("نام Package معتبر نیست.",400,env);
  if (!/^\d+\.\d+(\.\d+)?$/.test(versionName)) return fail("نسخه معتبر نیست.",400,env);
  if (!Number.isInteger(versionCode)||versionCode<1||versionCode>2100000000) return fail("Version Code معتبر نیست.",400,env);
  if (!["portrait","landscape","unspecified"].includes(orientation)) return fail("جهت صفحه معتبر نیست.",400,env);
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) return fail("رنگ معتبر نیست.",400,env);
  const id=Array.from(crypto.getRandomValues(new Uint8Array(10))).map(x=>x.toString(16).padStart(2,"0")).join("");
  const branch=branchFor(id);
  try {
    const baseRef=await gh(env,"/repos/"+OWNER+"/"+REPO+"/git/ref/heads/"+MAIN);
    const baseCommit=await gh(env,"/repos/"+OWNER+"/"+REPO+"/git/commits/"+baseRef.object.sha);
    await gh(env,"/repos/"+OWNER+"/"+REPO+"/git/refs","POST",JSON.stringify({ref:"refs/heads/"+branch,sha:baseRef.object.sha}));
    const blobSha=await createBlobFromStream(env,request);
    const tree=await gh(env,"/repos/"+OWNER+"/"+REPO+"/git/trees","POST",JSON.stringify({
      base_tree:baseCommit.tree.sha,
      tree:[{path:"build-input.zip",mode:"100644",type:"blob",sha:blobSha}]
    }));
    const commit=await gh(env,"/repos/"+OWNER+"/"+REPO+"/git/commits","POST",JSON.stringify({
      message:"Queue APK build "+id,tree:tree.sha,parents:[baseRef.object.sha]
    }));
    await gh(env,"/repos/"+OWNER+"/"+REPO+"/git/refs/heads/"+branch,"PATCH",JSON.stringify({sha:commit.sha,force:false}));
    await gh(env,"/repos/"+OWNER+"/"+REPO+"/actions/workflows/"+WORKFLOW+"/dispatches","POST",JSON.stringify({
      ref:branch,
      inputs:{
        build_id:id,app_name:name.trim(),package_name:pkg,version_name:versionName,
        version_code:String(versionCode),orientation,color
      }
    }));
    return reply({id},200,env);
  } catch(e) {
    return fail("ساخت درخواست ناموفق بود: "+e.message,502,env);
  }
}

async function findRun(env,id) {
  const data=await gh(env,"/repos/"+OWNER+"/"+REPO+"/actions/workflows/"+WORKFLOW+"/runs?branch="+branchFor(id)+"&event=workflow_dispatch&per_page=10");
  return (data.workflow_runs||[]).find(r=>r.head_branch===branchFor(id))||null;
}
async function status(id,env) {
  if (!validId(id)) return fail("شناسه ساخت نامعتبر است.",400,env);
  if (!safeEqual(env.APP_KEY||"",env.APP_KEY||"") || (env.APP_KEY||"").length<24) return fail("APP_KEY تنظیم نشده است.",503,env);
  try {
    const run=await findRun(env,id);
    if (!run) return reply({status:"queued"},200,env);
    return reply({id,status:run.status,conclusion:run.conclusion,url:run.html_url},200,env);
  } catch(e) { return fail("خواندن وضعیت ساخت ناموفق بود: "+e.message,502,env); }
}
async function download(id,env,request) {
  if (!validId(id)) return fail("شناسه ساخت نامعتبر است.",400,env);
  if (!safeEqual(request.headers.get("x-key")||"",env.APP_KEY||"") || (env.APP_KEY||"").length<24)
    return fail("کلید اتصال نامعتبر است.",401,env);
  try {
    const run=await findRun(env,id);
    if (!run || run.status!=="completed" || run.conclusion!=="success") return fail("APK هنوز آماده نیست.",409,env);
    const arts=await gh(env,"/repos/"+OWNER+"/"+REPO+"/actions/runs/"+run.id+"/artifacts?per_page=20");
    const artifact=(arts.artifacts||[]).find(a=>a.name==="apk-output"&&!a.expired);
    if (!artifact) return fail("فایل خروجی APK پیدا نشد یا منقضی شده است.",404,env);
    const res=await fetch(API+"/repos/"+OWNER+"/"+REPO+"/actions/artifacts/"+artifact.id+"/zip",{
      headers:{"Authorization":"Bearer "+env.GITHUB_TOKEN,"Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"}
    });
    if (!res.ok) return fail("دریافت فایل خروجی از GitHub ناموفق بود.",502,env);
    return new Response(res.body,{status:200,headers:{
      ...cors(env),"Content-Type":"application/zip","Content-Disposition":'attachment; filename="apk-master-output.zip"'
    }});
  } catch(e) { return fail("دانلود APK ناموفق بود: "+e.message,502,env); }
}

export default {
  async fetch(request,env) {
    const url=new URL(request.url);
    const origin=request.headers.get("Origin");
    const allowed=env.FRONTEND_ORIGIN||"https://amic256.github.io";
    if (origin && origin!==allowed) return new Response("Origin not allowed",{status:403});
    if (request.method==="OPTIONS") return new Response(null,{status:204,headers:cors(env)});
    if (url.pathname==="/health" && request.method==="GET")
      return reply({ok:true,githubConfigured:!!env.GITHUB_TOKEN,keyConfigured:(env.APP_KEY||"").length>=24},200,env);
    if (url.pathname==="/api/build" && request.method==="POST") return build(request,env);
    const m=url.pathname.match(/^\/api\/status\/([a-f0-9]{20})$/);
    if (m && request.method==="GET") {
      if (!safeEqual(request.headers.get("x-key")||"",env.APP_KEY||"") || (env.APP_KEY||"").length<24) return fail("کلید اتصال نامعتبر است.",401,env);
      return status(m[1],env);
    }
    const d=url.pathname.match(/^\/api\/download\/([a-f0-9]{20})$/);
    if (d && request.method==="GET") return download(d[1],env,request);
    return fail("مسیر API پیدا نشد.",404,env);
  }
};
