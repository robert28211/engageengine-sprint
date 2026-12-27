// Intake: Gmail connection and polling, uploads, the intake chat and assistant, and turning items into work.
// Split out of worker.js unchanged on 2026-12-27; test/behavior.test.mjs guards the behavior.
import { __name, genId, json, redirect } from "./lib.js";

export async function callClaude(env, messages, model = "claude-sonnet-5", system = null) {
  if (!env.ANTHROPIC_API_KEY)
    throw new Error("ANTHROPIC_API_KEY not set");
  const body = { model, max_tokens: 2048, messages, thinking: { type: "disabled" } };
  if (system)
    body.system = system;
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01"
    },
    body: JSON.stringify(body)
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Claude API error ${res.status}: ${err.slice(0, 200)}`);
  }
  const data = await res.json();
  const textBlock = (data.content || []).find((b) => b.type === "text");
  return textBlock?.text || "";
}
__name(callClaude, "callClaude");
export function validateExtraction(parsed) {
  if (!parsed || !Array.isArray(parsed.jobs))
    return false;
  return parsed.jobs.every((j) => typeof j.name === "string" && Array.isArray(j.tasks));
}
__name(validateExtraction, "validateExtraction");
export function matchClient(extractedName, clients) {
  const normalize = /* @__PURE__ */ __name((s) => s.toLowerCase().replace(/[^a-z0-9\s]/g, "").replace(/\b(llc|inc|co|corp|ltd|group|solutions|services)\b/g, "").trim(), "normalize");
  const t = normalize(extractedName || "");
  if (!t)
    return null;
  return clients.find((c) => {
    const cn = normalize(c.name);
    return cn.includes(t) || t.includes(cn);
  }) || null;
}
__name(matchClient, "matchClient");
export async function getValidGmailToken(env) {
  const row = await env.DB.prepare(
    "SELECT * FROM sprint_gmail_tokens WHERE id=?"
  ).bind("main").first();
  if (!row)
    return null;
  const expiry = new Date(row.token_expiry);
  const fiveMinFromNow = new Date(Date.now() + 5 * 60 * 1e3);
  if (expiry <= fiveMinFromNow) {
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        refresh_token: row.refresh_token,
        grant_type: "refresh_token"
      })
    });
    if (!res.ok)
      return null;
    const data = await res.json();
    const newExpiry = new Date(Date.now() + data.expires_in * 1e3).toISOString();
    await env.DB.prepare(
      "UPDATE sprint_gmail_tokens SET access_token=?, token_expiry=? WHERE id=?"
    ).bind(data.access_token, newExpiry, "main").run();
    return data.access_token;
  }
  return row.access_token;
}
__name(getValidGmailToken, "getValidGmailToken");
export async function handleGmailAuth(request, env) {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_REDIRECT_URI) {
    return json({ error: "GOOGLE_CLIENT_ID or GOOGLE_REDIRECT_URI not configured" }, 500);
  }
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: env.GOOGLE_REDIRECT_URI,
    response_type: "code",
    scope: "https://www.googleapis.com/auth/gmail.readonly",
    access_type: "offline",
    // select_account forces Google's account chooser (otherwise it silently
    // reuses whichever account is active — kept landing on robertlbutt@);
    // login_hint pre-selects the right one.
    prompt: "select_account consent",
    login_hint: "robertlbutt3@gmail.com"
  });
  return redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
}
__name(handleGmailAuth, "handleGmailAuth");
export async function handleGmailCallback(request, env) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const error = url.searchParams.get("error");
  if (error || !code)
    return redirect("/?gmail_error=access_denied");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: env.GOOGLE_REDIRECT_URI,
      grant_type: "authorization_code"
    })
  });
  if (!res.ok)
    return redirect("/?gmail_error=token_exchange_failed");
  const data = await res.json();
  const expiry = new Date(Date.now() + data.expires_in * 1e3).toISOString();
  await env.DB.prepare(`
    INSERT INTO sprint_gmail_tokens (id, access_token, refresh_token, token_expiry, last_checked)
    VALUES ('main', ?, ?, ?, NULL)
    ON CONFLICT(id) DO UPDATE SET
      access_token=excluded.access_token,
      refresh_token=excluded.refresh_token,
      token_expiry=excluded.token_expiry
  `).bind(data.access_token, data.refresh_token, expiry).run();
  return redirect("/?gmail_connected=1");
}
__name(handleGmailCallback, "handleGmailCallback");
export async function handleGmailStatus(request, env) {
  try {
    const row = await env.DB.prepare(
      "SELECT last_checked, cron_last_run, cron_last_error FROM sprint_gmail_tokens WHERE id=?"
    ).bind("main").first();
    return json({
      connected: !!row,
      last_checked: row?.last_checked || null,
      cron_last_run: row?.cron_last_run || null,
      cron_last_error: row?.cron_last_error || null
    });
  } catch {
    return json({ connected: false, last_checked: null, cron_last_run: null, cron_last_error: null });
  }
}
__name(handleGmailStatus, "handleGmailStatus");
export async function handleGmailPollNow(request, env) {
  try {
    const result = await runGmailPoll(env, true);
    if (result.error)
      return json({ ok: false, error: result.error, debug: result.debug });
    return json({ ok: true, processed: result.processed || 0, debug: result.debug });
  } catch (err) {
    return json({ ok: false, error: err.message }, 500);
  }
}
__name(handleGmailPollNow, "handleGmailPollNow");
export var GMAIL_BATCH_LIMIT = 20;
export async function runGmailPoll(env, debug = false) {
  const dbg = [];
  const token = await getValidGmailToken(env);
  if (!token)
    return { processed: 0, error: "Gmail not connected or token refresh failed" };
  const row = await env.DB.prepare(
    "SELECT last_checked FROM sprint_gmail_tokens WHERE id=?"
  ).bind("main").first();
  const since = row?.last_checked;
  dbg.push(`last_checked: ${since || "none"}`);
  let q = "-in:spam -in:trash -in:drafts";
  if (since) {
    q += ` after:${Math.floor(new Date(since).getTime() / 1e3)}`;
  } else {
    q += ` after:${Math.floor((Date.now() - 864e5) / 1e3)}`;
  }
  dbg.push(`query: ${q}`);
  const listRes = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${GMAIL_BATCH_LIMIT}&q=${encodeURIComponent(q)}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!listRes.ok) {
    const errBody = await listRes.text();
    return { processed: 0, error: `Gmail list error: ${listRes.status}`, debug: dbg.concat([`list response: ${errBody.slice(0, 200)}`]) };
  }
  const listData = await listRes.json();
  const messages = listData.messages || [];
  dbg.push(`messages found: ${messages.length}`);
  const clientsRes = await env.DB.prepare(
    "SELECT id, name FROM sprint_clients WHERE archived=0"
  ).all();
  const clients = clientsRes.results;
  let processed = 0;
  for (const msg of messages) {
    const msgRes = await fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${msg.id}?format=full`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!msgRes.ok) {
      dbg.push(`msg fetch failed: ${msgRes.status}`);
      continue;
    }
    const msgData = await msgRes.json();
    const headers = msgData.payload?.headers || [];
    const subject = headers.find((h) => h.name === "Subject")?.value || "(no subject)";
    const fromHeader = headers.find((h) => h.name === "From")?.value || "";
    dbg.push(`msg: "${subject}" from: ${fromHeader.slice(0, 40)}`);
    let body = "";
    const extractBody = /* @__PURE__ */ __name((part) => {
      if (part.mimeType === "text/plain" && part.body?.data) {
        try {
          body += atob(part.body.data.replace(/-/g, "+").replace(/_/g, "/"));
        } catch {
        }
      }
      if (part.parts)
        part.parts.forEach(extractBody);
    }, "extractBody");
    extractBody(msgData.payload || {});
    if (!body.trim()) {
      dbg.push(`  \u2192 skipped: no text body`);
      continue;
    }
    const rawText = `Subject: ${subject}
From: ${fromHeader}

${body.slice(0, 3e3)}`;
    let isWorkRequest = false;
    try {
      const classText = await callClaude(env, [{
        role: "user",
        content: `Is this email a client work request, project inquiry, or action item that needs project tracking? Reply with only "yes" or "no".

${rawText}`
      }], "claude-haiku-4-5-20251001");
      isWorkRequest = classText.trim().toLowerCase().startsWith("yes");
      dbg.push(`  \u2192 classified: ${isWorkRequest ? "YES" : "no"}`);
    } catch (e) {
      dbg.push(`  \u2192 classify error: ${e.message}`);
      continue;
    }
    if (!isWorkRequest)
      continue;
    let extracted = null;
    try {
      const extractText = await callClaude(env, [{
        role: "user",
        content: `Extract the client work request from this email. Return ONLY valid JSON: {"client_name": "string", "jobs": [{"name": "string", "tasks": [{"name": "string"}]}]}. If you cannot extract structured data, return {"client_name": "", "jobs": []}.

${rawText}`
      }], "claude-sonnet-5");
      const jsonMatch = extractText.match(/\{[\s\S]*\}/);
      if (jsonMatch)
        extracted = JSON.parse(jsonMatch[0]);
    } catch {
      extracted = null;
    }
    if (!extracted || !validateExtraction(extracted)) {
      extracted = { client_name: "", jobs: [] };
    }
    const matched = matchClient(extracted.client_name || "", clients);
    const id = genId("intake");
    await env.DB.prepare(`
      INSERT INTO sprint_intake (id, source, subject, raw_text, extracted_json, suggested_client_id, suggested_client_name, status)
      VALUES (?, 'email', ?, ?, ?, ?, ?, 'pending')
    `).bind(
      id,
      subject,
      rawText,
      JSON.stringify(extracted),
      matched?.id || null,
      extracted.client_name || fromHeader
    ).run();
    processed++;
  }
  const now = (/* @__PURE__ */ new Date()).toISOString();
  await env.DB.prepare(
    "UPDATE sprint_gmail_tokens SET last_checked=?, cron_last_run=?, cron_last_error=NULL WHERE id=?"
  ).bind(now, now, "main").run();
  return { processed, debug: dbg };
}
__name(runGmailPoll, "runGmailPoll");
export async function handleIntakeList(request, env) {
  try {
    const items = await env.DB.prepare(
      `SELECT * FROM sprint_intake WHERE status='pending' ORDER BY created_at DESC`
    ).all();
    return json(items.results);
  } catch {
    return json([]);
  }
}
__name(handleIntakeList, "handleIntakeList");
export async function extractDocxText(bytes) {
  const view = new DataView(bytes);
  let offset = 0;
  while (offset < bytes.byteLength - 30) {
    if (view.getUint32(offset, true) !== 67324752)
      break;
    const compression = view.getUint16(offset + 8, true);
    const compressedSize = view.getUint32(offset + 18, true);
    const filenameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const filename = new TextDecoder().decode(new Uint8Array(bytes, offset + 30, filenameLen));
    const dataOffset = offset + 30 + filenameLen + extraLen;
    if (filename === "word/document.xml") {
      let data = new Uint8Array(bytes, dataOffset, compressedSize);
      if (compression === 8) {
        const ds = new DecompressionStream("deflate-raw");
        const writer = ds.writable.getWriter();
        const reader = ds.readable.getReader();
        writer.write(data);
        writer.close();
        const chunks = [];
        while (true) {
          const { done, value } = await reader.read();
          if (done)
            break;
          chunks.push(value);
        }
        const out = new Uint8Array(chunks.reduce((a, b) => a + b.length, 0));
        let pos = 0;
        for (const chunk of chunks) {
          out.set(chunk, pos);
          pos += chunk.length;
        }
        data = out;
      }
      const xml = new TextDecoder().decode(data);
      return xml.replace(/<w:t[^>]*>/g, "").replace(/<\/w:t>/g, " ").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim().slice(0, 1e4);
    }
    offset = dataOffset + compressedSize;
  }
  return "";
}
__name(extractDocxText, "extractDocxText");
export async function handleIntakeUpload(request, env) {
  let fileBytes, filename, mimeType;
  try {
    const formData = await request.formData();
    const file = formData.get("file");
    if (!file)
      return json({ error: "No file provided" }, 400);
    filename = file.name || "document";
    mimeType = file.type || "application/octet-stream";
    fileBytes = await file.arrayBuffer();
  } catch {
    return json({ error: "Invalid file upload" }, 400);
  }
  if (fileBytes.byteLength > 10 * 1024 * 1024) {
    return json({ error: "File too large (max 10MB)" }, 413);
  }
  const ext = filename.toLowerCase().split(".").pop();
  const supported = ["pdf", "txt", "doc", "docx"];
  if (!supported.includes(ext)) {
    return json({ error: "Unsupported file type. Please upload a PDF, DOCX, DOC, or TXT file." }, 400);
  }
  let extractText;
  const isPdf = ext === "pdf" || mimeType === "application/pdf";
  const isDocx = ext === "docx" || ext === "doc";
  if (isPdf) {
    const b64 = btoa(String.fromCharCode(...new Uint8Array(fileBytes)));
    try {
      extractText = await callClaude(env, [{
        role: "user",
        content: [
          { type: "document", source: { type: "base64", media_type: "application/pdf", data: b64 } },
          { type: "text", text: 'Extract all jobs, phases, milestones, and tasks from this proposal or document. Return ONLY valid JSON: {"client_name": "string", "jobs": [{"name": "string", "tasks": [{"name": "string", "notes": "string"}]}]}. Be thorough \u2014 capture every deliverable, phase, and task mentioned.' }
        ]
      }], "claude-sonnet-5");
    } catch (err) {
      return json({ error: `Extraction failed: ${err.message}` }, 500);
    }
  } else if (isDocx) {
    let rawText = "";
    try {
      rawText = await extractDocxText(fileBytes);
    } catch {
    }
    if (!rawText)
      return json({ error: "Could not read DOCX file. Try saving as PDF or TXT." }, 422);
    try {
      extractText = await callClaude(env, [{
        role: "user",
        content: `Extract all jobs, phases, milestones, and tasks from this proposal or document. Return ONLY valid JSON: {"client_name": "string", "jobs": [{"name": "string", "tasks": [{"name": "string", "notes": "string"}]}]}.

${rawText}`
      }], "claude-sonnet-5");
    } catch (err) {
      return json({ error: `Extraction failed: ${err.message}` }, 500);
    }
  } else {
    const decoder = new TextDecoder("utf-8", { fatal: false });
    const rawText = decoder.decode(fileBytes).slice(0, 1e4);
    try {
      extractText = await callClaude(env, [{
        role: "user",
        content: `Extract all jobs, phases, milestones, and tasks from this proposal or document. Return ONLY valid JSON: {"client_name": "string", "jobs": [{"name": "string", "tasks": [{"name": "string", "notes": "string"}]}]}.

${rawText}`
      }], "claude-sonnet-5");
    } catch (err) {
      return json({ error: `Extraction failed: ${err.message}` }, 500);
    }
  }
  let extracted = null;
  try {
    const jsonMatch = extractText.match(/\{[\s\S]*\}/);
    if (jsonMatch)
      extracted = JSON.parse(jsonMatch[0]);
  } catch {
    extracted = null;
  }
  if (!extracted || !validateExtraction(extracted)) {
    extracted = { client_name: "", jobs: [] };
  }
  const clientsRes = await env.DB.prepare(
    "SELECT id, name FROM sprint_clients WHERE archived=0"
  ).all();
  const matched = matchClient(extracted.client_name || "", clientsRes.results);
  const id = genId("intake");
  const rawTextForDb = isPdf ? `[PDF: ${filename}]` : new TextDecoder("utf-8", { fatal: false }).decode(fileBytes).slice(0, 5e3);
  await env.DB.prepare(`
    INSERT INTO sprint_intake (id, source, subject, raw_text, extracted_json, suggested_client_id, suggested_client_name, status)
    VALUES (?, 'proposal', ?, ?, ?, ?, ?, 'pending')
  `).bind(
    id,
    filename,
    rawTextForDb,
    JSON.stringify(extracted),
    matched?.id || null,
    extracted.client_name || filename
  ).run();
  const openingMsg = `I've analyzed **${filename}** and extracted the following structure:

${(extracted.jobs || []).map(
    (j) => `**${j.name}**
${(j.tasks || []).map((t) => `  - ${t.name}`).join("\n")}`
  ).join("\n\n") || "_(No structured content found \u2014 try uploading a cleaner version)_"}

You can ask me to add, remove, rename, or split any jobs or tasks. When you're happy with the structure, click **Add to Client**.`;
  const chatId = genId("chat");
  await env.DB.prepare(
    "INSERT INTO sprint_intake_chat (id, intake_id, role, content) VALUES (?, ?, ?, ?)"
  ).bind(chatId, id, "assistant", openingMsg).run();
  return json({ intake_id: id, extracted, suggested_client: matched, opening_message: openingMsg });
}
__name(handleIntakeUpload, "handleIntakeUpload");
export async function handleIntakeChat(request, env) {
  const body = await request.json().catch(() => ({}));
  const { intake_id, message } = body;
  if (!intake_id || !message)
    return json({ error: "intake_id and message required" }, 400);
  const intake = await env.DB.prepare(
    "SELECT * FROM sprint_intake WHERE id=?"
  ).bind(intake_id).first();
  if (!intake)
    return json({ error: "Intake item not found" }, 404);
  const historyRes = await env.DB.prepare(
    "SELECT role, content FROM sprint_intake_chat WHERE intake_id=? ORDER BY created_at DESC LIMIT 20"
  ).bind(intake_id).all();
  const history = historyRes.results.reverse();
  await env.DB.prepare(
    "INSERT INTO sprint_intake_chat (id, intake_id, role, content) VALUES (?, ?, ?, ?)"
  ).bind(genId("chat"), intake_id, "user", message).run();
  const systemContext = `You are helping refine a project structure extracted from a proposal. Current extraction:
${intake.extracted_json}

When you modify the structure, include the full updated JSON in a markdown code block:
\`\`\`json
{"client_name": "...", "jobs": [...]}
\`\`\`

Be concise and helpful.`;
  const messages = [
    { role: "user", content: systemContext },
    { role: "assistant", content: "Understood. I'll help refine the extraction." },
    ...history.map((h) => ({ role: h.role, content: h.content })),
    { role: "user", content: message }
  ];
  let reply;
  try {
    reply = await callClaude(env, messages, "claude-sonnet-5");
  } catch (err) {
    return json({ error: `Claude error: ${err.message}` }, 500);
  }
  await env.DB.prepare(
    "INSERT INTO sprint_intake_chat (id, intake_id, role, content) VALUES (?, ?, ?, ?)"
  ).bind(genId("chat"), intake_id, "assistant", reply).run();
  let updatedExtracted = null;
  const jsonBlock = reply.match(/```json\s*([\s\S]*?)```/);
  if (jsonBlock) {
    try {
      const parsed = JSON.parse(jsonBlock[1]);
      if (validateExtraction(parsed)) {
        updatedExtracted = parsed;
        await env.DB.prepare(
          "UPDATE sprint_intake SET extracted_json=? WHERE id=?"
        ).bind(JSON.stringify(parsed), intake_id).run();
      }
    } catch {
    }
  }
  return json({ reply, updated_extraction: updatedExtracted });
}
__name(handleIntakeChat, "handleIntakeChat");
export async function handleIntakeConfirm(request, env, intakeId) {
  const body = await request.json().catch(() => ({}));
  const { client_id, create_client_name } = body;
  const intake = await env.DB.prepare(
    "SELECT * FROM sprint_intake WHERE id=?"
  ).bind(intakeId).first();
  if (!intake)
    return json({ error: "Not found" }, 404);
  let targetClientId = client_id;
  if (!targetClientId && create_client_name) {
    const cname = create_client_name.trim();
    const exists = await env.DB.prepare(
      "SELECT id FROM sprint_clients WHERE name=? AND archived=0"
    ).bind(cname).first();
    if (exists) {
      targetClientId = exists.id;
    } else {
      targetClientId = genId("client");
      await env.DB.prepare(
        `INSERT INTO sprint_clients (id, name, status, archived) VALUES (?, ?, 'Active', 0)`
      ).bind(targetClientId, cname).run();
    }
  }
  if (!targetClientId)
    return json({ error: "client_id or create_client_name required" }, 400);
  let extracted;
  try {
    extracted = JSON.parse(intake.extracted_json);
  } catch {
    extracted = { jobs: [] };
  }
  if (!validateExtraction(extracted))
    return json({ error: "Invalid extraction \u2014 refine before confirming" }, 400);
  const ops = [];
  for (const job of extracted.jobs) {
    const jobId = genId("job");
    ops.push(env.DB.prepare(
      `INSERT INTO sprint_jobs (id, client_id, name, status) VALUES (?, ?, ?, 'Active')`
    ).bind(jobId, targetClientId, job.name));
    for (const task of job.tasks || []) {
      ops.push(env.DB.prepare(
        `INSERT INTO sprint_tasks (id, job_id, client_id, notes, status) VALUES (?, ?, ?, ?, 'Not Started')`
      ).bind(genId("task"), jobId, targetClientId, task.name || task.notes || ""));
    }
  }
  ops.push(env.DB.prepare(
    `UPDATE sprint_intake SET status='confirmed' WHERE id=?`
  ).bind(intakeId));
  await env.DB.batch(ops);
  return json({ success: true, client_id: targetClientId, jobs_created: extracted.jobs.length });
}
__name(handleIntakeConfirm, "handleIntakeConfirm");
export async function handleIntakeDismiss(request, env, intakeId) {
  await env.DB.prepare(
    `UPDATE sprint_intake SET status='dismissed' WHERE id=?`
  ).bind(intakeId).run();
  return json({ success: true });
}
__name(handleIntakeDismiss, "handleIntakeDismiss");
export async function handleIntakeBulkDismiss(request, env) {
  const { ids } = await request.json().catch(() => ({}));
  if (!Array.isArray(ids) || !ids.length)
    return json({ error: "ids required" }, 400);
  const stmts = ids.map(
    (id) => env.DB.prepare(`UPDATE sprint_intake SET status='dismissed' WHERE id=?`).bind(id)
  );
  await env.DB.batch(stmts);
  return json({ success: true, dismissed: ids.length });
}
__name(handleIntakeBulkDismiss, "handleIntakeBulkDismiss");
export async function handleAssistant(request, env) {
  const { message } = await request.json().catch(() => ({}));
  if (!message || !message.trim())
    return json({ error: "No message" }, 400);
  const today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  const tomorrow = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
  const clients = await env.DB.prepare(
    `SELECT id, name FROM sprint_clients WHERE archived=0 ORDER BY name`
  ).all().then((r) => r.results || []);
  const allJobs = await env.DB.prepare(
    `SELECT id, client_id, name, status FROM sprint_jobs ORDER BY status='Active' DESC, name`
  ).all().then((r) => r.results || []);
  const clientList = clients.map((c) => {
    const cjobs = allJobs.filter((j) => j.client_id === c.id).map((j) => `    - "${j.name}" (id:${j.id}, status:${j.status})`).join("\n");
    return `- "${c.name}" (id:${c.id})${cjobs ? "\n  Jobs:\n" + cjobs : " [no jobs]"}`;
  }).join("\n");
  const systemPrompt = `You are a project tracker assistant. Today is ${today}.

Clients and their jobs:
${clientList}

Respond with JSON only (no markdown):
{
  "action": "create_job" | "create_task" | "none",
  "client_id": "<matched client id or null>",
  "job_id": "<matched job id or null \u2014 for create_task, prefer Active jobs>",
  "job_name": "<for create_job: the job name. For create_task with no matching job: a short new job name to create first>",
  "task_text": "<full task description for create_task>",
  "due_date": "<YYYY-MM-DD or null \u2014 compute from relative terms like 'tomorrow' using today=${today}>",
  "auto_create_job": <true if create_task needs a new job first, false otherwise>,
  "response": "<concise confirmation under 10 words>"
}

Rules:
- Fuzzy match client names ("Sheppard's" = "Sheppards Glass", "Robbie" or "Robbie To-Do" = "Robbie To-Do")
- For create_task: find the best matching job. If client has no matching job, set auto_create_job=true and provide job_name
- If client has no active jobs and no clear job is specified, set job_name to something sensible (e.g. "Tasks" or infer from the task)
- Parse due dates: "tomorrow"=${tomorrow}, "next week"=add 7 days, etc.
- Keep response short and confident`;
  const aiText = await callClaude(env, [{ role: "user", content: message }], "claude-haiku-4-5-20251001", systemPrompt);
  let parsed;
  try {
    const jsonMatch = aiText.match(/\{[\s\S]*\}/);
    parsed = JSON.parse(jsonMatch ? jsonMatch[0] : aiText);
  } catch {
    return json({ response: aiText.slice(0, 200), action: "none" });
  }
  const { action, client_id, job_name, task_text, due_date, auto_create_job, response: aiResponse } = parsed;
  let { job_id } = parsed;
  if (action === "create_job" && client_id && job_name) {
    const jid = crypto.randomUUID();
    await env.DB.prepare(
      `INSERT INTO sprint_jobs (id, client_id, name, status, created_at, updated_at) VALUES (?, ?, ?, 'Active', datetime('now'), datetime('now'))`
    ).bind(jid, client_id, job_name).run();
    return json({ response: aiResponse || `Created job "${job_name}"`, action: "job_created", refresh: true });
  }
  if (action === "create_task" && client_id && task_text) {
    if (auto_create_job && job_name) {
      const jid = crypto.randomUUID();
      await env.DB.prepare(
        `INSERT INTO sprint_jobs (id, client_id, name, status, created_at, updated_at) VALUES (?, ?, ?, 'Active', datetime('now'), datetime('now'))`
      ).bind(jid, client_id, job_name).run();
      job_id = jid;
    }
    if (!job_id)
      return json({ response: "Which job should I add that to?", action: "none" });
    const targetJob = allJobs.find((j) => j.id === job_id);
    const tid = crypto.randomUUID();
    const dueBind = due_date || null;
    await env.DB.prepare(
      `INSERT INTO sprint_tasks (id, job_id, client_id, notes, status, due_date, created_at, updated_at) VALUES (?, ?, ?, ?, 'Open', ?, datetime('now'), datetime('now'))`
    ).bind(tid, job_id, client_id, task_text, dueBind).run();
    const dueStr = due_date ? ` (due ${due_date})` : "";
    return json({ response: aiResponse || `Added task to ${targetJob ? targetJob.name : "job"}${dueStr}`, action: "task_created", refresh: true });
  }
  return json({ response: aiResponse || "Done.", action: "none" });
}
__name(handleAssistant, "handleAssistant");
export async function handleIntakeSaveAsNote(request, env, intakeId) {
  const body = await request.json().catch(() => ({}));
  const { job_id } = body;
  if (!job_id)
    return json({ error: "job_id required" }, 400);
  const item = await env.DB.prepare("SELECT * FROM sprint_intake WHERE id=?").bind(intakeId).first();
  if (!item)
    return json({ error: "Not found" }, 404);
  const job = await env.DB.prepare("SELECT notes FROM sprint_jobs WHERE id=?").bind(job_id).first();
  if (!job)
    return json({ error: "Job not found" }, 404);
  const timestamp = (/* @__PURE__ */ new Date()).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const noteText = `[${timestamp}] ${item.subject || "Email note"}
${(item.raw_text || "").slice(0, 2e3)}`.trim();
  const existing = job.notes || "";
  const newNotes = existing ? existing + "\n\n---\n\n" + noteText : noteText;
  await env.DB.batch([
    env.DB.prepare('UPDATE sprint_jobs SET notes=?, updated_at=datetime("now") WHERE id=?').bind(newNotes, job_id),
    env.DB.prepare('UPDATE sprint_intake SET status="dismissed" WHERE id=?').bind(intakeId)
  ]);
  return json({ success: true });
}
__name(handleIntakeSaveAsNote, "handleIntakeSaveAsNote");
export async function writeSprintGmailHeartbeat(env, errorMessage) {
  try {
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    if (errorMessage) {
      await env.DB.prepare(`
        INSERT INTO pipeline_heartbeats (pipeline, last_run, last_ok, last_error, expected_hours, meta)
        VALUES (?, ?, NULL, ?, ?, NULL)
        ON CONFLICT(pipeline) DO UPDATE SET
          last_run=excluded.last_run,
          last_error=excluded.last_error,
          expected_hours=excluded.expected_hours
      `).bind("sprint-gmail-poll", nowIso, errorMessage, 26).run();
    } else {
      await env.DB.prepare(`
        INSERT INTO pipeline_heartbeats (pipeline, last_run, last_ok, last_error, expected_hours, meta)
        VALUES (?, ?, ?, NULL, ?, NULL)
        ON CONFLICT(pipeline) DO UPDATE SET
          last_run=excluded.last_run,
          last_ok=excluded.last_ok,
          last_error=NULL,
          expected_hours=excluded.expected_hours
      `).bind("sprint-gmail-poll", nowIso, nowIso, 26).run();
    }
  } catch (hbErr) {
    console.error("Failed to write sprint-gmail-poll heartbeat:", hbErr);
  }
}
__name(writeSprintGmailHeartbeat, "writeSprintGmailHeartbeat");
