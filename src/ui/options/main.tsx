import React from 'react';
import { createRoot } from 'react-dom/client';
import '@/ui/styles/index.css';
import { OptionsApp } from '@/ui/options/OptionsApp';

const container = document.getElementById('root');
if (container) {
  createRoot(container).render(
    <React.StrictMode>
      <OptionsApp />
    </React.StrictMode>
  );
}
