import { Server } from "@hocuspocus/server";

/**
 * Servidor WebSocket Yjs / Hocuspocus opcional para colaboração multi-dispositivo em tempo real.
 * Pode ser iniciado com `npm run dev:collab` (porta 3001).
 */
const port = Number(process.env.COLLAB_PORT ?? 3001);
const requiredToken = (process.env.COLLAB_AUTH_TOKEN ?? "").trim();

const collabServer = Server.configure({
  port,
  name: "sam-yjs-collab",
  async onAuthenticate(data) {
    if (requiredToken && data.token !== requiredToken) {
      throw new Error("Não autorizado no servidor de colaboração SAM.");
    }
  },
  async onConnect(data) {
    console.log(`[SAM Collab] Cliente conectado ao documento: ${data.documentName}`);
  },
});

collabServer.listen().then(() => {
  console.log(`[SAM Collab] Servidor Yjs WebSocket ativo em ws://localhost:${port}`);
});
