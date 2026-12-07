import Fastify from "fastify";
import { createSession, revokeSession } from "./auth/session.js";
import { assignTask, createTask, deleteTask } from "./tasks/tasks.js";

const app = Fastify();

app.post("/api/sessions", async (req) => createSession(req.db, req.body.userId, req.body.password, ""));
app.delete("/api/sessions/:id", async (req) => revokeSession(req.db, req.params.id));
app.post("/api/tasks", async (req) => createTask(req.db, req.body.title));
app.put("/api/tasks/:id/assignee", async (req) => assignTask(req.db, req.params.id, req.body.userId));
app.delete("/api/tasks/:id", async (req) => deleteTask(req.db, req.params.id));

app.listen({ port: Number(process.env.PORT ?? 3000) });
