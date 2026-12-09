import { Outlet } from 'react-router-dom';
import Sidebar from './Sidebar';
import CopilotWidget from './CopilotWidget';

export default function AppLayout() {
  return (
    <div className="flex h-screen overflow-hidden bg-bg dark:bg-bg-dark">
      <Sidebar />
      <main className="flex-1 flex flex-col overflow-hidden">
        <div className="flex-1 overflow-y-auto overscroll-contain">
          <Outlet />
        </div>
      </main>
      <CopilotWidget />
    </div>
  );
}
