import { BatteryCharging, CircuitBoard, Radio, SlidersHorizontal } from 'lucide-react'
import { navigate, type LabTool } from '../../hooks/useWorkbench'
import AdcDividerCalc from './AdcDividerCalc'
import BatteryLifeCalc from './BatteryLifeCalc'
import PwmBuzzerCalc from './PwmBuzzerCalc'
import SmdResistorDecoder from './SmdResistorDecoder'

const TOOLS: { id: LabTool; name: string; icon: typeof Radio }[] = [
  { id: 'battery', name: '电池续航', icon: BatteryCharging },
  { id: 'adc', name: 'ADC 分压', icon: SlidersHorizontal },
  { id: 'pwm', name: 'PWM / 蜂鸣器', icon: Radio },
  { id: 'resistor', name: '电阻解码', icon: CircuitBoard },
]

export default function LabView({ tool }: { tool: LabTool }) {
  return (
    <div className="lab">
      <div className="tabs" role="tablist" aria-label="计算器">
        {TOOLS.map(t => (
          <button key={t.id} role="tab" aria-selected={tool === t.id} className={tool === t.id ? 'active' : ''} onClick={() => navigate('lab', t.id)}>
            <t.icon size={15} />{t.name}
          </button>
        ))}
      </div>
      {tool === 'battery' && <BatteryLifeCalc />}
      {tool === 'adc' && <AdcDividerCalc />}
      {tool === 'pwm' && <PwmBuzzerCalc />}
      {tool === 'resistor' && <SmdResistorDecoder />}
    </div>
  )
}
