import { NextResponse } from "next/server";
import {
  loadMultiVaultStorage,
  SamSyncConflictError,
  saveMultiVaultStorage,
} from "@/server/services/workspace-repository";
import {
  resolveAuthenticatedUser,
  SamAuthError,
} from "@/lib/firebase/admin";
import type { SamMultiVaultStorage } from "@/types/workspace";

export async function GET(request: Request) {
  try {
    const user = await resolveAuthenticatedUser(request);
    const storage = await loadMultiVaultStorage(user.uid);
    return NextResponse.json(storage);
  } catch (err) {
    if (err instanceof SamAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao carregar cofres." },
      { status: 500 }
    );
  }
}

export async function PUT(request: Request) {
  try {
    const user = await resolveAuthenticatedUser(request);
    let body: SamMultiVaultStorage;
    try {
      body = (await request.json()) as SamMultiVaultStorage;
    } catch {
      return NextResponse.json(
        { error: "Corpo da requisição JSON inválido." },
        { status: 400 }
      );
    }
    if (
      !body ||
      typeof body !== "object" ||
      body.schemaVersion !== 2 ||
      !body.vaultSnapshots ||
      typeof body.vaultSnapshots !== "object" ||
      Array.isArray(body.vaultSnapshots)
    ) {
      return NextResponse.json(
        { error: "Formato de cofres inválido." },
        { status: 400 }
      );
    }
    const VAULT_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
    for (const vaultId of Object.keys(body.vaultSnapshots)) {
      if (!VAULT_ID_RE.test(vaultId)) {
        return NextResponse.json(
          { error: "Identificador de cofre inválido." },
          { status: 400 }
        );
      }
    }

    const revHeader = request.headers.get("x-sam-expected-revision");
    const forceHeader = request.headers.get("x-sam-force-sync") === "1";
    const expectedRevision =
      revHeader !== null && revHeader !== "" && Number.isFinite(Number(revHeader))
        ? Number(revHeader)
        : undefined;

    const result = await saveMultiVaultStorage(body, user.uid, {
      expectedRevision,
      force: forceHeader,
    });
    return NextResponse.json({
      ok: true,
      savedAt: result.savedAt,
      revision: result.revision,
    });
  } catch (err) {
    if (err instanceof SamSyncConflictError) {
      return NextResponse.json(
        {
          conflict: true,
          error: err.message,
          serverRevision: err.serverRevision,
          serverStorage: err.serverStorage,
        },
        { status: 409 }
      );
    }
    if (err instanceof SamAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Erro ao salvar cofres.",
      },
      { status: 500 }
    );
  }
}
