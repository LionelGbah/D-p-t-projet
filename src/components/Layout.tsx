import {
  BarChart3, Boxes, ClipboardList, LayoutDashboard, LogOut, Menu, Package, Settings, ShieldCheck, ShoppingCart,
  Truck, Users, UserCog, Wallet, Receipt, X,
} from 'lucide-react'
import { useState, type ComponentType } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { Badge, cx } from './ui'

export interface NavItem { to: string; label: string; icon: ComponentType<{ size?: number }>; perm: string; phase?: number }

/** Les 12 modules du cahier des charges, avec leur phase de livraison. */
export const NAV: NavItem[] = [
  { to: '/', label: 'Tableau de bord', icon: LayoutDashboard, perm: 'dashboard.view' },
  { to: '/caisse', label: 'Caisse', icon: ShoppingCart, perm: 'sales.create' },
  { to: '/ventes', label: 'Ventes', icon: Receipt, perm: 'sales.view' },
  { to: '/produits', label: 'Produits', icon: Package, perm: 'products.view' },
  { to: '/stock', label: 'Stocks', icon: Boxes, perm: 'stock.view' },
  { to: '/clients', label: 'Clients', icon: Users, perm: 'customers.view' },
  { to: '/garanties', label: 'Garanties & SAV', icon: ShieldCheck, perm: 'warranties.view' },
  { to: '/achats', label: 'Achats & fournisseurs', icon: Truck, perm: 'purchases.view', phase: 2 },
  { to: '/finances', label: 'Finances', icon: Wallet, perm: 'finance.view', phase: 3 },
  { to: '/commandes', label: 'Commandes & livraisons', icon: ClipboardList, perm: 'orders.view', phase: 5 },
  { to: '/equipe', label: 'Employés', icon: UserCog, perm: 'employees.view', phase: 6 },
  { to: '/rapports', label: 'Rapports', icon: BarChart3, perm: 'reports.sales', phase: 6 },
  { to: '/parametres', label: 'Paramètres', icon: Settings, perm: 'settings.manage', phase: 6 },
]

const MOBILE_TABS = ['/', '/caisse', '/produits', '/clients']

export function Logo({ light }: { light?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="grid h-9 w-9 place-items-center rounded-xl bg-brand-600 text-sm font-bold text-white shadow-sm">ID</div>
      <div className="leading-tight">
        <div className={cx('text-sm font-semibold tracking-tight', light ? 'text-white' : 'text-ink')}>IDEBA OS</div>
        <div className="text-[11px] text-slate-400">IDEBA TECH</div>
      </div>
    </div>
  )
}

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const { can } = useAuth()
  return (
    <nav className="flex flex-col gap-0.5">
      {NAV.filter((n) => can(n.perm)).map(({ to, label, icon: Icon, phase }) => (
        <NavLink key={to} to={to} end={to === '/'} onClick={onNavigate}
          className={({ isActive }) => cx('flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition',
            isActive ? 'bg-brand-50 font-medium text-brand-700' : 'text-slate-600 hover:bg-slate-100 hover:text-ink')}>
          <Icon size={18} />
          <span className="flex-1">{label}</span>
          {phase && <span className="text-[10px] font-medium text-slate-400">P{phase}</span>}
        </NavLink>
      ))}
    </nav>
  )
}

export default function Layout() {
  const { session, signOut, api } = useAuth()
  const [open, setOpen] = useState(false)
  const user = (
    <div className="border-t border-slate-100 pt-4">
      <div className="flex items-center gap-3 px-2">
        <div className="grid h-9 w-9 place-items-center rounded-full bg-slate-100 text-xs font-semibold text-slate-600">
          {session?.fullName.split(' ').map((x) => x[0]).join('').slice(0, 2)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{session?.fullName}</div>
          <div className="truncate text-xs text-slate-500">{session?.roleName}</div>
        </div>
        <button onClick={signOut} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label="Déconnexion" title="Déconnexion">
          <LogOut size={16} />
        </button>
      </div>
    </div>
  )

  return (
    <div className="flex min-h-full">
      {/* Ordinateur : navigation latérale */}
      <aside className="no-print sticky top-0 hidden h-screen w-64 shrink-0 flex-col gap-6 border-r border-slate-200/80 bg-white px-4 py-5 lg:flex">
        <Logo />
        <div className="flex-1 overflow-y-auto"><NavLinks /></div>
        {api?.mode === 'demo' && <div className="px-2"><Badge tone="amber">Mode démonstration</Badge></div>}
        {user}
      </aside>

      {/* Tablette / smartphone : tiroir */}
      {open && (
        <div className="no-print fixed inset-0 z-40 bg-slate-900/40 lg:hidden" onClick={() => setOpen(false)}>
          <aside className="flex h-full w-72 flex-col gap-6 bg-white px-4 py-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between"><Logo /><button onClick={() => setOpen(false)} aria-label="Fermer le menu"><X size={20} /></button></div>
            <div className="flex-1 overflow-y-auto"><NavLinks onNavigate={() => setOpen(false)} /></div>
            {user}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex items-center justify-between border-b border-slate-200/80 bg-white/90 px-4 py-3 backdrop-blur lg:hidden">
          <button onClick={() => setOpen(true)} className="rounded-lg p-2 hover:bg-slate-100" aria-label="Ouvrir le menu"><Menu size={20} /></button>
          <Logo />
          <div className="w-9" />
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-24 pt-6 sm:px-6 lg:px-8 lg:pb-10 lg:pt-8">
          <Outlet />
        </main>
        {/* Smartphone : barre d'onglets */}
        <MobileTabs />
      </div>
    </div>
  )
}

function MobileTabs() {
  const { can } = useAuth()
  const items = NAV.filter((n) => MOBILE_TABS.includes(n.to) && can(n.perm))
  return (
    <nav className="no-print fixed inset-x-0 bottom-0 z-30 grid border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur sm:hidden"
      style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
      {items.map(({ to, label, icon: Icon }) => (
        <NavLink key={to} to={to} end={to === '/'}
          className={({ isActive }) => cx('flex flex-col items-center gap-1 py-2.5 text-[11px]', isActive ? 'text-brand-600' : 'text-slate-500')}>
          <Icon size={20} />{label}
        </NavLink>
      ))}
    </nav>
  )
}
