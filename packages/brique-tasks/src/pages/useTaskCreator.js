import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getInstance, getSupabase } from "@inseme/cop-host";
import { createSituatedTaskObject } from "../lib/taskCreation.js";

export function useTaskCreator(kind, parentId = null) {
  const request = useRef(null);
  const inFlight = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const navigate = useNavigate();
  async function submit(data, selectedParent = parentId) {
    if (inFlight.current) return;
    inFlight.current = true;
    setSubmitting(true);
    setError(null);
    try {
      const instance = getInstance();
      const { data: auth, error: authError } = await getSupabase().auth.getSession();
      if (authError || !auth?.session?.user?.id)
        throw new Error("Connectez-vous avec votre compte personnel.");
      // Stable ID on an ambiguous response. Do not silently switch the
      // account or scope of a pending creation after a session change.
      const owner = JSON.stringify([instance?.instanceId, auth.session.user.id]);
      if (request.current && request.current.owner !== owner)
        throw new Error("Le compte ou l’instance a changé. Ouvrez à nouveau le formulaire.");
      request.current ||= { owner, id: crypto.randomUUID() };
      const receipt = await createSituatedTaskObject({
        instance,
        session: auth.session,
        kind,
        id: request.current.id,
        parentId: selectedParent,
        data,
      });
      const path =
        kind === "mission"
          ? "/projects/mission/" + receipt.id
          : kind === "task_project"
            ? "/projects/kanban/" + receipt.id
            : "/projects/kanban/" + selectedParent + "/task/" + receipt.id;
      navigate(path);
    } catch (failure) {
      setError(failure.message || "Création non confirmée.");
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }
  return { submit, submitting, error };
}
