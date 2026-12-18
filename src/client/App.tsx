import React, { useEffect, useState } from 'react';
import type { ClientProject, UserProfile } from '@shared/domain';
import { api, isOfflineNow, setOfflineMode, getToken } from './lib/api';
import { Notice } from './components/Notice';
import { InspectionsPage } from './pages/InspectionsPage';
import { ProceduresPage } from './pages/ProceduresPage';
import { SchedulingPage } from './pages/SchedulingPage';
import { AuditPage } from './pages/AuditPage';
import { AnalyticsPage } from './pages/AnalyticsPage';

type TabId = 'inspections' | 'procedures' | 'scheduling' | 'audit' | 'analytics';

const ROLE_LABELS: Record<UserProfile['role'], string> = {
  FIELD_ENGINEER: 'Field Engineer',
  PROJECT_MANAGER: 'Project Manager',
  LEAD_SPECIALIST: 'Lead Specialist',
  AUDITOR: 'Auditor',
  CLIENT_REP: 'Client Rep',
  DIRECTOR: 'Director',
};

export function App() {
  const [personas, setPersonas] = useState<UserProfile[]>([]);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [projects, setProjects] = useState<ClientProject[]>([]);
  const [tab, setTab] = useState<TabId>('inspections');
  const [simulatedOffline, setSimulatedOffline] = useState(false);
  const [browserOffline, setBrowserOffline] = useState(!navigator.onLine);
  const [outboxCount, setOutboxCount] = useState(0);
  const [ledgerCount, setLedgerCount] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const isOffline = simulatedOffline || browserOffline;

  useEffect(() => {
    const up = () => setBrowserOffline(false);
    const down = () => setBrowserOffline(true);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);

  const refreshMeta = async () => {
    try {
      const health = await api.getHealth();
      setLedgerCount(health.ledgerBlockCount);
      if (!isOfflineNow() && getToken()) {
        const res = await api.listProjects();
        setProjects(res.projects);
      }
    } catch {
      // Offline fallback
    }
  };

  useEffect(() => {
    const init = async () => {
      try {
        const [{ personas: list }, health] = await Promise.all([
          api.listPersonas(),
          api.getHealth(),
        ]);
        setPersonas(list);
        setLedgerCount(health.ledgerBlockCount);

        const starter = list.find((p) => p.userId === 'usr-fe-aberdeen') ?? list[0];
        if (starter) {
          const session = await api.login(starter.email);
          setUser(session.user);
          const projRes = await api.listProjects();
          setProjects(projRes.projects);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to reach server.');
      }
    };
    void init();
  }, []);

  const switchUser = async (email: string) => {
    try {
      setError(null);
      const session = await api.login(email);
      setUser(session.user);
      if (!isOfflineNow()) {
        const projRes = await api.listProjects();
        setProjects(projRes.projects);
      }
      if (session.user.role === 'LEAD_SPECIALIST') setTab('procedures');
      else if (session.user.role === 'PROJECT_MANAGER') setTab('scheduling');
      else if (session.user.role === 'AUDITOR') setTab('audit');
      else if (session.user.role === 'DIRECTOR') setTab('analytics');
      else setTab('inspections');
      await refreshMeta();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not switch user.');
    }
  };

  const toggleOffline = () => {
    const next = !simulatedOffline;
    setOfflineMode(next);
    setSimulatedOffline(next);
    if (!next) void refreshMeta();
  };

  const tabs: Array<{ id: TabId; label: string }> = [
    {
      id: 'inspections',
      label: outboxCount > 0 ? `Inspections (${outboxCount})` : 'Inspections',
    },
    { id: 'procedures', label: 'Procedures' },
    { id: 'scheduling', label: 'Scheduling' },
    { id: 'audit', label: 'Audit Log' },
    { id: 'analytics', label: 'Analytics' },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
            <div>
              <h1 className="text-xl font-semibold text-slate-900 leading-tight">
                Asterion Nexus
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                {user
                  ? `${user.fullName} · ${ROLE_LABELS[user.role]} (${user.homeHub}) · ${ledgerCount} audit entries`
                  : 'Offshore inspection and procedure management'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {user && (
                <>
                  <label htmlFor="user-switch" className="sr-only">
                    Active user
                  </label>
                  <select
                    id="user-switch"
                    value={user.email}
                    onChange={(e) => void switchUser(e.target.value)}
                    className="input w-auto text-sm"
                  >
                    {personas
                      .filter((p) => p.userId !== 'usr-fe-expired')
                      .map((p) => (
                        <option key={p.userId} value={p.email}>
                          {p.fullName} ({ROLE_LABELS[p.role]})
                        </option>
                      ))}
                  </select>
                </>
              )}

              <button
                type="button"
                onClick={toggleOffline}
                className={`btn ${isOffline ? 'badge-amber' : ''}`}
              >
                {isOffline ? 'Offline (reconnect)' : 'Online (go offline)'}
              </button>
            </div>
          </div>

          <nav className="flex flex-wrap border-t border-slate-100" aria-label="Main">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`tab ${tab === t.id ? 'tab-active' : ''}`}
              >
                {t.label}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6 space-y-5">
        {error && <Notice notice={{ type: 'error', text: error }} />}

        {user && tab === 'inspections' && (
          <InspectionsPage
            currentUser={user}
            projects={projects}
            isOffline={isOffline}
            onOutboxChange={setOutboxCount}
            onChanged={() => void refreshMeta()}
          />
        )}

        {user && tab === 'procedures' && (
          <ProceduresPage currentUser={user} onChanged={() => void refreshMeta()} />
        )}

        {user && tab === 'scheduling' && (
          <SchedulingPage
            currentUser={user}
            projects={projects}
            onChanged={() => void refreshMeta()}
          />
        )}

        {user && tab === 'audit' && <AuditPage currentUser={user} projects={projects} />}

        {user && tab === 'analytics' && (
          <AnalyticsPage currentUser={user} projects={projects} />
        )}
      </main>
    </div>
  );
}
