import React, { useEffect, useState } from 'react';
import AllocationPanel from './AllocationPanel';
import BfiPanel from './BfiPanel';
import CoveredCallNavPanel from './CoveredCallNavPanel';
import DividendWindowPanel from './DividendWindowPanel';
import MacroPanel from './MacroPanel';
import MarketRadarPanel from './MarketRadarPanel';
import QuantEconomyPanel from './QuantEconomyPanel';
import SettingsPanel from './SettingsPanel';
import SpendingDashboard from './SpendingDashboard';
import TradeScheduleManager from './TradeScheduleManager';
import WealthsimplePanel from './WealthsimplePanel';
import AppLayout from './layout/AppLayout';
import HomeDashboard from './layout/HomeDashboard';
import { DEFAULT_VIEW, isViewMode, type ViewMode } from './layout/types';

const hashToView = (): ViewMode => {
  const value = window.location.hash.replace(/^#\/?/, '');
  return isViewMode(value) ? value : DEFAULT_VIEW;
};

export default function Dashboard() {
  const [viewMode, setViewMode] = useState<ViewMode>(() => hashToView());
  const [exchangeRate, setExchangeRate] = useState(1.35);
  const [isFetchingRate, setIsFetchingRate] = useState(false);
  const [isCalendarAuthed, setIsCalendarAuthed] = useState(false);

  useEffect(() => {
    const onHashChange = () => setViewMode(hashToView());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    const fetchRate = async () => {
      setIsFetchingRate(true);
      try {
        const response = await fetch('https://open.er-api.com/v6/latest/USD');
        const data = await response.json();
        if (data?.rates?.CAD) setExchangeRate(Number(data.rates.CAD));
      } catch (error) {
        console.error('Failed to fetch exchange rate:', error);
      } finally {
        setIsFetchingRate(false);
      }
    };
    void fetchRate();
  }, []);

  useEffect(() => {
    const checkAuthStatus = async () => {
      try {
        const response = await fetch('/api/auth/status');
        const data = await response.json();
        setIsCalendarAuthed(Boolean(data.isAuthenticated && data.isConfigured));
      } catch (error) {
        console.error('Failed to check auth status:', error);
        setIsCalendarAuthed(false);
      }
    };
    void checkAuthStatus();
  }, []);

  const navigate = (view: ViewMode) => {
    window.location.hash = view === DEFAULT_VIEW ? '#dashboard' : `#${view}`;
    setViewMode(view);
  };

  return (
    <AppLayout
      activeView={viewMode}
      exchangeRate={exchangeRate}
      isFetchingRate={isFetchingRate}
      onExchangeRateChange={setExchangeRate}
      onNavigate={navigate}
    >
      {viewMode === 'dashboard' && <HomeDashboard exchangeRate={exchangeRate} />}
      {viewMode === 'quant' && <QuantEconomyPanel />}
      {viewMode === 'market-radar' && <MarketRadarPanel />}
      {viewMode === 'bfi' && <BfiPanel useV2 />}
      {viewMode === 'macro' && <MacroPanel />}
      {viewMode === 'cc-nav' && <CoveredCallNavPanel />}
      {viewMode === 'windows' && <DividendWindowPanel />}
      {viewMode === 'spending' && <SpendingDashboard />}
      {viewMode === 'wealthsimple' && <WealthsimplePanel />}
      {viewMode === 'allocation' && <AllocationPanel useV2 />}
      {viewMode === 'schedules' && <TradeScheduleManager isCalendarAuthed={isCalendarAuthed} />}
      {(viewMode === 'settings' || viewMode === 'watcher') && <SettingsPanel />}
    </AppLayout>
  );
}
