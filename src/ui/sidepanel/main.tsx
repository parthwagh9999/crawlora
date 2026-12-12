import React from 'react';
import { createRoot } from 'react-dom/client';
import '@/ui/styles/index.css';
import { SidePanelApp } from '@/ui/sidepanel/SidePanelApp';

const container = document.getElementById('root');
if (container) {
  createRoot(container).render(
    <React.StrictMode>
      <SidePanelApp />
    </React.StrictMode>
  );
}
