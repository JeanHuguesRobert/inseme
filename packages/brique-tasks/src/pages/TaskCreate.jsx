import { Link, useParams } from "react-router-dom";
import TaskForm from "../components/tasks/TaskForm.jsx";
import { DEFAULT_WORKFLOW_STATES } from "../lib/taskMetadata.js";
import { useTaskDirectory } from "./useTaskDirectory.js";
import { useTaskCreator } from "./useTaskCreator.js";

const initialValues = {};
const members = [];

export default function TaskCreate() {
  const { id } = useParams();
  const { directory, project, error: readError } = useTaskDirectory(id);
  const { submit, submitting, error } = useTaskCreator("task", id);
  const workflow = project?.project.metadata?.project_details?.workflow_states;
  const workflowStates =
    Array.isArray(workflow) && workflow.length ? workflow : DEFAULT_WORKFLOW_STATES;
  return (
    <main className="container mx-auto max-w-4xl space-y-4 p-4">
      <Link to={"/projects/kanban/" + id} className="underline">
        Retour au projet
      </Link>
      <h1 className="text-2xl font-bold">Créer une tâche</h1>
      <p>
        Les tâches publiques sont créées par les membres du projet.{" "}
        <Link to="/profile" className="underline">
          Votre profil citoyen
        </Link>
      </p>
      {readError ? (
        <p role="alert">{readError}</p>
      ) : !directory ? (
        <p>Chargement…</p>
      ) : !project ? (
        <p>Projet introuvable.</p>
      ) : (
        <TaskForm
          project={project.project}
          members={members}
          workflowStates={workflowStates}
          initialValues={initialValues}
          showAssignments={false}
          submitting={submitting}
          submitLabel="Publier la tâche"
          onSubmit={(values) =>
            submit({
              title: values.title,
              description: values.description,
              status: values.status,
              priority: values.priority,
              due_date: values.dueDate,
              estimate: values.estimate,
              labels: values.labels,
            })
          }
        />
      )}
      {error && <p role="alert">{error}</p>}
    </main>
  );
}
