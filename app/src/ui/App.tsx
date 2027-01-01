import type React from 'react';
import { Suspense, lazy, useLayoutEffect, useRef } from 'react';
import { HashRouter, NavLink, Navigate, Route, Routes, NavigationType, useLocation, useNavigationType } from 'react-router-dom';
import { CalendarClock, Home, Landmark, LineChart, Wallet } from 'lucide-react';
import { VaultProvider, useVault } from './vault';
import { Toaster } from './toast';
import { Onboarding } from './pages/Onboarding';
import { LockScreen } from './pages/Lock';
import { NewPassphrase } from './pages/NewPassphrase';
import { HomePage } from './pages/Home';
import { isIos, isStandalone } from '../platform/device';
import { cx } from './format';
import { OwnerProvider } from './owner';
import { CloudPrompts } from './components/CloudSync';
import { Button } from './components/Button';
import { Shell, StepTitle } from './components/Step';

const InvestPage = lazy(() => import('./pages/Invest'));
const HoldingPage = lazy(() => import('./pages/Holding'));
const TaxPage = lazy(() => import('./pages/Tax'));
const ImportStatementPage = lazy(() => import('./pages/ImportStatement'));
const SpendPage = lazy(() => import('./pages/Spend'));
const ImportBankPage = lazy(() => import('./pages/ImportBank'));
const CardPage = lazy(() => import('./pages/Card'));
const LoansPage = lazy(() => import('./pages/Loans'));
const LoanPage = lazy(() => import('./pages/Loan'));
const SimulatorPage = lazy(() => import('./pages/Simulator'));
const PlanPage = lazy(() => import('./pages/Plan'));
const SettingsPage = lazy(() => import('./pages/Settings'));
const BackupPage = lazy(() => import('./pages/Backup'));
const SearchPage = lazy(() => import('./pages/Search'));
const FeaturesPage = lazy(() => import('./pages/Features'));
const PrivacyPage = lazy(() => import('./pages/Privacy'));

const TABS = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/invest', label: 'Invest', icon: LineChart },
  { to: '/spend', label: 'Spend', icon: Wallet },
  { to: '/loans', label: 'Loans', icon: Landmark },
  { to: '/plan', label: 'Plan', icon: CalendarClock },
];

const TabBar: React.FC = () => (
  <nav className="fixed inset-x-0 z-40 px-4 pointer-events-none" style={{ bottom: 'calc(env(safe-area-inset-bottom) + 10px)' }}>
    <div className="pointer-events-auto max-w-md mx-auto grid grid-cols-5 h-[66px] p-1.5 rounded-[26px] bg-white/95 dark:bg-[#14141d]/95 backdrop-blur ring-1 ring-neutral-200 dark:ring-white/[0.08] shadow-card">
      {TABS.map(t => (
        <NavLink
          key={t.to} to={t.to} end={t.end}
          className={({ isActive }) => cx(
            'pressable relative flex flex-col items-center justify-center gap-0.5 rounded-[20px] text-[10.5px] font-semibold transition-colors duration-200',
            isActive ? 'text-white' : 'text-neutral-500 dark:text-neutral-400',
          )}
        >
          {({ isActive }) => (
            <>
              {isActive && <span aria-hidden className="absolute inset-0 rounded-[20px] bg-primary-600 dark:bg-primary-500 animate-pop-in" />}
              <t.icon size={21} strokeWidth={isActive ? 2.4 : 2} className="relative" />
              <span className="relative">{t.label}</span>
            </>
          )}
        </NavLink>
      ))}
    </div>
  </nav>
);

const SCROLLER = 'app-scroll';

/** All pages share one scroll container: a new page starts at the top, going back returns to where you were. */
const ScrollMemory: React.FC = () => {
  const { key, pathname } = useLocation();
  const type = useNavigationType();
  const positions = useRef(new Map<string, number>());
  const shown = useRef(pathname);
  // Layout effect: it has to run before pages scroll themselves to a section (see useOpenParam).
  useLayoutEffect(() => {
    const el = document.getElementById(SCROLLER);
    if (!el) return;
    if (shown.current !== pathname) {
      shown.current = pathname;
      el.scrollTop = type === NavigationType.Pop ? positions.current.get(key) ?? 0 : 0;
    }
    const seen = positions.current;
    const save = () => { seen.set(key, el.scrollTop); };
    save();
    el.addEventListener('scroll', save, { passive: true });
    return () => el.removeEventListener('scroll', save);
  }, [key, pathname, type]);
  return null;
};

const Loading = () => <div className="h-full flex items-center justify-center"><div className="h-8 w-8 rounded-full border-2 border-primary-400 border-t-transparent animate-spin" /></div>;

const Unlocked: React.FC = () => (
  <OwnerProvider>
    <HashRouter>
      <ScrollMemory />
      <Suspense fallback={<Loading />}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/invest" element={<InvestPage />} />
          <Route path="/invest/tax" element={<TaxPage />} />
          <Route path="/invest/import" element={<ImportStatementPage />} />
          <Route path="/invest/:id" element={<HoldingPage />} />
          <Route path="/spend" element={<SpendPage />} />
          <Route path="/spend/import" element={<ImportBankPage />} />
          <Route path="/spend/cards/:id" element={<CardPage />} />
          <Route path="/loans" element={<LoansPage />} />
          <Route path="/loans/:id" element={<LoanPage />} />
          <Route path="/loans/:id/simulate" element={<SimulatorPage />} />
          <Route path="/plan" element={<PlanPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/settings/backup" element={<BackupPage />} />
          <Route path="/search" element={<SearchPage />} />
          <Route path="/features" element={<FeaturesPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
      <TabBar />
      <CloudPrompts />
    </HashRouter>
  </OwnerProvider>
);

/** Always visible in the sample, so nobody mistakes it for their own vault or enters real data by accident. */
const SampleBar: React.FC = () => {
  const { leaveDemo } = useVault();
  return (
    <div className="shrink-0 bg-primary-600 text-white" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
      <div className="max-w-2xl mx-auto h-12 pl-4 pr-2 flex items-center justify-between gap-3">
        <span className="text-[13px] font-medium">Sample data. Nothing is saved.</span>
        <button onClick={() => leaveDemo(true)} className="pressable shrink-0 h-9 px-3.5 rounded-xl bg-white text-neutral-900 text-[13px] font-semibold">Create my vault</button>
      </div>
    </div>
  );
};

const StorageBlocked = () => (
  <Shell>
    <StepTitle title="Could not open your data" body="Finora could not read this browser’s storage. Nothing was changed or deleted. Close other Finora tabs and try again. If this site is not allowed to store data, allow it first." />
    <Button className="mt-6" size="lg" fullWidth onClick={() => window.location.reload()}>Try again</Button>
  </Shell>
);

const Gate: React.FC = () => {
  const { phase } = useVault();
  if (phase === 'loading') return <Loading />;
  if (phase === 'blocked') return <StorageBlocked />;
  if (phase === 'new') return <Onboarding mustInstall={isIos() && !isStandalone()} />;
  if (phase === 'locked') return <LockScreen />;
  if (phase === 'recovered') return <NewPassphrase />;
  return <Unlocked />;
};

/** The bar takes the notch inset in the sample, so screens below it must not add it again. */
const Frame: React.FC = () => {
  const { demo } = useVault();
  return (
    <div className="h-full flex flex-col text-neutral-900 dark:text-neutral-100" style={demo ? { ['--safe-top' as string]: '0px' } : undefined}>
      {demo && <SampleBar />}
      <div id={SCROLLER} className="flex-1 min-h-0 overflow-y-auto">
        <Gate />
      </div>
    </div>
  );
};

export default function App() {
  return (
    <VaultProvider>
      <Frame />
      <Toaster />
    </VaultProvider>
  );
}
