import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';

/**
 * Lets a link open a form on the page it leads to: `/plan?open=goal`. The parameter is removed at
 * once, so going back or reloading does not open the form again.
 */
export function useOpenParam(handler: (what: string) => void): void {
  const [params, setParams] = useSearchParams();
  const what = params.get('open');
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => {
    if (!what) return;
    latest.current(what);
    setParams({}, { replace: true });
  }, [what, setParams]);
}
