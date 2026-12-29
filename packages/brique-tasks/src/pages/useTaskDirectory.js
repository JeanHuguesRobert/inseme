import { useEffect, useState } from "react";
import { getSupabase, getInstance } from "@inseme/cop-host";
import { readTaskDirectory, readProjectTasks } from "../lib/taskDirectory.js";

export function useTaskDirectory(projectId) {
  const instanceId = getInstance()?.instanceId;
  const key = JSON.stringify([instanceId, projectId]);
  const [state, setState] = useState(null);
  useEffect(() => {
    let active = true;
    Promise.resolve()
      .then(async () => {
        const client = getSupabase();
        const directory = await readTaskDirectory(client, instanceId);
        const project = projectId
          ? await readProjectTasks(client, instanceId, projectId, directory)
          : null;
        if (active) setState({ key, directory, project });
      })
      .catch(() => {
        if (active)
          setState({ key, error: "Les projets et missions sont actuellement indisponibles." });
      });
    return () => {
      active = false;
    };
  }, [key, instanceId, projectId]);
  return state?.key === key ? state : {};
}
