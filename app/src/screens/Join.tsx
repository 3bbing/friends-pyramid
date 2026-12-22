import { useState, type FormEvent } from 'react';

export function Join({ onJoin, error }: { onJoin: (name: string) => void; error?: string }) {
  const [name, setName] = useState('');
  function submit(event: FormEvent) { event.preventDefault(); onJoin(name.trim()); }
  return <section className="panel">
    <p className="eyebrow">Du bist eingeladen</p><h1>Mitspielen</h1>
    <p className="lead">Gib Deinen Namen ein und steig ein.</p>
    <form onSubmit={submit} className="form-stack">
      <label>Dein Name<input required maxLength={40} autoComplete="nickname" value={name}
        onChange={event => setName(event.target.value)} placeholder="Wie heißt Du?" /></label>
      {error && <p role="alert" className="error">{error}</p>}
      <button type="submit" className="primary">Beitreten</button>
    </form>
  </section>;
}
