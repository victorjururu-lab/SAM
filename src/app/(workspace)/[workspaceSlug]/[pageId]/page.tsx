import { SamWorkspaceApp } from "@/components/layout/sam-workspace-app";

export default async function WorkspacePageRoute({
  params,
}: {
  params: Promise<{ workspaceSlug: string; pageId: string }>;
}) {
  const { pageId } = await params;
  return <SamWorkspaceApp initialPageId={pageId} />;
}
