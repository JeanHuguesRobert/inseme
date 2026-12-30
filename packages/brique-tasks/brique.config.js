export default {
  id: "tasks",
  status: "experimental", // post 2025 massive refactoring - aucune brique n'est "active" pour l'instant
  name: "Projets & Actions",
  feature: "projects",
  routes: [
    {
      path: "/projects",
      component: "./src/pages/ProjectList",
      protected: false,
    },
    {
      path: "/projects/kanban/:id",
      component: "./src/pages/KanbanBoardPage",
      protected: false,
    },
    {
      path: "/projects/mission/:id",
      component: "./src/pages/MissionDetail",
      protected: false,
    },
    {
      path: "/projects/kanban/:id/task/:taskId",
      component: "./src/pages/TaskDetail",
      protected: false,
    },
    { path: "/missions", component: "./src/pages/ProjectList", protected: false },
    { path: "/missions/:id", component: "./src/pages/MissionDetail", protected: false },
    { path: "/tasks", component: "./src/pages/ProjectList", protected: false },
    { path: "/tasks/:id", component: "./src/pages/KanbanBoardPage", protected: false },
    { path: "/tasks/:id/task/:taskId", component: "./src/pages/TaskDetail", protected: false },
    { path: "/projects/mission/new", component: "./src/pages/MissionCreate", protected: false },
    { path: "/projects/new", component: "./src/pages/ProjectCreate", protected: false },
    {
      path: "/projects/kanban/:id/task/new",
      component: "./src/pages/TaskCreate",
      protected: false,
    },
    { path: "/missions/new", component: "./src/pages/MissionCreate", protected: false },
    { path: "/tasks/new", component: "./src/pages/ProjectCreate", protected: false },
    { path: "/tasks/:id/new", component: "./src/pages/TaskCreate", protected: false },
  ],
  menuItems: [
    {
      id: "main-projects",
      label: "Projets",
      path: "/projects",
      icon: "CheckSquare",
      position: "header",
    },
  ],
  tools: [
    {
      type: "function",
      handler: "./src/edge/tool-list-projects.js",
      function: {
        name: "list_projects",
        description: "Lister les projets et missions en cours.",
        parameters: {
          type: "object",
          properties: {
            status: { type: "string", enum: ["active", "completed", "all"] },
          },
        },
      },
    },
    {
      type: "function",
      handler: "./src/edge/tool-get-my-tasks.js",
      function: {
        name: "get_my_tasks",
        description: "Obtenir les tâches assignées à l'utilisateur courant.",
        parameters: {
          type: "object",
          properties: {
            limit: { type: "number" },
          },
        },
      },
    },
  ],
  configSchema: {},
};
