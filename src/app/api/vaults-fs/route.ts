import { NextResponse } from "next/server";
import {
  loadMultiVaultStorage,
  saveMultiVaultStorage,
} from "@/server/services/workspace-repository";
import {
  DEFAULT_VAULTS_FS_ROOT,
  importFolderAsSamVault,
} from "@/server/services/markdown-vault-fs";
import {
  isFirebaseServerEnabled,
  resolveAuthenticatedUser,
  SamAuthError,
} from "@/lib/firebase/admin";

export async function GET(request: Request) {
  try {
    await resolveAuthenticatedUser(request);
    return NextResponse.json({
      cloudMode: isFirebaseServerEnabled(),
      defaultVaultsDir: isFirebaseServerEnabled()
        ? "Nuvem (Firebase Firestore)"
        : DEFAULT_VAULTS_FS_ROOT,
    });
  } catch (err) {
    if (err instanceof SamAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Erro ao consultar cofres." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await resolveAuthenticatedUser(request);
    if (isFirebaseServerEnabled()) {
      return NextResponse.json(
        {
          error:
            "Na versão na nuvem, seus cofres ficam salvos no Firebase. Para trazer notas do computador, use Importar Markdown dentro de qualquer nota.",
        },
        { status: 400 }
      );
    }

    const body = (await request.json()) as {
      folderPath: string;
      vaultName?: string;
      icon?: string;
    };

    if (!body.folderPath || !body.folderPath.trim()) {
      return NextResponse.json(
        { error: "Informe o caminho da pasta de notas (ex: X:\\MinhasNotas)." },
        { status: 400 }
      );
    }

    const { meta, snapshot } = await importFolderAsSamVault({
      folderPath: body.folderPath.trim(),
      vaultName: body.vaultName,
      icon: body.icon,
    });

    const storage = await loadMultiVaultStorage(user.uid);
    const updated = {
      ...storage,
      activeVaultId: meta.id,
      vaultsMeta: [...storage.vaultsMeta, meta],
      vaultSnapshots: {
        ...storage.vaultSnapshots,
        [meta.id]: snapshot,
      },
    };

    await saveMultiVaultStorage(updated, user.uid);

    return NextResponse.json({
      ok: true,
      vaultId: meta.id,
      notesCount: snapshot.pages.filter((p) => p.kind !== "FOLDER").length,
      storage: updated,
    });
  } catch (err) {
    if (err instanceof SamAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Não foi possível abrir esta pasta.",
      },
      { status: 400 }
    );
  }
}
