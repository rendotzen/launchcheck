import type { FileMap } from "./types.js";

export const DEMO_NAME = "Tasklight";
export const DEMO_DESCRIPTION = "A small React + Express task board with four realistic deployment traps.";

export const DEMO_FILES: FileMap = {
  "package.json": JSON.stringify({
    name: "tasklight-demo",
    version: "1.0.0",
    private: true,
    type: "commonjs",
    scripts: { dev: "vite", build: "vite build" },
    dependencies: { express: "^4.21.2", react: "^19.0.0", "react-dom": "^19.0.0" },
    devDependencies: { "@vitejs/plugin-react": "^4.3.4", vite: "^6.0.0" },
  }, null, 2) + "\n",
  "render.yaml": `services:
  - type: web
    name: tasklight
    runtime: node
    plan: free
    buildCommand: npm install && npm run build
    startCommand: node server/index.js
    healthCheckPath: /healthz
    envVars:
      - key: NODE_VERSION
        value: 22.14.0
`,
  "server/index.js": `const express = require('express');
const path = require('path');

const app = express();
const PORT = 3000;
const APP_NAME = process.env.APP_NAME || 'Tasklight';

app.use(express.json());

const tasks = [
  { id: 1, title: 'Connect production API URL', done: false },
  { id: 2, title: 'Verify Render health check', done: true },
  { id: 3, title: 'Ship Tasklight', done: false },
];

app.get('/healthz', (_req, res) => {
  res.status(200).json({ status: 'ok', service: APP_NAME });
});

app.get('/api/tasks', (_req, res) => {
  res.json(tasks);
});

app.post('/api/tasks', (req, res) => {
  const title = String(req.body?.title || '').trim();
  if (!title) return res.status(400).json({ error: 'A task title is required.' });
  const task = { id: tasks.length + 1, title: title.slice(0, 120), done: false };
  tasks.push(task);
  return res.status(201).json(task);
});

app.use(express.static(path.join(__dirname, '../public')));

app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

app.listen(PORT, '127.0.0.1', () => {
  console.log('Tasklight API listening on port ' + PORT);
});
`,
  "src/main.jsx": `import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
`,
  "src/App.jsx": `import { useEffect, useState } from 'react';

const API_URL = import.meta.env.VITE_API_URL ?? '';

export default function App() {
  const [tasks, setTasks] = useState([]);
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');

  async function loadTasks() {
    try {
      const response = await fetch(API_URL + '/api/tasks');
      if (!response.ok) throw new Error('Could not load tasks');
      setTasks(await response.json());
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => { loadTasks(); }, []);

  async function addTask(event) {
    event.preventDefault();
    if (!title.trim()) return;
    const response = await fetch(API_URL + '/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title }),
    });
    if (response.ok) {
      setTitle('');
      await loadTasks();
    }
  }

  return (
    <main className="shell">
      <p className="eyebrow">Tasklight / launch board</p>
      <h1>Small tasks. Clear momentum.</h1>
      <form onSubmit={addTask}>
        <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Add a launch task" aria-label="Task title" />
        <button type="submit">Add task</button>
      </form>
      {error && <p role="alert">{error}</p>}
      <ul>
        {tasks.map((task) => <li key={task.id}><span>{task.done ? 'Done' : 'Open'}</span>{task.title}</li>)}
      </ul>
    </main>
  );
}
`,
  "src/styles.css": `:root { font-family: Inter, ui-sans-serif, system-ui, sans-serif; color: #17211b; background: #f4f2e8; }
* { box-sizing: border-box; }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; }
.shell { width: min(680px, calc(100% - 32px)); padding: 48px; border: 1px solid #c8c7b8; border-radius: 28px; background: #fffdf5; box-shadow: 0 24px 70px rgba(31, 44, 35, .1); }
.eyebrow { text-transform: uppercase; letter-spacing: .15em; font-size: 12px; font-weight: 700; color: #5c6b60; }
h1 { font-size: clamp(36px, 7vw, 64px); line-height: 1; letter-spacing: -.05em; margin: 14px 0 30px; max-width: 540px; }
form { display: flex; gap: 10px; }
input { flex: 1; padding: 14px 16px; border: 1px solid #b7b8aa; border-radius: 12px; font: inherit; background: white; }
button { padding: 0 20px; border: 0; border-radius: 12px; font-weight: 700; background: #183d2c; color: white; cursor: pointer; }
ul { list-style: none; padding: 0; margin: 28px 0 0; display: grid; gap: 10px; }
li { display: flex; gap: 14px; padding: 16px 18px; border-radius: 14px; background: #eef0e4; font-weight: 600; }
li span { font-size: 11px; text-transform: uppercase; letter-spacing: .08em; padding: 4px 7px; border-radius: 99px; background: #d9e5d7; color: #2f5a42; }
[role=alert] { color: #a53021; }
`,
  "index.html": `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Tasklight</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>
`,
  "vite.config.js": `import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({ plugins: [react()] });
`,
  ".env.production": "VITE_API_URL=http://localhost:3000\n",
  ".env.example": "VITE_API_URL=http://localhost:3000\n",
  "README.md": "# Tasklight\n\nA tiny launch checklist used to demonstrate Spec Screen. It intentionally contains deployment mistakes in this fixture.\n",
};
