import '@fontsource-variable/fraunces';
import '@fontsource-variable/plus-jakarta-sans';
import '@hearthside/card-table/card-table.css';
import '@hearthside/ui/tokens.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root not found');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
