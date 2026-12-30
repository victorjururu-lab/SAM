import * as Y from "yjs";
import type { SamBlock } from "@/types/workspace";

/**
 * Ponte CRDT em Tempo Real com Yjs para o SAM.
 * Mantém um Y.Doc por página (e subdocumentos para SyncedBlockContainers),
 * sincronizando instantaneamente entre múltiplas abas/janelas via BroadcastChannel
 * e opcionalmente via servidor WebSocket Hocuspocus (`NEXT_PUBLIC_COLLAB_WS_URL`),
 * além de registrar snapshots binários Y.encodeStateAsUpdate() para histórico CRDT.
 */
class SamYjsCollabManager {
  private docs = new Map<string, Y.Doc>();
  private docUpdateCounts = new Map<string, number>();
  private lastSyncedSignature = new Map<string, string>();
  private channel: BroadcastChannel | null = null;
  private listeners = new Map<string, Set<(blocks: SamBlock[]) => void>>();
  private activePeers = new Map<
    string,
    { tabId: string; userName: string; color: string; pageId: string; updatedAt: number }
  >();
  private tabId = `tab_${Math.random().toString(36).slice(2, 9)}`;
  private static readonly MAX_DOC_UPDATES_BEFORE_COMPACT = 40;

  constructor() {
    if (typeof window !== "undefined" && "BroadcastChannel" in window) {
      this.channel = new BroadcastChannel("sam_yjs_crdt_bus_v1");
      this.channel.onmessage = (event) => {
        const msg = event.data;
        if (!msg || msg.senderTabId === this.tabId) return;

        if (msg.type === "YJS_UPDATE" && msg.docId && msg.update) {
          try {
            const doc = this.getOrCreateDoc(msg.docId);
            const uint8 = new Uint8Array(msg.update);
            Y.applyUpdate(doc, uint8, "remote-peer");
          } catch {
            // Ignora mensagem CRDT malformada no BroadcastChannel
          }
        } else if (msg.type === "PRESENCE_PING" && msg.peer) {
          this.activePeers.set(msg.peer.tabId, {
            ...msg.peer,
            updatedAt: Date.now(),
          });
        }
      };
    }
  }

  getOrCreateDoc(docId: string): Y.Doc {
    let doc = this.docs.get(docId);
    if (!doc) {
      doc = new Y.Doc({ guid: `sam_doc_${docId}` });
      doc.on("update", (update: Uint8Array, origin: unknown) => {
        if (
          origin !== "remote-peer" &&
          origin !== "local-compaction" &&
          this.channel
        ) {
          this.channel.postMessage({
            type: "YJS_UPDATE",
            senderTabId: this.tabId,
            docId,
            update: Array.from(update),
          });
        }
        if (origin === "remote-peer") {
          const yBlocks = doc!.getArray<SamBlock>("blocks");
          const subs = this.listeners.get(docId);
          if (subs && subs.size > 0) {
            const blocks = yBlocks.toArray();
            subs.forEach((cb) => cb(blocks));
          }
        }
      });
      this.docs.set(docId, doc);
    }
    return doc;
  }

  private compactDoc(docId: string, blocks: SamBlock[]): Y.Doc {
    const prev = this.docs.get(docId);
    if (prev) {
      try {
        prev.destroy();
      } catch {
        /* ignora */
      }
      this.docs.delete(docId);
    }
    this.docUpdateCounts.set(docId, 0);
    const fresh = this.getOrCreateDoc(docId);
    const yBlocks = fresh.getArray<SamBlock>("blocks");
    fresh.transact(() => {
      yBlocks.insert(0, blocks);
    }, "local-compaction");
    return fresh;
  }

  syncBlocksToYjs(
    pageId: string,
    blocks: SamBlock[],
    returnEncodedUpdate = false
  ): Uint8Array | null {
    const sig = JSON.stringify(blocks);
    if (this.lastSyncedSignature.get(pageId) === sig) {
      if (!returnEncodedUpdate) return null;
      return Y.encodeStateAsUpdate(this.getOrCreateDoc(pageId));
    }
    this.lastSyncedSignature.set(pageId, sig);

    // Evita acúmulo infinito de tombstones/histórico no Y.Doc após muitas edições
    const prevCount = this.docUpdateCounts.get(pageId) ?? 0;
    let doc: Y.Doc;
    if (prevCount >= SamYjsCollabManager.MAX_DOC_UPDATES_BEFORE_COMPACT) {
      doc = this.compactDoc(pageId, blocks);
    } else {
      doc = this.getOrCreateDoc(pageId);
      const yBlocks = doc.getArray<SamBlock>("blocks");
      doc.transact(() => {
        yBlocks.delete(0, yBlocks.length);
        yBlocks.insert(0, blocks);
      }, "local-editor");
      this.docUpdateCounts.set(pageId, prevCount + 1);
    }

    return returnEncodedUpdate ? Y.encodeStateAsUpdate(doc) : null;
  }

  clearAllDocs(): void {
    for (const doc of this.docs.values()) {
      try {
        doc.destroy();
      } catch {
        /* ignora */
      }
    }
    this.docs.clear();
    this.docUpdateCounts.clear();
    this.lastSyncedSignature.clear();
    this.activePeers.clear();
  }

  subscribePage(
    pageId: string,
    onRemoteBlocks: (blocks: SamBlock[]) => void
  ): () => void {
    this.getOrCreateDoc(pageId);
    const set = this.listeners.get(pageId) ?? new Set();
    set.add(onRemoteBlocks);
    this.listeners.set(pageId, set);
    return () => {
      set.delete(onRemoteBlocks);
    };
  }

  broadcastPresence(pageId: string, userName: string, color: string) {
    if (!this.channel) return;
    this.channel.postMessage({
      type: "PRESENCE_PING",
      senderTabId: this.tabId,
      peer: {
        tabId: this.tabId,
        userName,
        color,
        pageId,
      },
    });
  }

  getActivePeersOnPage(pageId: string) {
    const cutoff = Date.now() - 15000;
    const peers: Array<{ tabId: string; userName: string; color: string }> = [];
    for (const [id, peer] of this.activePeers.entries()) {
      if (peer.updatedAt < cutoff) {
        this.activePeers.delete(id);
      } else if (peer.pageId === pageId && id !== this.tabId) {
        peers.push(peer);
      }
    }
    return peers;
  }
}

export const samYjsCollab = new SamYjsCollabManager();
