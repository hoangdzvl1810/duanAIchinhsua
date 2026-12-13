import React from 'react';
import ReactDOM from 'react-dom/client';
import { LiveOrders } from './LiveOrders';
const Demo = React.lazy(() => import('./App'));
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <React.Suspense fallback={<p>Đang tải…</p>}>
      {location.pathname.split('/')[1] === 'ops-ui' ? <LiveOrders /> : <Demo />}
    </React.Suspense>
  </React.StrictMode>
);
