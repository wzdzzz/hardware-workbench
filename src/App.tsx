import AtlasView from './components/atlas/AtlasView'
import LabView from './components/calculators/LabView'
import WorkbenchShell from './components/layout/WorkbenchShell'
import ScopeView from './components/scope/ScopeView'
import WiringView from './components/wiring/WiringView'
import { useRoute } from './hooks/useWorkbench'

export default function App() {
  const route = useRoute()
  return (
    <WorkbenchShell route={route}>
      {route.module === 'atlas' && <AtlasView />}
      {route.module === 'lab' && <LabView tool={route.tool} />}
      {route.module === 'scope' && <ScopeView />}
      {route.module === 'wiring' && <WiringView />}
    </WorkbenchShell>
  )
}
