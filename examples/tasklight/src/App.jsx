import { useEffect, useState } from 'react';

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
