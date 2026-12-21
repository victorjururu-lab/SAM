import { notFound } from "next/navigation";
import { SamWorkspaceApp } from "@/components/layout/sam-workspace-app";

const VALID_SLUG_RE = /^[a-zA-Z0-9_-]{1,64}$/;

export default async function WorkspaceRootRoute({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  if (!VALID_SLUG_RE.test(workspaceSlug)) {
    notFound();
  }
  return <SamWorkspaceApp />;
}
