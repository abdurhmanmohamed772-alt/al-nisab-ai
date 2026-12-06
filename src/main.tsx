import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { AuthSessionProvider } from './context/AuthSessionProvider.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <AuthSessionProvider>
    <App />
  </AuthSessionProvider>
);
