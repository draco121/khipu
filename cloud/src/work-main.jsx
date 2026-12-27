import React from 'react';
import { createRoot } from 'react-dom/client';
import { MotionConfig } from 'motion/react';
import './index.css';
import WorkApp from './WorkApp.jsx';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <MotionConfig reducedMotion="user">
      <WorkApp />
    </MotionConfig>
  </React.StrictMode>
);
