const express = require('express');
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

app.get('/api/stats', (_req, res) => {
  res.json({
    total: tasks.length,
    open: tasks.filter((task) => !task.done).length,
  });
});

app.post('/api/tasks', (req, res) => {
  const title = String(req.body?.title || '').trim();
  if (!title) return res.status(400).json({ error: 'A task title is required.' });
  const task = { id: tasks.reduce((max, item) => Math.max(max, item.id), 0) + 1, title: title.slice(0, 120), done: false };
  tasks.push(task);
  return res.status(201).json(task);
});

app.patch('/api/tasks/:id/toggle', (req, res) => {
  const task = tasks.find((item) => item.id === Number(req.params.id));
  if (!task) return res.status(404).json({ error: 'Task not found.' });
  task.done = !task.done;
  return res.json(task);
});

app.use(express.static(path.join(__dirname, '../public')));

app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

app.listen(PORT, '127.0.0.1', () => {
  console.log('Tasklight API listening on port ' + PORT);
});
