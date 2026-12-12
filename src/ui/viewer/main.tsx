import React from 'react';
import { createRoot } from 'react-dom/client';
import '@/ui/styles/index.css';
import { ViewerApp } from '@/ui/viewer/ViewerApp';

const container = document.getElementById('root');
if (container) {
  createRoot(container).render(
    <React.StrictMode>
      <ViewerApp />
    </React.StrictMode>
  );
}
