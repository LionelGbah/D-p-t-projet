import { Navigate, Route, Routes } from 'react-router-dom'
import Layout, { NAV } from './components/Layout'
import { Spinner } from './components/ui'
import { useAuth } from './lib/auth'
import Customers from './pages/Customers'
import Dashboard from './pages/Dashboard'
import Finance from './pages/Finance'
import Login from './pages/Login'
import Orders from './pages/Orders'
import Reports from './pages/Reports'
import Settings from './pages/Settings'
import SetPassword from './pages/SetPassword'
import POS from './pages/POS'
import Products from './pages/Products'
import Purchases from './pages/Purchases'
import Team from './pages/Team'
import Sales from './pages/Sales'
import Stock from './pages/Stock'
import Warranties from './pages/Warranties'

function Guard({ perm, children }: { perm: string; children: React.ReactNode }) {
  const { can } = useAuth()
  return can(perm) ? <>{children}</> : <Navigate to="/" replace />
}

export default function App() {
  const { session, loading, passwordSetup } = useAuth()
  if (loading) return <Spinner />
  if (!session) return <Login />
  if (passwordSetup) return <SetPassword kind={passwordSetup} />

  const perm = (to: string) => NAV.find((n) => n.to === to)!.perm
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="caisse" element={<Guard perm={perm('/caisse')}><POS /></Guard>} />
        <Route path="ventes" element={<Guard perm={perm('/ventes')}><Sales /></Guard>} />
        <Route path="produits" element={<Guard perm={perm('/produits')}><Products /></Guard>} />
        <Route path="stock" element={<Guard perm={perm('/stock')}><Stock /></Guard>} />
        <Route path="clients" element={<Guard perm={perm('/clients')}><Customers /></Guard>} />
        <Route path="achats" element={<Guard perm={perm('/achats')}><Purchases /></Guard>} />
        <Route path="finances" element={<Guard perm={perm('/finances')}><Finance /></Guard>} />
        <Route path="equipe" element={<Guard perm={perm('/equipe')}><Team /></Guard>} />
        <Route path="rapports" element={<Guard perm={perm('/rapports')}><Reports /></Guard>} />
        <Route path="parametres" element={<Guard perm={perm('/parametres')}><Settings /></Guard>} />
        <Route path="commandes" element={<Guard perm={perm('/commandes')}><Orders /></Guard>} />
        <Route path="garanties" element={<Guard perm={perm('/garanties')}><Warranties /></Guard>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
