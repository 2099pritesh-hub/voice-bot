import fs from "node:fs/promises";
import path from "node:path";
import type { FastifyInstance, FastifyReply } from "fastify";

const assetTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8"
};

async function sendAsset(reply: FastifyReply, fileName: string): Promise<void> {
  const filePath = path.join(process.cwd(), "admin", fileName);
  const extension = path.extname(fileName);
  const contentType = assetTypes[extension] ?? "application/octet-stream";
  const contents = await fs.readFile(filePath, "utf8");
  reply.type(contentType).send(contents);
}

export async function registerAdminRoutes(app: FastifyInstance): Promise<void> {
  app.get("/", async (_request, reply) => {
    return reply.redirect("/admin");
  });

  app.get("/admin", async (_request, reply) => {
    await sendAsset(reply, "index.html");
  });

  app.get<{ Params: { fileName: string } }>("/admin/assets/:fileName", async (request, reply) => {
    await sendAsset(reply, request.params.fileName);
  });
}
