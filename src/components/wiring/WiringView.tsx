import { Cable, Workflow } from 'lucide-react'
import { createStore, useStore } from '../../utils/store'
import CanvasView from './CanvasView'
import SingleDevice from './SingleDevice'

// 不记住上次的视图：每次进来都是接线画布
const modeStore = createStore<'single' | 'canvas'>('canvas')

export default function WiringView() {
  const mode = useStore(modeStore)
  return (
    <div className="wiring-host">
      <div className="tabs" role="tablist" aria-label="接线视图">
        <button role="tab" aria-selected={mode === 'canvas'} className={mode === 'canvas' ? 'active' : ''} onClick={() => modeStore.set('canvas')}><Workflow size={15} />接线画布</button>
        <button role="tab" aria-selected={mode === 'single'} className={mode === 'single' ? 'active' : ''} onClick={() => modeStore.set('single')}><Cable size={15} />单个外设</button>
      </div>
      {mode === 'single' ? <SingleDevice /> : <CanvasView />}
    </div>
  )
}
