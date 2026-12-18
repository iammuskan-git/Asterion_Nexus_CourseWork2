import React, { useEffect, useState } from 'react';
import {
  Compass,
  Wifi,
  WifiOff,
  Sun,
  Moon,
  ClipboardCheck,
  GitBranch,
  CalendarClock,
  ShieldCheck,
  BarChart3,
  UserCheck,
  Inbox,
} from 'lucide-react';
import type { ClientProject, UserProfile } from '@shared/domain';
import { apiClient } from './edge-agent/apiClient';
import { FieldInspectionWorkspace } from './components/FieldInspectionWorkspace';
import { ProcedureAuthoringStudio } from './components/ProcedureAuthoringStudio';
import { SpecialistBookingCalendar } from './components/SpecialistBookingCalendar';
import { AuditLedgerExplorer } from './components/AuditLedgerExplorer';
import { GovernancePrivacyDashboard } from './components/GovernancePrivacyDashboard';

type WorkspaceTab =
  | 'INSPECTION'
  | 'PROCEDURES'
  | 'RESOURCES'
  | 'AUDIT'
  | 'ANALYTICS';

export const App: React.FC = () => {
  const [personas, setPersonas] = useState<UserProfile[]>([]);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [projects, setProjects] = useState<ClientProject[]>([]);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('INSPECTION');
  const [simulatedOffline, setSimulatedOffline] = useState(false);
  const [browserOffline, setBrowserOffline] = useState(!navigator.onLine);
  const [daylightMode, setDaylightMode] = useState(false);
  const [outboxCount, setOutboxCount] = useState(0);
  const [ledgerBlocks, setLedgerBlocks] = useState<number>(0);
  const [bootError, setBootError] = useState<string | null>(null);

  const isOffline = simulatedOffline || browserOffline;

  useEffect(() => {
    const onOnline = () => setBrowserOffline(false);
    const onOffline = () => setBrowserOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const refreshSystemContext = async () => {
    try {
      const health = await apiClient.getHealth();
      setLedgerBlocks(health.ledgerBlockCount);
      if (!apiClient.isEffectiveOffline() && apiClient.getToken()) {
        const projRes = await apiClient.listProjects();
        setProjects(projRes.projects);
      }
    } catch {
      // Graceful offline fallback
    }
  };

  useEffect(() => {
    const bootstrap = async () => {
      try {
        const [{ personas: list }, health] = await Promise.all([
          apiClient.listPersonas(),
          apiClient.getHealth(),
        ]);
        setPersonas(list);
        setLedgerBlocks(health.ledgerBlockCount);

        // Default sign-in as North Sea Field Engineer Callum MacLeod (US-01)
        const defaultEngineer =
          list.find((p) => p.userId === 'usr-fe-aberdeen') ?? list[0];
        if (defaultEngineer) {
          const session = await apiClient.login(defaultEngineer.email);
          setCurrentUser(session.user);
          const projRes = await apiClient.listProjects();
          setProjects(projRes.projects);
        }
      } catch (err) {
        setBootError(
          err instanceof Error
            ? err.message
            : 'Unable to reach Asterion Nexus API Gateway.'
        );
      }
    };
    void bootstrap();
  }, []);

  const handleSwitchPersona = async (email: string) => {
    try {
      const session = await apiClient.login(email);
      setCurrentUser(session.user);
      if (!apiClient.isEffectiveOffline()) {
        const projRes = await apiClient.listProjects();
        setProjects(projRes.projects);
      }

      // Auto-navigate to the primary workspace matching the selected CW1 Persona
      switch (session.user.role) {
        case 'FIELD_ENGINEER':
        case 'CLIENT_REP':
          setActiveTab('INSPECTION');
          break;
        case 'LEAD_SPECIALIST':
          setActiveTab('PROCEDURES');
          break;
        case 'PROJECT_MANAGER':
          setActiveTab('RESOURCES');
          break;
        case 'AUDITOR':
          setActiveTab('AUDIT');
          break;
        case 'DIRECTOR':
          setActiveTab('ANALYTICS');
          break;
      }
      await refreshSystemContext();
    } catch (err) {
      setBootError(err instanceof Error ? err.message : 'Persona switch failed.');
    }
  };

  const toggleOffshoreMode = () => {
    const next = !simulatedOffline;
    apiClient.setSimulatedOffline(next);
    setSimulatedOffline(next);
    if (!next) {
      void refreshSystemContext();
    }
  };

  return (
    <div
      className={`min-h-screen transition-colors ${
        daylightMode
          ? 'bg-slate-100 text-slate-900'
          : 'bg-[#070e1c] text-slate-100'
      }`}
    >
      {/* Top Offshore Command Header */}
      <header
        className={`sticky top-0 z-30 border-b backdrop-blur-md ${
          daylightMode
            ? 'bg-white/95 border-slate-300'
            : 'bg-[#0b1528]/95 border-slate-800'
        }`}
      >
        <div className="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-sky-600 flex items-center justify-center text-white shadow-md">
              <Compass className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-extrabold text-base sm:text-lg tracking-tight">
                  ASTERION NEXUS
                </h1>
                <span className="px-2 py-0.5 rounded text-[11px] font-mono font-bold bg-sky-500/15 text-sky-400 border border-sky-500/30">
                  CW2 CBSE PWA
                </span>
              </div>
              <p className="text-xs opacity-75">
                Safety-Critical Offshore Inspection, Zero-Trust Sync & WORM Evidence
                ({ledgerBlocks} Merkle Blocks)
              </p>
            </div>
          </div>

          {/* Right Controls: Persona RBAC Switcher, Offshore Disconnect Simulator, WCAG Daylight Mode */}
          <div className="flex flex-wrap items-center gap-2">
            {currentUser && (
              <div className="flex items-center gap-1.5">
                <UserCheck className="w-4 h-4 text-sky-400 hidden sm:block" />
                <select
                  aria-label="Switch Active CW1 Persona"
                  value={currentUser.email}
                  onChange={(e) => void handleSwitchPersona(e.target.value)}
                  className={`rounded-xl px-3 text-xs font-semibold border cursor-pointer ${
                    daylightMode
                      ? 'bg-slate-100 border-slate-400 text-slate-900'
                      : 'bg-slate-900 border-slate-700 text-slate-100'
                  }`}
                >
                  {personas
                    .filter((p) => p.userId !== 'usr-fe-expired')
                    .map((p) => (
                      <option key={p.userId} value={p.email}>
                        [{p.role}] {p.fullName} ({p.homeHub})
                      </option>
                    ))}
                </select>
              </div>
            )}

            <button
              type="button"
              onClick={toggleOffshoreMode}
              className={`inline-flex items-center gap-2 px-3.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                isOffline
                  ? 'bg-amber-500 text-slate-950 border-amber-400 shadow-md shadow-amber-500/20'
                  : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40 hover:bg-emerald-500/25'
              }`}
            >
              {isOffline ? (
                <>
                  <WifiOff className="w-4 h-4" />
                  Offshore Air-Gap (Restore Satellite)
                </>
              ) : (
                <>
                  <Wifi className="w-4 h-4" />
                  Satellite Online (Simulate Offline)
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setDaylightMode((d) => !d)}
              title="Toggle NFR-06 WCAG 2.1 AA Outdoor Daylight High-Contrast Mode"
              className={`inline-flex items-center gap-1.5 px-3 rounded-xl text-xs font-semibold border cursor-pointer ${
                daylightMode
                  ? 'bg-slate-900 text-white border-slate-800'
                  : 'bg-slate-900 text-amber-300 border-slate-700 hover:bg-slate-800'
              }`}
            >
              {daylightMode ? (
                <>
                  <Moon className="w-4 h-4" /> Subsea Dark
                </>
              ) : (
                <>
                  <Sun className="w-4 h-4" /> Daylight AA
                </>
              )}
            </button>
          </div>
        </div>

        {/* Navigation Tabs (>= 48px touch targets per NFR-06) */}
        <nav className="max-w-7xl mx-auto px-4 pb-2 flex gap-2 overflow-x-auto">
          <NavTab
            active={activeTab === 'INSPECTION'}
            onClick={() => setActiveTab('INSPECTION')}
            daylight={daylightMode}
            icon={<ClipboardCheck className="w-4 h-4" />}
            label="Offline Checklist & Sign-Off"
            badge={outboxCount > 0 ? `${outboxCount} Queued` : undefined}
          />
          <NavTab
            active={activeTab === 'PROCEDURES'}
            onClick={() => setActiveTab('PROCEDURES')}
            daylight={daylightMode}
            icon={<GitBranch className="w-4 h-4" />}
            label="Procedure Catalog & Invariants"
          />
          <NavTab
            active={activeTab === 'RESOURCES'}
            onClick={() => setActiveTab('RESOURCES')}
            daylight={daylightMode}
            icon={<CalendarClock className="w-4 h-4" />}
            label="2-Phase Resource Locks & Conflicts"
          />
          <NavTab
            active={activeTab === 'AUDIT'}
            onClick={() => setActiveTab('AUDIT')}
            daylight={daylightMode}
            icon={<ShieldCheck className="w-4 h-4" />}
            label="WORM Merkle Audit & Dossiers"
          />
          <NavTab
            active={activeTab === 'ANALYTICS'}
            onClick={() => setActiveTab('ANALYTICS')}
            daylight={daylightMode}
            icon={<BarChart3 className="w-4 h-4" />}
            label="Differential Privacy & Hubs"
          />
        </nav>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 py-6">
        {bootError && (
          <div className="mb-6 p-4 rounded-xl border border-rose-500/40 bg-rose-500/15 text-rose-300 text-sm">
            {bootError}
          </div>
        )}

        {/* Active Persona & Security Clearance Strip */}
        {currentUser && (
          <div
            className={`mb-6 p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-3 text-xs ${
              daylightMode
                ? 'bg-white border-slate-300 text-slate-800'
                : 'bg-slate-900/70 border-slate-800 text-slate-300'
            }`}
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-1 rounded-md font-mono font-bold bg-sky-500/15 text-sky-400 border border-sky-500/30">
                {currentUser.role}
              </span>
              <span className="font-bold text-sm">{currentUser.fullName}</span>
              <span className="opacity-75">· {currentUser.competencyTier}</span>
            </div>
            <div className="flex flex-wrap items-center gap-3 font-mono">
              <span>Hub: {currentUser.homeHub}</span>
              <span>Clearance: {currentUser.clearanceTier}</span>
              {outboxCount > 0 && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300">
                  <Inbox className="w-3.5 h-3.5" /> {outboxCount} Offline Outbox
                </span>
              )}
            </div>
          </div>
        )}

        {currentUser && activeTab === 'INSPECTION' && (
          <FieldInspectionWorkspace
            currentUser={currentUser}
            projects={projects}
            isOffline={isOffline}
            daylightMode={daylightMode}
            onOutboxCountChange={setOutboxCount}
            onDataChanged={() => void refreshSystemContext()}
          />
        )}

        {currentUser && activeTab === 'PROCEDURES' && (
          <ProcedureAuthoringStudio
            currentUser={currentUser}
            daylightMode={daylightMode}
            onDataChanged={() => void refreshSystemContext()}
          />
        )}

        {currentUser && activeTab === 'RESOURCES' && (
          <SpecialistBookingCalendar
            currentUser={currentUser}
            projects={projects}
            daylightMode={daylightMode}
            onDataChanged={() => void refreshSystemContext()}
          />
        )}

        {currentUser && activeTab === 'AUDIT' && (
          <AuditLedgerExplorer
            currentUser={currentUser}
            projects={projects}
            daylightMode={daylightMode}
          />
        )}

        {currentUser && activeTab === 'ANALYTICS' && (
          <GovernancePrivacyDashboard
            currentUser={currentUser}
            projects={projects}
            daylightMode={daylightMode}
          />
        )}
      </main>
    </div>
  );
};

const NavTab: React.FC<{
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  badge?: string;
  daylight: boolean;
}> = ({ active, onClick, icon, label, badge, daylight }) => (
  <button
    type="button"
    onClick={onClick}
    className={`inline-flex items-center gap-2 px-4 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition cursor-pointer border ${
      active
        ? 'bg-sky-600 text-white border-sky-500 shadow-md shadow-sky-900/30'
        : daylight
          ? 'bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200'
          : 'bg-slate-900/70 text-slate-300 border-slate-800 hover:bg-slate-800'
    }`}
  >
    {icon}
    <span>{label}</span>
    {badge && (
      <span className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-amber-400 text-slate-950">
        {badge}
      </span>
    )}
  </button>
);
