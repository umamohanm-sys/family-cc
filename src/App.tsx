import React from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { AuthScreen, OnboardingScreen } from './components/AuthScreen';
import { Layout } from './components/Layout';
import { HomeDashboard } from './components/HomeDashboard';
import { TasksView } from './components/TasksView';
import { CalendarView } from './components/CalendarView';
import { GoalsHabitsView } from './components/GoalsHabitsView';
import { JournalView } from './components/JournalView';
import { FamilyView } from './components/FamilyView';
import { SettingsView } from './components/SettingsView';
import { ChatView } from './components/ChatView';
import { ChatProvider } from './context/ChatContext';

const AppShell: React.FC = () => {
  const { mode, activeTab } = useApp();

  if (mode === 'loading') {
    return (
      <div className="min-h-dvh grid place-items-center" role="status">
        <img src="/icons/icon-192.png" alt="Loading Functional Family" className="w-16 h-16 rounded-2xl animate-pulse" />
      </div>
    );
  }
  if (mode === 'signed_out') return <AuthScreen />;
  if (mode === 'onboarding') return <OnboardingScreen />;

  return (
    <ChatProvider>
      <Layout>
        {activeTab === 'home' && <HomeDashboard />}
        {activeTab === 'tasks' && <TasksView />}
        {activeTab === 'calendar' && <CalendarView />}
        {activeTab === 'chat' && <ChatView />}
        {activeTab === 'goals' && <GoalsHabitsView />}
        {activeTab === 'journal' && <JournalView />}
        {activeTab === 'family' && <FamilyView />}
        {activeTab === 'settings' && <SettingsView />}
      </Layout>
    </ChatProvider>
  );
};

export function App() {
  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  );
}

export default App;
