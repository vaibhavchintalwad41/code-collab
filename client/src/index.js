import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App';
import reportWebVitals from './reportWebVitals';
import { register as registerServiceWorker } from './serviceWorkerRegistration';

// Monaco (and some other libs) can trigger this in dev and CRA shows a full-screen overlay.
// It’s safe to ignore; without this, it can look like a “white screen”.
window.addEventListener(
  'error',
  (e) => {
    const msg = e?.message || '';
    if (msg.includes('ResizeObserver loop completed with undelivered notifications')) {
      e.stopImmediatePropagation();
    }
  },
  true
);

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <App />
);

registerServiceWorker();

// If you want to start measuring performance in your app, pass a function
// to log results (for example: reportWebVitals(console.log))
// or send to an analytics endpoint. Learn more: https://bit.ly/CRA-vitals
reportWebVitals();
