import { useEffect } from 'react';
import { useBlocker } from 'react-router-dom';

const page = location => (location.state?.backgroundLocation ?? location).pathname;

export default function useUnsavedWarning(unsaved) {
  const blocker = useBlocker(({ currentLocation, nextLocation, historyAction }) =>
    unsaved
    && page(currentLocation) !== page(nextLocation)
    && !(historyAction !== 'POP' && nextLocation.state?.saved));

  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (window.confirm('You have unsaved code. Leave this page?')) blocker.proceed();
    else blocker.reset();
  }, [blocker]);

  useEffect(() => {
    if (!unsaved) return undefined;
    const warn = event => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);
}