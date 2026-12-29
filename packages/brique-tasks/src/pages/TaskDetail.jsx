import { Link, useParams } from "react-router-dom";
import { getTaskTitleFromPost, getTaskBodyFromPost, getTaskStatus } from "../lib/taskHelpers.js";
import { getStatusLabel } from "../lib/taskMetadata.js";
import { useTaskDirectory } from "./useTaskDirectory.js";

export default function TaskDetail() {
  const { id, taskId } = useParams();
  const { directory, project, error } = useTaskDirectory(id);
  const task = project?.tasks.find((row) => row.id === taskId);
  return (
    <main className="container mx-auto max-w-4xl space-y-4 p-4">
      <Link to={"/projects/kanban/" + id} className="underline">
        Retour au projet
      </Link>
      {error ? (
        <p role="alert">{error}</p>
      ) : !directory ? (
        <p>Chargement…</p>
      ) : !task ? (
        <p>Tâche introuvable.</p>
      ) : (
        <>
          <h1 className="text-2xl font-bold">{getTaskTitleFromPost(task)}</h1>
          <p>Statut : {getStatusLabel(getTaskStatus(task))}</p>
          <p className="whitespace-pre-wrap">{getTaskBodyFromPost(task)}</p>
        </>
      )}
    </main>
  );
}
