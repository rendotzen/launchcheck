import { useEffect, useState } from 'react';

const API_URL = import.meta.env.VITE_API_URL ?? '';

export default function App() {
  const [tasks, setTasks] = useState([]);
  const [stats, setStats] = useState({ total: 0, open: 0 });
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');

  async function loadBoard() {
    try {
      const [tasksResponse, statsResponse] = await Promise.all([
        fetch(API_URL + '/api/tasks'),
        fetch(API_URL + '/api/stats'),
      ]);
      if (!tasksResponse.ok || !statsResponse.ok) throw new Error('Could not load the board');
      setTasks(await tasksResponse.json());
      setStats(await statsResponse.json());
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => { loadBoard(); }, []);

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
      await loadBoard();
    }
  }

  async function toggleTask(id) {
    const response = await fetch(API_URL + '/api/tasks/' + id + '/toggle', { method: 'PATCH' });
    if (response.ok) await loadBoard();
  }

  return (
    <main className="shell">
      <p className="eyebrow">Tasklight / launch board</p>
      <div className="headline-row">
        <h1>Small tasks. Clear momentum.</h1>
        <div className="stat-card"><strong>{stats.open}</strong><span>open of {stats.total}</span></div>
      </div>
      <form onSubmit={addTask}>
        <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Add a launch task" aria-label="Task title" />
        <button type="submit">Add task</button>
      </form>
      {error && <p role="alert">{error}</p>}
      <ul>
        {tasks.map((task) => (
          <li key={task.id}>
            <button className={task.done ? 'status is-done' : 'status'} onClick={() => toggleTask(task.id)}>{task.done ? 'Done' : 'Open'}</button>
            <span>{task.title}</span>
          </li>
        ))}
      </ul>
    </main>
  );
}
