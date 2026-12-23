import { Router } from "express";
import { db, nowMs } from "../services/rtdb.js";

export const projectsRouter = Router();

projectsRouter.post("/:uid", async (req, res) => {
  const { uid } = req.params;
  const { project_id, title = "Mon Sit Web", project_type = "web" } = req.body || {};
  const ts = nowMs();
  const projectId = project_id || `proj_${ts}`;

  await db.ref().update({
    [`projects/${uid}/${projectId}`]: {
      meta: {
        title,
        project_type,
        status: "draft",
        archived: false,
        deleted_at: null,
        created_at: ts,
        updated_at: ts,
      },
      plan: { approved: false, approved_at: null, estimated_credits: 25, tasks: [] },
      deployment: {
        provider: "vercel",
        project_name: projectId,
        vercel_project_id: null,
        url: null,
        last_status: "idle",
        seo_checked: false,
        last_deployed_at: null,
      },
      files_index: {
        index_html: { path: "index.html", updated_at: ts },
      },
    },
    [`conversations/${uid}/${projectId}/meta`]: {
      title: "Konvèsasyon prensipal",
      message_count: 0,
      last_message_at: ts,
    },
  });

  return res.status(201).json({ project_id: projectId });
});

projectsRouter.post("/:uid/:projectId/messages", async (req, res) => {
  const { uid, projectId } = req.params;
  const { role = "user", agent = "Chief Orchestrator", content, credits_charged = 0 } = req.body || {};
  if (!content) return res.status(400).json({ error: "content obligatwa." });

  const ts = nowMs();
  const msgId = `msg_${ts}`;
  await db.ref(`conversations/${uid}/${projectId}/messages/${msgId}`).set({
    role,
    agent,
    content,
    credits_charged,
    created_at: ts,
  });

  await db.ref(`conversations/${uid}/${projectId}/meta`).transaction((curr) => {
    const base = curr || { title: "Konvèsasyon prensipal", message_count: 0 };
    return {
      ...base,
      message_count: Number(base.message_count || 0) + 1,
      last_message_at: ts,
    };
  });

  await db.ref(`projects/${uid}/${projectId}/meta/updated_at`).set(ts);
  return res.status(201).json({ msg_id: msgId, created_at: ts });
});

projectsRouter.post("/:uid/:projectId/archive", async (req, res) => {
  const { uid, projectId } = req.params;
  const ts = nowMs();
  await db.ref(`projects/${uid}/${projectId}/meta`).update({
    status: "archived",
    archived: true,
    deleted_at: ts,
    updated_at: ts,
  });
  return res.json({ ok: true, project_id: projectId, archived: true });
});
