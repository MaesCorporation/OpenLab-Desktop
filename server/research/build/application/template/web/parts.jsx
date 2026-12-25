// What every screen shares: a dialog that is confirmed, a state while it loads, a way to read something from the server.
import { useCallback, useEffect, useRef, useState } from 'react';
import { words } from '../shared/words.mjs';
import { ask } from './api.js';

/** @returns {{data:any, error:Error|null, again:() => void}} */
export function useAsk(path) {
  const [state, setState] = useState({ path: '', data: null, error: null });
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let live = true;
    ask(path)
      .then((data) => live && setState({ path, data, error: null }))
      .catch((error) => live && setState({ path, data: null, error }));
    return () => {
      live = false;
    };
  }, [path, turn]);
  const again = useCallback(() => setTurn((n) => n + 1), []);
  return { ...state, fresh: state.path === path, again };
}

export const Loading = () => (
  <p className="quiet" role="status">
    {words.loading}
  </p>
);
export const Trouble = ({ error, again }) => (
  <div className="trouble" role="alert">
    <p>{error.message}</p>
    <button type="button" onClick={again}>
      {words.retry}
    </button>
  </div>
);
export const Empty = ({ title, children }) => (
  <div className="empty">
    <p className="big">{title}</p>
    {children}
  </div>
);

/** A window over the page. Escape closes it, and the focus goes back where it was. */
export function Dialog({ title, onClose, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const from = document.activeElement;
    ref.current?.showModal();
    return () => from?.focus?.();
  }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => (e.preventDefault(), onClose())}>
      <h2>{title}</h2>
      {children}
    </dialog>
  );
}
export const Confirm = ({ title, text, yes, busy, error, onYes, onClose }) => (
  <Dialog title={title} onClose={onClose}>
    <p>{text}</p>
    {error && (
      <p className="wrong" role="alert">
        {error}
      </p>
    )}
    <div className="row end">
      <button type="button" onClick={onClose}>
        {words.cancel}
      </button>
      <button type="button" className="danger" disabled={busy} onClick={onYes}>
        {yes}
      </button>
    </div>
  </Dialog>
);
