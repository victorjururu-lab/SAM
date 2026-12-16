import { NextResponse } from "next/server";
import {
  loadMultiVaultStorage,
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
    const body = (await request.json()) as SamMultiVaultStorage;
    if (!body || body.schemaVersion !== 2 || !body.vaultSnapshots) {
      return NextResponse.json(
        { error: "Formato de cofres inválido." },
        { status: 400 }
      );
    }
    await saveMultiVaultStorage(body, user.uid);
    return NextResponse.json({ ok: true, savedAt: new Date().toISOString() });
  } catch (err) {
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
