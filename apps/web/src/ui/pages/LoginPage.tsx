import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../../app/api';
import { tr } from '../i18n/tr';
import { Icon } from '../components/Icon';
import { Moon } from '../components/Moon';

export function LoginPage({
  onLoggedIn,
  localMode = false,
  unavailable = false,
}: {
  onLoggedIn: () => void;
  localMode?: boolean;
  unavailable?: boolean;
}) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.login(password);
      onLoggedIn();
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 429
          ? tr.login.tooMany
          : err instanceof ApiError && err.status === 401
            ? tr.login.invalid
            : tr.errors.network,
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="center-page center-page--stack">
      <div className="login-hero">
        <Moon size={144} sparkles className="moon--float" />
        <div className="login-hero__title">{tr.appName}</div>
        <p className="muted">{tr.tagline}</p>
      </div>
      {unavailable ? (
        <section className="card card--narrow stack" role="alert">
          <p>{tr.errors.network}</p>
          <button className="btn btn--primary" onClick={onLoggedIn}>
            {tr.login.retryConnection}
          </button>
        </section>
      ) : localMode ? (
        <section className="card card--narrow stack">
          <h1>{tr.login.localTitle}</h1>
          <p>{tr.login.localText}</p>
          <p className="muted">{tr.login.studentText}</p>
        </section>
      ) : (
        <form className="card card--narrow stack" onSubmit={submit}>
          <h1>{tr.login.title}</h1>
          <label className="field">
            <span className="field__label">{tr.login.password}</span>
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoFocus
              required
            />
          </label>
          {error && (
            <p className="alert alert--error" role="alert">
              {error}
            </p>
          )}
          <button className="btn btn--primary btn--lg" disabled={busy || !password}>
            <Icon name="lock" size={16} /> {tr.login.submit}
          </button>
        </form>
      )}
    </main>
  );
}
