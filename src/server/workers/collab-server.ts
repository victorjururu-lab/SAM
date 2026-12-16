import { Server } from "@hocuspocus/server";

/**
 * Servidor WebSocket Yjs / Hocuspocus opcional para colaboração multi-dispositivo em tempo real.
 * Pode ser iniciado com `npm run dev:collab` (porta 3001).
 */
const port = Number(process.env.COLLAB_PORT ?? 3001);

const collabServer = Server.configure({
  port,
  name: "sam-yjs-collab",
  async onConnect(data) {
    console.log(`[SAM Collab] Cliente conectado ao documento: ${data.documentName}`);
  },
});

collabServer.listen().then(() => {
  console.log(`[SAM Collab] Servidor Yjs WebSocket ativo em ws://localhost:${port}`);
});
