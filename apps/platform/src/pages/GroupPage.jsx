import { useCurrentUser } from "@inseme/cop-host";
import { lazy } from "react";

const GroupDetail = lazy(() => import("@inseme/brique-group/pages/PageGroupDetail"));

/**
 * Page détail d'un groupe
 */
export default function GroupPage() {
  const { currentUser, userStatus } = useCurrentUser();

  // If you want to add auth-required UI, you can use userStatus here
  return <GroupDetail currentUser={currentUser} />;
}
