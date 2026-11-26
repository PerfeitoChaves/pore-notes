import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { StorageUnavailable } from './components/StorageUnavailable';
import {
  getPersistenceStatus,
  initPersistence,
  requestPersistentStorage,
} from './lib/persistence';
import './index.css';

requestPersistentStorage();

// Notes load from IndexedDB before the first render, so the app never shows seed or
// empty content while real data is still loading.
void initPersistence().then(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      {getPersistenceStatus() === 'unavailable' ? <StorageUnavailable /> : <App />}
    </StrictMode>,
  );
});

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => {
      // Ignore SW registration failure in restricted environments
    });
  });
}
