import type { ReactNode } from 'react'
import { Panel } from '../ui'

/** 统一三栏：参数 | 动态原理图 | 结果 */
export default function CalcLayout({ controls, figure, figureTitle, figureExtra, results, resultsTitle = '计算结果' }: {
  controls: ReactNode
  figure: ReactNode
  figureTitle: ReactNode
  figureExtra?: ReactNode
  results: ReactNode
  resultsTitle?: ReactNode
}) {
  return (
    <div className="calc">
      <Panel className="calc-controls" title="参数">{controls}</Panel>
      <Panel className="calc-figure" title={figureTitle} extra={figureExtra} bodyClass="figure-body">{figure}</Panel>
      <Panel className="calc-results" title={resultsTitle}>{results}</Panel>
    </div>
  )
}
