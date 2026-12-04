import {
  ArrowLeftRight,
  BarChart3,
  CircleGauge,
  FileText,
  LayoutDashboard,
  ListChecks,
  Settings,
  TrendingUp,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { common } from '../i18n/common';

/** A key into the shared navigation messages. */
export type NavLabel = keyof (typeof common)['en']['nav'];

export interface NavItem {
  to: string;
  label: NavLabel;
  /** A shorter name for the phone tab bar, where every label has 78px. */
  tabLabel?: NavLabel;
  icon: LucideIcon;
}

export interface NavGroup {
  label: NavLabel;
  items: NavItem[];
}

const dashboard: NavItem = { to: '/', label: 'dashboard', icon: LayoutDashboard };
const transactions: NavItem = { to: '/transactions', label: 'transactions', icon: ArrowLeftRight };
const cashFlow: NavItem = {
  to: '/cash-flow',
  label: 'cashFlow',
  tabLabel: 'cashFlowTab',
  icon: BarChart3,
};
const budgets: NavItem = { to: '/budgets', label: 'budgets', icon: CircleGauge };
const simulations: NavItem = { to: '/simulations', label: 'simulations', icon: TrendingUp };
const reports: NavItem = { to: '/reports', label: 'reports', icon: FileText };

/** The sidebar's destinations, grouped the way an owner thinks about money. */
export const navGroups: NavGroup[] = [
  { label: 'groupOverview', items: [dashboard] },
  { label: 'groupMoney', items: [transactions, cashFlow, budgets] },
  { label: 'groupPlanning', items: [simulations, reports] },
];

export const primaryNav: NavItem[] = navGroups.flatMap((group) => group.items);

/** Pages outside the sidebar (Settings opens from the account menu), still found by search. */
export const secondaryNav: NavItem[] = [{ to: '/settings', label: 'settings', icon: Settings }];

/** The phone tab bar: the four destinations used most, plus "More". */
export const tabBarNav: NavItem[] = [dashboard, transactions, cashFlow, budgets];

/*
 * An accountant's account has its own navigation: their clients and what to
 * check in them first, then the open client's books. The client's overview is
 * at /dashboard, because / is the clients page for them. Simulations stay with
 * the owner, whose decisions they are.
 */
const clients: NavItem = { to: '/clients', label: 'clients', icon: Users };
const review: NavItem = { to: '/review', label: 'review', tabLabel: 'reviewTab', icon: ListChecks };
const clientDashboard: NavItem = { ...dashboard, to: '/dashboard' };

/** An accountant's own pages, above the open client's. */
export const accountantNav: NavItem[] = [clients, review];

/** The open client's books, as an accountant works in them. */
export const clientNav: NavItem[] = [clientDashboard, transactions, cashFlow, budgets, reports];

/** An accountant's phone tab bar. */
export const accountantTabBarNav: NavItem[] = [clients, review, transactions, budgets];

/** Every page with a name, for telling which one is open. */
export const allNav: NavItem[] = [
  ...primaryNav,
  ...accountantNav,
  clientDashboard,
  ...secondaryNav,
];
