import { Link, useParams } from "react-router-dom";
import KanbanBoard from "../components/tasks/KanbanBoard";
import { useTaskDirectory } from "./useTaskDirectory.js";

export default function KanbanBoardPage() {
  const { id } = useParams();
  const { directory, project, error } = useTaskDirectory(id);
  return (
    <main className="container mx-auto space-y-4 p-4">
      <Link to="/projects" className="underline">
        Projets &amp; Actions
      </Link>
      {error ? (
        <p role="alert">{error}</p>
      ) : !directory ? (
        <p>Chargement…</p>
      ) : !project ? (
        <p>Projet introuvable.</p>
      ) : (
        <>
          <h1 className="text-2xl font-bold">{project.project.name}</h1>
          <p className="whitespace-pre-wrap">{project.project.description}</p>
          {project.mission && (
            <Link className="underline" to={"/projects/mission/" + project.mission.id}>
              {project.mission.name}
            </Link>
          )}
          <h2 className="text-xl font-bold">Tâches publiques ({project.tasks.length})</h2>
          <Link className="underline" to={"/projects/kanban/" + id + "/task/new"}>
            Créer une tâche
          </Link>
          <KanbanBoard
            tasks={project.tasks}
            projectId={id}
            workflowStates={project.project.metadata?.project_details?.workflow_states || []}
            canEdit={false}
          />
        </>
      )}
    </main>
  );
}
